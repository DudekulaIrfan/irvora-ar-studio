/**
 * Boot-time integrity pass.
 *
 * IndexedDB can be left half-written (tab killed mid-save, quota hit, schema bump
 * from a newer deploy). Instead of failing the whole restore, we drop the broken
 * rows, keep everything that is still valid, and report what happened.
 */
import { STORES, deleteFrom, getAllFrom, getFrom, openDatabase, req, runTransaction } from './database'
import type { ModelManifest, StoredFileRow } from './types'

export interface MigrationReport {
  checked: number
  repaired: number
  removed: string[]
  orphanFiles: number
}

export async function verifyAndRepairLibrary(): Promise<MigrationReport> {
  const report: MigrationReport = { checked: 0, repaired: 0, removed: [], orphanFiles: 0 }
  await openDatabase()

  const manifests = await getAllFrom<ModelManifest>(STORES.models)
  report.checked = manifests.length

  const validIds = new Set<string>()
  for (const manifest of manifests) {
    try {
      const primaries = await runTransaction([STORES.modelFiles], 'readonly', (tx) =>
        req(tx.objectStore(STORES.modelFiles).index('modelId').getAll(IDBKeyRange.only(manifest.id)) as IDBRequest<StoredFileRow[]>),
      )
      const primary = primaries[0]
      const usable = Boolean(primary && primary.blob && primary.blob.size > 0)
      if (!usable) {
        // Manifest without bytes (interrupted save): drop it so the UI never
        // shows an un-restorable entry.
        await deleteManifest(manifest.id)
        report.removed.push(manifest.name)
        continue
      }
      validIds.add(manifest.id)
    } catch {
      report.removed.push(manifest.name)
      report.repaired += 1
    }
  }

  // Prune orphaned rows that reference models that no longer exist.
  for (const store of [STORES.modelFiles, STORES.modelCompanionFiles] as const) {
    const rows = await getAllFrom<StoredFileRow>(store)
    for (const row of rows) {
      if (validIds.has(row.modelId)) continue
      await deleteFrom(store, row.key)
      report.orphanFiles += 1
    }
  }

  return report
}

async function deleteManifest(id: string) {
  await runTransaction([STORES.models], 'readwrite', (tx) => {
    tx.objectStore(STORES.models).delete(id)
  })
}

/** True when a manifest row exists for the given id. */
export async function manifestExists(id: string): Promise<boolean> {
  return Boolean(await getFrom<ModelManifest>(STORES.models, id))
}
