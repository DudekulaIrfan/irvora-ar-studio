/**
 * Backup / restore.
 *
 * Export writes a real ZIP: `manifest.json` + `files/<modelId>/<filename>` +
 * `thumbnails/<modelId>.txt`. Import validates the manifest, never overwrites an
 * existing model silently, and remaps colliding ids.
 */
import { shortId } from '../../utils/format'
import { createZip, readZip } from './zip'
import { getAllRestoredModelsForBackup, restoreFromBackup } from './modelRepository'
import type { ModelManifest } from './types'

export const BACKUP_MANIFEST = 'irvora-ar-studio-backup.json'
export const BACKUP_FORMAT = 'irvora-ar-studio-backup'
export const BACKUP_VERSION = 1

export interface BackupManifest {
  format: typeof BACKUP_FORMAT
  version: number
  exportedAt: string
  app: string
  models: Array<Omit<ModelManifest, 'files'> & { files: Array<{ name: string; role: string; size: number; path: string }> }>
}

function safeName(name: string): string {
  return name.replace(/[^\w.-]+/g, '_')
}

export async function exportBackup(onlyId?: string): Promise<{ blob: Blob; filename: string; modelCount: number }> {
  const restored = await getAllRestoredModelsForBackup()
  const selected = onlyId ? restored.filter((entry) => entry.manifest.id === onlyId) : restored
  if (!selected.length) throw new Error('There are no saved models to export yet.')

  const encoder = new TextEncoder()
  const entries: { name: string; data: Uint8Array }[] = []
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    app: 'AR Studio',
    models: [],
  }

  for (const entry of selected) {
    const folder = safeName(entry.manifest.id)
    const files: BackupManifest['models'][number]['files'] = []

    const primaryPath = `files/${folder}/${safeName(entry.primary.name)}`
    entries.push({ name: primaryPath, data: new Uint8Array(await entry.primary.blob.arrayBuffer()) })
    files.push({ name: entry.primary.name, role: 'primary', size: entry.primary.size, path: primaryPath })

    for (const companion of entry.companions) {
      const path = `files/${folder}/${safeName(companion.name)}`
      entries.push({ name: path, data: new Uint8Array(await companion.blob.arrayBuffer()) })
      files.push({ name: companion.name, role: companion.role, size: companion.size, path })
    }

    if (entry.thumbnail) {
      const thumbPath = `thumbnails/${folder}.txt`
      entries.push({ name: thumbPath, data: encoder.encode(entry.thumbnail) })
    }

    const { files: _files, ...rest } = entry.manifest
    manifest.models.push({ ...rest, files })
  }

  entries.unshift({ name: BACKUP_MANIFEST, data: encoder.encode(JSON.stringify(manifest, null, 2)) })

  const zip = createZip(entries)
  const stamp = new Date().toISOString().slice(0, 10)
  const filename = onlyId ? `ar-studio-model-${safeName(selected[0].manifest.name)}-${stamp}.zip` : `ar-studio-backup-${stamp}.zip`
  return {
    blob: new Blob([zip as unknown as BlobPart], { type: 'application/zip' }),
    filename,
    modelCount: selected.length,
  }
}

export interface ImportResult {
  imported: string[]
  renamed: string[]
  rejected: string[]
}

export async function importBackup(file: File): Promise<ImportResult> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const entries = await readZip(bytes)
  const manifestEntry = entries.find((entry) => entry.name === BACKUP_MANIFEST || entry.name.endsWith('.json') && entry.name.indexOf('/') === -1)
  if (!manifestEntry) throw new Error('This ZIP has no backup manifest — it was not created by AR Studio.')

  let parsed: BackupManifest
  try {
    parsed = JSON.parse(new TextDecoder().decode(manifestEntry.data)) as BackupManifest
  } catch {
    throw new Error('The backup manifest is corrupted (invalid JSON).')
  }
  if (parsed.format !== BACKUP_FORMAT) throw new Error('Unknown backup format — expected an AR Studio backup.')
  if (!Array.isArray(parsed.models)) throw new Error('The backup manifest has no model list.')

  const byPath = new Map(entries.map((entry) => [entry.name, entry]))
  const result: ImportResult = { imported: [], renamed: [], rejected: [] }

  for (const model of parsed.models) {
    const primaryMeta = model.files.find((f) => f.role === 'primary')
    const primaryEntry = primaryMeta ? byPath.get(primaryMeta.path) : undefined
    if (!primaryMeta || !primaryEntry) {
      result.rejected.push(model.name)
      continue
    }

    const isTaken = await restoreFromBackup.isTaken(model.id)
    const id = isTaken ? shortId() : model.id
    if (isTaken) result.renamed.push(model.name)

    const companions = model.files
      .filter((f) => f.role === 'companion' && byPath.has(f.path))
      .map((f) => ({ name: f.name, data: byPath.get(f.path)!.data }))
    const usdzMeta = model.files.find((f) => f.role === 'usdz')
    const usdzEntry = usdzMeta ? byPath.get(usdzMeta.path) : undefined
    const thumbEntry = byPath.get(`thumbnails/${safeName(model.id)}.txt`)

    try {
      await restoreFromBackup.persist({
        id,
        manifest: model,
        primary: { name: primaryMeta.name, data: primaryEntry.data },
        companions,
        usdz: usdzEntry && usdzMeta ? { name: usdzMeta.name, data: usdzEntry.data } : null,
        thumbnail: thumbEntry ? new TextDecoder().decode(thumbEntry.data) : null,
      })
      result.imported.push(model.name)
    } catch {
      result.rejected.push(model.name)
    }
  }

  return result
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 4000)
}
