/**
 * Persistence orchestrator.
 *
 * Owns the contract between the in-memory Zustand library and IndexedDB:
 *   • `restoreLibrary()` rebuilds three.js assets from the stored source bytes
 *   • `persistModel()` writes the original files before an upload is "done"
 *   • `startAutoPersistence()` mirrors every later change (debounced) and deletes
 *     rows for removed models
 *
 * Nothing here stores three.js objects — only bytes + serialisable configuration.
 */
import { useModelStore } from '../store/modelStore'
import { useStorageStore } from '../store/storageStore'
import type { ModelRecord, Vec3 } from '../types'
import { loadModelFromFiles, loadModelFromUrl } from '../services/modelLoader'
import { formatOfFile } from '../services/modelLoader'
import { shortId } from '../utils/format'
import { acquireUrl, registerAsset, releaseModel } from './storage/assetRepository'
import { configurationOf, deleteModel, duplicateModel, getRestoredModel, listManifests, saveConfiguration, saveModel, saveThumbnail } from './storage/modelRepository'
import { verifyAndRepairLibrary } from './storage/storageMigration'
import { estimateStorage, isPersisted, requestPersistentStorage } from './storage/storageQuota'
import type { ModelConfigurationRow, ModelManifest } from './storage/types'
import { StorageError } from './storage/database'

export interface RestoreProgress {
  stage: string
  ratio: number
  current?: string
}

const store = () => useStorageStore.getState()

function setStatus(status: Parameters<ReturnType<typeof store>['set']>[0]): void {
  store().set(status)
}

async function refreshUsage(): Promise<void> {
  const usage = await estimateStorage()
  store().set({ usage, message: usage.persisted ? 'Persistent storage granted' : 'Best-effort storage (browser may evict)' })
}

function describe(error: unknown): string {
  if (error instanceof StorageError) return error.hint ? `${error.message} ${error.hint}` : error.message
  return error instanceof Error ? error.message : String(error)
}

/** Called once on boot, before any restore attempt. */
export async function initPersistence(): Promise<{ ok: boolean; error?: string }> {
  try {
    await requestPersistentStorage()
    const report = await verifyAndRepairLibrary()
    if (report.removed.length) {
      console.warn('[AR Studio] Removed unreadable saved models:', report.removed)
    }
    await refreshUsage()
    setStatus({ status: 'idle', message: (await isPersisted()) ? 'Saved locally (persistent)' : 'Saved locally (best effort)' })
    return { ok: true }
  } catch (error) {
    console.warn('[AR Studio] Local storage unavailable:', error)
    setStatus({ status: 'unavailable', message: describe(error) })
    return { ok: false, error: describe(error) }
  }
}

/** Writes an uploaded model's original files. Await before reporting success. */
export async function persistModel(
  record: ModelRecord,
  files: { primary: File; companions: File[]; usdz: File | null },
  thumbnail?: string | null,
): Promise<boolean> {
  setStatus({ status: 'saving', message: `Saving ${record.name}…` })
  try {
    await saveModel({
      id: record.id,
      name: record.name,
      format: record.format,
      unit: record.unit,
      realScale: record.realScale,
      naturalSize: record.naturalSize,
      source: record.asset.source,
      sourceUrl: record.asset.url && /^https?:/i.test(record.asset.url) ? record.asset.url : undefined,
      usdzUrl: record.asset.usdzUrl && /^https?:/i.test(record.asset.usdzUrl) ? record.asset.usdzUrl : undefined,
      primary: files.primary,
      primaryName: files.primary.name,
      companions: files.companions,
      usdz: files.usdz,
      metadata: {
        triangleCount: record.asset.triangleCount,
        meshCount: record.asset.meshCount,
        hasTextures: record.asset.hasTextures,
      },
      config: configurationOf(record),
      thumbnail: thumbnail ?? record.thumbnail ?? null,
    })
    await refreshUsage()
    setStatus({ status: 'saved', message: `Saved ${record.name} locally`, lastSavedAt: Date.now() })
    return true
  } catch (error) {
    const isQuota = error instanceof StorageError && error.kind === 'quota'
    setStatus({ status: isQuota ? 'full' : 'error', message: describe(error) })
    return false
  }
}

export async function persistThumbnail(id: string, dataUrl: string): Promise<void> {
  try {
    await saveThumbnail(id, dataUrl)
  } catch (error) {
    console.warn('[AR Studio] Thumbnail save failed:', error)
  }
}

/** Rebuilds the whole library from IndexedDB. Safe to call once per boot. */
export async function restoreLibrary(onProgress?: (progress: RestoreProgress) => void): Promise<{ restored: number; failed: string[] }> {
  const failed: string[] = []
  let manifests: ModelManifest[] = []
  try {
    manifests = await listManifests()
  } catch (error) {
    setStatus({ status: 'unavailable', message: describe(error) })
    return { restored: 0, failed }
  }
  if (!manifests.length) {
    setStatus({ status: 'idle', message: 'No saved models yet' })
    return { restored: 0, failed }
  }

  setStatus({ status: 'restoring', progress: 0, message: `Restoring ${manifests.length} saved model${manifests.length === 1 ? '' : 's'}…` })
  let restored = 0

  for (const [index, manifest] of manifests.entries()) {
    onProgress?.({ stage: 'Reading saved files', ratio: index / manifests.length, current: manifest.name })
    setStatus({ progress: index / manifests.length })
    try {
      const entry = await getRestoredModel(manifest.id)
      if (!entry) {
        failed.push(manifest.name)
        continue
      }

      const primaryFile = new File([entry.primary.blob], entry.primary.name, { type: entry.primary.type })
      const companionFiles = entry.companions
        .filter((row) => row.role === 'companion')
        .map((row) => new File([row.blob], row.name, { type: row.type }))
      const usdzRow = entry.companions.find((row) => row.role === 'usdz')

      onProgress?.({ stage: `Rebuilding ${manifest.name}`, ratio: (index + 0.3) / manifests.length, current: manifest.name })
      const asset = await loadModelFromFiles([primaryFile, ...companionFiles], (p) =>
        onProgress?.({ stage: `${manifest.name}: ${p.stage}`, ratio: (index + 0.3 + p.ratio * 0.6) / manifests.length }),
      )

      // Public URLs are only kept for bundled samples (Scene Viewer / Quick Look).
      const publicSource = manifest.sourceUrl && /^https?:/i.test(manifest.sourceUrl) ? manifest.sourceUrl : undefined
      asset.url = publicSource
      if (usdzRow) {
        asset.usdzUrl = acquireUrl(manifest.id, usdzRow.key, usdzRow.blob)
      } else if (manifest.usdzUrl && /^https?:/i.test(manifest.usdzUrl)) {
        asset.usdzUrl = manifest.usdzUrl
      }
      asset.source = manifest.source

      registerAsset(manifest.id, asset)

      const config = entry.config
      const record: ModelRecord = {
        id: manifest.id,
        name: config?.name || manifest.name,
        format: manifest.format,
        fileSize: manifest.fileSize,
        unit: config?.unit ?? manifest.unit,
        realScale: config?.realScale ?? manifest.realScale,
        naturalSize: [...manifest.naturalSize] as Vec3,
        position: (config?.position ?? [0, 0, 0]) as Vec3,
        rotation: (config?.rotation ?? [0, 0, 0]) as Vec3,
        scale: (config?.scale ?? [1, 1, 1]) as Vec3,
        locked: config?.locked ?? false,
        visible: config?.visible ?? true,
        thumbnail: entry.thumbnail ?? undefined,
        asset,
        createdAt: manifest.createdAt,
      }
      useModelStore.getState().addRestoredModel(record)
      restored += 1
    } catch (error) {
      console.warn('[AR Studio] Could not restore', manifest.name, error)
      failed.push(manifest.name)
    }
  }

  // Keep the saved order and select the last model, matching a fresh session.
  const models = useModelStore.getState().models
  useModelStore.getState().replaceModels(models, models[models.length - 1]?.id ?? null)

  setStatus({
    // Keep a positive "Saved locally" pill when the library came back, so the
    // header always answers "is my work on disk?" after a reload.
    status: restored > 0 && !failed.length ? 'saved' : 'idle',
    progress: null,
    lastSavedAt: restored > 0 ? Date.now() : null,
    restoredCount: restored,
    message: failed.length ? `Restored ${restored}, ${failed.length} failed` : `Restored ${restored} saved model${restored === 1 ? '' : 's'}`,
  })
  await refreshUsage()
  return { restored, failed }
}

/** Deletes from IndexedDB and releases URLs + GPU memory for that model. */
export async function deleteModelPermanently(id: string): Promise<void> {
  try {
    await deleteModel(id)
  } finally {
    releaseModel(id)
  }
  await refreshUsage()
}

export async function clearSavedModels(): Promise<void> {
  const ids = (await listManifests()).map((m) => m.id)
  for (const id of ids) await deleteModelPermanently(id)
}

/** Copies a model including its stored binaries. */
export async function duplicatePersistedModel(id: string): Promise<{ ok: boolean; name?: string; error?: string }> {
  const source = useModelStore.getState().models.find((m) => m.id === id)
  if (!source) return { ok: false, error: 'Model not found' }
  const newId = shortId()
  const name = `${source.name} copy`
  try {
    const manifest = await duplicateModel(id, newId, name, {
      position: [source.position[0] + 0.6, source.position[1], source.position[2] + 0.3],
      rotation: [...source.rotation] as Vec3,
      scale: [...source.scale] as Vec3,
      visible: source.visible,
      locked: false,
      unit: source.unit,
      realScale: source.realScale,
    })
    if (!manifest) return { ok: false, error: 'The original files are no longer available' }
    return { ok: true, name }
  } catch (error) {
    return { ok: false, error: describe(error) }
  }
}

// ------------------------------------------------------------------ auto-save

let disposeAuto: (() => void) | null = null
const pendingConfigs = new Map<string, ReturnType<typeof setTimeout>>()
const CONFIG_DEBOUNCE_MS = 600

function scheduleConfigSave(record: ModelRecord): void {
  const existing = pendingConfigs.get(record.id)
  if (existing) clearTimeout(existing)
  pendingConfigs.set(
    record.id,
    setTimeout(async () => {
      pendingConfigs.delete(record.id)
      const latest = useModelStore.getState().models.find((m) => m.id === record.id)
      if (!latest) return
      setStatus({ status: 'saving', message: 'Saving changes…' })
      try {
        await saveConfiguration(configurationOf(latest))
        setStatus({ status: 'saved', message: 'Saved locally', lastSavedAt: Date.now() })
      } catch (error) {
        const isQuota = error instanceof StorageError && error.kind === 'quota'
        setStatus({ status: isQuota ? 'full' : 'error', message: describe(error) })
      }
    }, CONFIG_DEBOUNCE_MS),
  )
}

/** Flushes any debounced writes immediately (used on visibility change / unload). */
export async function flushPersistence(): Promise<void> {
  const ids = [...pendingConfigs.keys()]
  for (const id of ids) {
    const timer = pendingConfigs.get(id)
    if (timer) clearTimeout(timer)
    pendingConfigs.delete(id)
    const record = useModelStore.getState().models.find((m) => m.id === id)
    if (!record) continue
    try {
      await saveConfiguration(configurationOf(record))
    } catch (error) {
      console.warn('[AR Studio] Flush failed:', error)
    }
  }
}

function configEquals(a: ModelConfigurationRow | undefined, record: ModelRecord): boolean {
  if (!a) return false
  return (
    a.name === record.name &&
    a.unit === record.unit &&
    a.realScale === record.realScale &&
    a.visible === record.visible &&
    a.locked === record.locked &&
    a.position[0] === record.position[0] &&
    a.position[1] === record.position[1] &&
    a.position[2] === record.position[2] &&
    a.rotation[0] === record.rotation[0] &&
    a.rotation[1] === record.rotation[1] &&
    a.rotation[2] === record.rotation[2] &&
    a.scale[0] === record.scale[0] &&
    a.scale[1] === record.scale[1] &&
    a.scale[2] === record.scale[2]
  )
}

/**
 * Mirrors store changes into IndexedDB: transform/config edits (debounced),
 * thumbnails, and deletions. Returns a disposer.
 */
export function startAutoPersistence(): () => void {
  if (disposeAuto) return disposeAuto

  const previous = new Map(useModelStore.getState().models.map((m) => [m.id, m]))

  const unsubscribe = useModelStore.subscribe((state) => {
    // Deletions
    for (const id of [...previous.keys()]) {
      if (!state.models.some((m) => m.id === id)) {
        previous.delete(id)
        void deleteModelPermanently(id)
      }
    }

    for (const record of state.models) {
      const before = previous.get(record.id)
      previous.set(record.id, record)
      if (!before) continue // new models are persisted explicitly by the importer

      if (record.thumbnail && record.thumbnail !== before.thumbnail) {
        void persistThumbnail(record.id, record.thumbnail)
      }

      const changed =
        !configEquals(before ? configurationOf(before) : undefined, record) ||
        before.name !== record.name ||
        before.position !== record.position ||
        before.rotation !== record.rotation ||
        before.scale !== record.scale ||
        before.unit !== record.unit ||
        before.realScale !== record.realScale ||
        before.visible !== record.visible ||
        before.locked !== record.locked
      if (changed) scheduleConfigSave(record)
    }
  })

  const onHide = () => {
    void flushPersistence()
  }
  window.addEventListener('pagehide', onHide)
  document.addEventListener('visibilitychange', onHide)

  disposeAuto = () => {
    unsubscribe()
    window.removeEventListener('pagehide', onHide)
    document.removeEventListener('visibilitychange', onHide)
    disposeAuto = null
  }
  return disposeAuto
}

/** Re-loads a sample that was saved as a sample (fallback for old rows). */
export async function reloadSample(url: string): Promise<void> {
  await loadModelFromUrl(url)
}

export { formatOfFile }

/**
 * Copies a duplicated model's binaries under the new record id and gives the clone
 * its own USDZ object URL, so deleting the original cannot break the copy.
 */
export async function persistDuplicate(sourceId: string, clone: ModelRecord): Promise<boolean> {
  setStatus({ status: 'saving', message: `Saving ${clone.name}…` })
  try {
    const manifest = await duplicateModel(sourceId, clone.id, clone.name, configurationOf(clone))
    if (!manifest) return false
    const source = await getRestoredModel(sourceId)
    const usdzRow = source?.companions.find((row) => row.role === 'usdz')
    if (usdzRow) clone.asset.usdzUrl = acquireUrl(clone.id, usdzRow.key, usdzRow.blob)
    registerAsset(clone.id, clone.asset)
    setStatus({ status: 'saved', message: `Saved ${clone.name} locally`, lastSavedAt: Date.now() })
    await refreshUsage()
    return true
  } catch (error) {
    const isQuota = error instanceof StorageError && error.kind === 'quota'
    setStatus({ status: isQuota ? 'full' : 'error', message: describe(error) })
    return false
  }
}
