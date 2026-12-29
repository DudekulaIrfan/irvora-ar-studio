import type { ModelRecord, Vec3 } from '../../types'
import {
  STORES,
  getAllFrom,
  getFrom,
  openDatabase,
  putIn,
  req,
  runTransaction,
  type StorageError,
} from './database'
import type {
  ModelConfigurationRow,
  ModelManifest,
  ModelMetadataRow,
  ModelThumbnailRow,
  RestoredModel,
  StoredFileRef,
  StoredFileRow,
} from './types'

/**
 * Reads and writes models + their original files.
 *
 * The rule this module enforces: the *source bytes* are the source of truth.
 * Three.js objects are never persisted — they are rebuilt from these blobs.
 */

export function fileKey(modelId: string, index: number, name: string): string {
  const safe = name.replace(/[^\w.-]+/g, '_').slice(-48)
  return `${modelId}:${index}:${safe}`
}

export interface SaveModelInput {
  id: string
  name: string
  format: ModelManifest['format']
  unit: ModelManifest['unit']
  realScale: number
  naturalSize: Vec3
  source: 'upload' | 'sample'
  sourceUrl?: string
  usdzUrl?: string
  /** The main model file. */
  primary: File | Blob & { name?: string }
  primaryName: string
  /** MTL / textures / .bin */
  companions?: File[]
  /** Optional USDZ companion. */
  usdz?: File | null
  metadata: {
    triangleCount: number
    meshCount: number
    hasTextures: boolean
  }
  config?: Partial<ModelConfigurationRow>
  thumbnail?: string | null
}

function refOf(row: { key: string; name: string; type: string; size: number; role: StoredFileRef['role'] }): StoredFileRef {
  return { key: row.key, name: row.name, type: row.type, size: row.size, role: row.role }
}

/** Saves manifest + binaries + metadata in one transaction so nothing is half-written. */
export async function saveModel(input: SaveModelInput): Promise<ModelManifest> {
  await openDatabase()
  const now = Date.now()

  const primaryKey = fileKey(input.id, 0, input.primaryName)
  const primaryRow: StoredFileRow = {
    key: primaryKey,
    modelId: input.id,
    name: input.primaryName,
    type: input.primary.type || 'application/octet-stream',
    size: input.primary.size,
    role: 'primary',
    blob: input.primary as Blob,
  }

  const companionRows: StoredFileRow[] = (input.companions ?? []).map((file, index) => ({
    key: fileKey(input.id, index + 1, file.name),
    modelId: input.id,
    name: file.name,
    type: file.type || 'application/octet-stream',
    size: file.size,
    role: 'companion' as const,
    blob: file,
  }))

  if (input.usdz) {
    companionRows.push({
      key: fileKey(input.id, companionRows.length + 1, input.usdz.name || 'model.usdz'),
      modelId: input.id,
      name: input.usdz.name || 'model.usdz',
      type: input.usdz.type || 'model/vnd.usdz+zip',
      size: input.usdz.size,
      role: 'usdz',
      blob: input.usdz,
    })
  }

  const usdzUrl = input.usdz ? undefined : input.usdzUrl

  const manifest: ModelManifest = {
    id: input.id,
    name: input.name,
    format: input.format,
    fileSize: input.primary.size,
    unit: input.unit,
    realScale: input.realScale,
    naturalSize: input.naturalSize,
    source: input.source,
    sourceUrl: input.sourceUrl,
    usdzUrl,
    files: [refOf(primaryRow), ...companionRows.map(refOf)],
    createdAt: now,
    updatedAt: now,
  }

  const metadata: ModelMetadataRow = {
    modelId: input.id,
    format: input.format,
    fileSize: input.primary.size,
    triangleCount: input.metadata.triangleCount,
    meshCount: input.metadata.meshCount,
    hasTextures: input.metadata.hasTextures,
    sourceUrl: input.sourceUrl,
    usdzUrl,
    createdAt: now,
    updatedAt: now,
  }

  await runTransaction(
    [STORES.models, STORES.modelFiles, STORES.modelCompanionFiles, STORES.modelMetadata, STORES.modelConfigurations, STORES.modelThumbnails],
    'readwrite',
    async (tx) => {
      tx.objectStore(STORES.models).put(manifest)
      tx.objectStore(STORES.modelFiles).put(primaryRow)
      tx.objectStore(STORES.modelMetadata).put(metadata)
      // Replace companions wholesale so re-saving never leaves orphans.
      const companionStore = tx.objectStore(STORES.modelCompanionFiles)
      for (const row of companionRows) companionStore.put(row)

      const existingConfig = await req(tx.objectStore(STORES.modelConfigurations).get(input.id) as IDBRequest<ModelConfigurationRow | undefined>)
      const config: ModelConfigurationRow = {
        modelId: input.id,
        name: input.name,
        position: input.config?.position ?? [0, 0, 0],
        rotation: input.config?.rotation ?? [0, 0, 0],
        scale: input.config?.scale ?? [1, 1, 1],
        unit: input.config?.unit ?? input.unit,
        realScale: input.config?.realScale ?? input.realScale,
        visible: input.config?.visible ?? true,
        locked: input.config?.locked ?? false,
        updatedAt: now,
      }
      tx.objectStore(STORES.modelConfigurations).put({ ...(existingConfig?.updatedAt ? config : config) })

      if (input.thumbnail) {
        tx.objectStore(STORES.modelThumbnails).put({ modelId: input.id, dataUrl: input.thumbnail, updatedAt: now } satisfies ModelThumbnailRow)
      }
    },
  )

  return manifest
}

/** Manifests only — used to render the library before binaries are re-read. */
export async function listManifests(): Promise<ModelManifest[]> {
  const rows = await getAllFrom<ModelManifest>(STORES.models)
  return rows.sort((a, b) => a.createdAt - b.createdAt)
}

export async function getRestoredModel(id: string): Promise<RestoredModel | null> {
  const [manifest, primary, companions, config, thumbnail] = await Promise.all([
    getFrom<ModelManifest>(STORES.models, id),
    runTransaction([STORES.modelFiles], 'readonly', (tx) =>
      req(tx.objectStore(STORES.modelFiles).index('modelId').getAll(IDBKeyRange.only(id)) as IDBRequest<StoredFileRow[]>),
    ),
    runTransaction([STORES.modelCompanionFiles], 'readonly', (tx) =>
      req(tx.objectStore(STORES.modelCompanionFiles).index('modelId').getAll(IDBKeyRange.only(id)) as IDBRequest<StoredFileRow[]>),
    ),
    getFrom<ModelConfigurationRow>(STORES.modelConfigurations, id),
    getFrom<ModelThumbnailRow>(STORES.modelThumbnails, id),
  ])

  if (!manifest) return null
  const primaryRow = primary[0]
  if (!primaryRow) return null
  return {
    manifest,
    primary: primaryRow,
    companions: companions.sort((a, b) => a.key.localeCompare(b.key)),
    config: config ?? null,
    thumbnail: thumbnail?.dataUrl ?? null,
  }
}

export async function getAllRestorableIds(): Promise<string[]> {
  const manifests = await listManifests()
  return manifests.map((m) => m.id)
}

/** Saves only the user configuration (called on debounced transform changes). */
export async function saveConfiguration(row: ModelConfigurationRow): Promise<void> {
  await putIn(STORES.modelConfigurations, { ...row, updatedAt: Date.now() })
}

export async function saveThumbnail(modelId: string, dataUrl: string): Promise<void> {
  await putIn(STORES.modelThumbnails, { modelId, dataUrl, updatedAt: Date.now() })
}

export async function loadThumbnail(modelId: string): Promise<string | null> {
  const row = await getFrom<ModelThumbnailRow>(STORES.modelThumbnails, modelId)
  return row?.dataUrl ?? null
}

/** Removes a model and every row that references it. */
export async function deleteModel(id: string): Promise<void> {
  await runTransaction(
    [STORES.models, STORES.modelFiles, STORES.modelCompanionFiles, STORES.modelMetadata, STORES.modelConfigurations, STORES.modelThumbnails],
    'readwrite',
    async (tx) => {
      tx.objectStore(STORES.models).delete(id)
      tx.objectStore(STORES.modelMetadata).delete(id)
      tx.objectStore(STORES.modelConfigurations).delete(id)
      tx.objectStore(STORES.modelThumbnails).delete(id)
      const files = await req(tx.objectStore(STORES.modelFiles).index('modelId').getAllKeys(IDBKeyRange.only(id)))
      for (const key of files) tx.objectStore(STORES.modelFiles).delete(key)
      const companions = await req(tx.objectStore(STORES.modelCompanionFiles).index('modelId').getAllKeys(IDBKeyRange.only(id)))
      for (const key of companions) tx.objectStore(STORES.modelCompanionFiles).delete(key)
    },
  )
}

export async function clearAllModels(): Promise<void> {
  const ids = await getAllRestorableIds()
  for (const id of ids) await deleteModel(id)
}

/** Copies stored binaries so a duplicated model is independent of the original. */
export async function duplicateModel(sourceId: string, newId: string, name: string, config?: Partial<ModelConfigurationRow>): Promise<ModelManifest | null> {
  const restored = await getRestoredModel(sourceId)
  if (!restored) return null
  const primaryFile = new File([restored.primary.blob], restored.primary.name, { type: restored.primary.type })
  const companions = restored.companions
    .filter((row) => row.role === 'companion')
    .map((row) => new File([row.blob], row.name, { type: row.type }))
  const usdzRow = restored.companions.find((row) => row.role === 'usdz')

  return saveModel({
    id: newId,
    name,
    format: restored.manifest.format,
    unit: restored.manifest.unit,
    realScale: restored.manifest.realScale,
    naturalSize: restored.manifest.naturalSize,
    source: restored.manifest.source,
    sourceUrl: restored.manifest.sourceUrl,
    usdzUrl: restored.manifest.usdzUrl,
    primary: primaryFile,
    primaryName: restored.primary.name,
    companions,
    usdz: usdzRow ? new File([usdzRow.blob], usdzRow.name, { type: usdzRow.type }) : null,
    metadata: {
      triangleCount: 0,
      meshCount: 0,
      hasTextures: false,
      ...(await readMetadata(sourceId)),
    },
    config: {
      ...restored.config,
      ...config,
      modelId: newId,
      name,
      updatedAt: Date.now(),
    },
    thumbnail: restored.thumbnail,
  })
}

export async function readMetadata(modelId: string): Promise<Partial<ModelMetadataRow>> {
  const row = await getFrom<ModelMetadataRow>(STORES.modelMetadata, modelId)
  if (!row) return {}
  return {
    triangleCount: row.triangleCount,
    meshCount: row.meshCount,
    hasTextures: row.hasTextures,
  }
}

/** Builds the configuration row for a live record (used by the debounced persister). */
export function configurationOf(record: ModelRecord): ModelConfigurationRow {
  return {
    modelId: record.id,
    name: record.name,
    position: [...record.position] as Vec3,
    rotation: [...record.rotation] as Vec3,
    scale: [...record.scale] as Vec3,
    unit: record.unit,
    realScale: record.realScale,
    visible: record.visible,
    locked: record.locked,
    updatedAt: Date.now(),
  }
}

export type { StorageError }

/** Every saved model with its binaries — used by the ZIP exporter. */
export async function getAllRestoredModelsForBackup(): Promise<RestoredModel[]> {
  const ids = await getAllRestorableIds()
  const out: RestoredModel[] = []
  for (const id of ids) {
    const restored = await getRestoredModel(id)
    if (restored) out.push(restored)
  }
  return out
}

/** Writing path used by the backup importer (already-validated bytes). */
export const restoreFromBackup = {
  async isTaken(id: string): Promise<boolean> {
    return Boolean(await getFrom<ModelManifest>(STORES.models, id))
  },

  async persist(input: {
    id: string
    manifest: Omit<ModelManifest, 'files'>
    primary: { name: string; data: Uint8Array }
    companions: Array<{ name: string; data: Uint8Array }>
    usdz: { name: string; data: Uint8Array } | null
    thumbnail: string | null
  }): Promise<void> {
    const primaryBlob = new Blob([input.primary.data as unknown as BlobPart])
    const companionFiles = input.companions.map((c) => new File([c.data as unknown as BlobPart], c.name))
    const usdzFile = input.usdz ? new File([input.usdz.data as unknown as BlobPart], input.usdz.name) : null
    await saveModel({
      id: input.id,
      name: input.manifest.name,
      format: input.manifest.format,
      unit: input.manifest.unit,
      realScale: input.manifest.realScale,
      naturalSize: input.manifest.naturalSize,
      source: input.manifest.source,
      sourceUrl: input.manifest.sourceUrl,
      usdzUrl: input.manifest.usdzUrl,
      primary: primaryBlob,
      primaryName: input.primary.name,
      companions: companionFiles,
      usdz: usdzFile,
      metadata: { triangleCount: 0, meshCount: 0, hasTextures: false },
      config: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], visible: true, locked: false },
      thumbnail: input.thumbnail,
    })
  },
}
