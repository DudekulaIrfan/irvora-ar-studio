import { beforeEach, describe, expect, it, vi } from 'vitest'
import 'fake-indexeddb/auto'
import {
  clearAllModels,
  deleteModel,
  duplicateModel,
  getAllRestorableIds,
  getRestoredModel,
  listManifests,
  loadThumbnail,
  saveConfiguration,
  saveModel,
  saveThumbnail,
} from '../services/storage/modelRepository'
import { resetDatabaseHandle, STORES, getAllFrom, putIn } from '../services/storage/database'
import { verifyAndRepairLibrary } from '../services/storage/storageMigration'
import { createZip, readZip, crc32 } from '../services/storage/zip'
import { exportBackup, importBackup } from '../services/storage/backup'

function fileOf(name: string, text: string, type = 'application/octet-stream'): File {
  return new File([new TextEncoder().encode(text)], name, { type })
}

const base = {
  unit: 'm' as const,
  realScale: 1,
  naturalSize: [1, 1, 1] as [number, number, number],
  source: 'upload' as const,
  metadata: { triangleCount: 12, meshCount: 1, hasTextures: false },
}

async function reset() {
  await clearAllModels()
  for (const store of Object.values(STORES)) {
    const rows = await getAllFrom<{ id?: string; key?: string; modelId?: string }>(store)
    for (const row of rows) {
      const key = row.id ?? row.key ?? row.modelId
      if (key) await putIn(store, row).catch(() => undefined)
    }
  }
  resetDatabaseHandle()
}

describe('model repository', () => {
  beforeEach(async () => {
    await reset()
  })

  it('saves a model manifest and its original binary', async () => {
    const manifest = await saveModel({
      ...base,
      id: 'm1',
      name: 'Cube',
      format: 'GLB',
      primary: fileOf('cube.glb', 'binary-cube'),
      primaryName: 'cube.glb',
    })
    expect(manifest.id).toBe('m1')

    const restored = await getRestoredModel('m1')
    expect(restored).not.toBeNull()
    expect(restored!.primary.name).toBe('cube.glb')
    expect(await restored!.primary.blob.text()).toBe('binary-cube')
  })

  it('stores companion textures and the USDZ file separately', async () => {
    await saveModel({
      ...base,
      id: 'm2',
      name: 'Obj',
      format: 'OBJ',
      primary: fileOf('chair.obj', 'v 0 0 0'),
      primaryName: 'chair.obj',
      companions: [fileOf('chair.mtl', 'newmtl x'), fileOf('wood.png', 'png', 'image/png')],
      usdz: fileOf('chair.usdz', 'usdz'),
    })
    const restored = await getRestoredModel('m2')
    expect(restored!.companions.map((c) => c.name).sort()).toEqual(['chair.mtl', 'chair.usdz', 'wood.png'])
    expect(restored!.companions.find((c) => c.role === 'usdz')?.name).toBe('chair.usdz')
  })

  it('persists and reloads transforms', async () => {
    await saveModel({ ...base, id: 'm3', name: 'T', format: 'GLB', primary: fileOf('t.glb', 'x'), primaryName: 't.glb' })
    await saveConfiguration({
      modelId: 'm3',
      name: 'T renamed',
      position: [1, 2, 3],
      rotation: [0.1, 0.2, 0.3],
      scale: [2, 2, 2],
      unit: 'cm',
      realScale: 1.5,
      visible: false,
      locked: true,
      updatedAt: Date.now(),
    })
    const restored = await getRestoredModel('m3')
    expect(restored!.config).toMatchObject({
      name: 'T renamed',
      position: [1, 2, 3],
      scale: [2, 2, 2],
      unit: 'cm',
      realScale: 1.5,
      visible: false,
      locked: true,
    })
  })

  it('deletes a model with all of its rows', async () => {
    await saveModel({
      ...base,
      id: 'm4',
      name: 'Del',
      format: 'GLB',
      primary: fileOf('d.glb', 'x'),
      primaryName: 'd.glb',
      companions: [fileOf('d.mtl', 'mtl')],
    })
    await saveThumbnail('m4', 'data:image/jpeg;base64,AAA')
    expect(await loadThumbnail('m4')).toBe('data:image/jpeg;base64,AAA')

    await deleteModel('m4')
    expect(await getRestoredModel('m4')).toBeNull()
    expect(await loadThumbnail('m4')).toBeNull()
    const files = await getAllFrom<{ modelId: string }>(STORES.modelFiles)
    const companions = await getAllFrom<{ modelId: string }>(STORES.modelCompanionFiles)
    expect(files.filter((f) => f.modelId === 'm4')).toHaveLength(0)
    expect(companions.filter((f) => f.modelId === 'm4')).toHaveLength(0)
  })

  it('duplicates a model with independent binaries', async () => {
    await saveModel({ ...base, id: 'm5', name: 'Src', format: 'GLB', primary: fileOf('s.glb', 'src-bytes'), primaryName: 's.glb' })
    const copy = await duplicateModel('m5', 'm5-copy', 'Src copy', { position: [1, 0, 0] })
    expect(copy?.name).toBe('Src copy')
    const duplicated = await getRestoredModel('m5-copy')
    expect(await duplicated!.primary.blob.text()).toBe('src-bytes')
    expect(duplicated!.config?.position).toEqual([1, 0, 0])

    await deleteModel('m5')
    expect(await getRestoredModel('m5-copy')).not.toBeNull()
  })

  it('lists several models in insertion order', async () => {
    for (const id of ['a', 'b', 'c']) {
      await saveModel({ ...base, id, name: id.toUpperCase(), format: 'GLB', primary: fileOf(`${id}.glb`, id), primaryName: `${id}.glb` })
    }
    const ids = await getAllRestorableIds()
    expect(ids).toHaveLength(3)
    expect((await listManifests()).map((m) => m.name)).toEqual(['A', 'B', 'C'])
  })

  it('reports and repairs a manifest whose binary is missing', async () => {
    await saveModel({ ...base, id: 'broken', name: 'Broken', format: 'GLB', primary: fileOf('b.glb', 'x'), primaryName: 'b.glb' })
    // Simulate an interrupted write: the manifest row exists, the blob does not.
    const files = await getAllFrom<{ key: string }>(STORES.modelFiles)
    const { deleteFrom } = await import('../services/storage/database')
    for (const row of files.filter((f) => f.key.startsWith('broken'))) await deleteFrom(STORES.modelFiles, row.key)

    const report = await verifyAndRepairLibrary()
    expect(report.removed).toContain('Broken')
    expect(await getRestoredModel('broken')).toBeNull()
  })

  it('surfaces quota failures instead of throwing raw errors', async () => {
    const spy = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' })
    })
    await expect(
      saveModel({ ...base, id: 'q', name: 'Q', format: 'GLB', primary: fileOf('q.glb', 'x'), primaryName: 'q.glb' }),
    ).rejects.toMatchObject({ kind: 'quota' })
    spy.mockRestore()
  })
})

describe('zip + backup', () => {
  it('round-trips entries through a real ZIP container', async () => {
    const zip = createZip([
      { name: 'a.txt', data: new TextEncoder().encode('hello') },
      { name: 'dir/b.bin', data: new Uint8Array([1, 2, 3, 4]) },
    ])
    const entries = await readZip(zip)
    expect(entries.map((e) => e.name)).toEqual(['a.txt', 'dir/b.bin'])
    expect(new TextDecoder().decode(entries[0].data)).toBe('hello')
    expect([...entries[1].data]).toEqual([1, 2, 3, 4])
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
  })

  it('exports a backup and re-imports it without overwriting existing models', async () => {
    await saveModel({
      ...base,
      id: 'ex1',
      name: 'Export me',
      format: 'GLB',
      primary: fileOf('ex.glb', 'exported-bytes'),
      primaryName: 'ex.glb',
      companions: [fileOf('ex.mtl', 'mtl')],
    })
    const { blob, modelCount } = await exportBackup()
    expect(modelCount).toBe(1)

    const zipFile = new File([blob], 'backup.zip', { type: 'application/zip' })
    const result = await importBackup(zipFile)
    // The id already exists, so the importer must keep the original untouched and
    // create a copy under a new id.
    expect(result.renamed).toEqual(['Export me'])
    expect((await getRestoredModel('ex1'))!.primary.name).toBe('ex.glb')
    expect(result.imported).toHaveLength(1)
    expect(await getAllRestorableIds()).toHaveLength(2)
  })

  it('rejects a ZIP that is not an AR Studio backup', async () => {
    const zip = createZip([{ name: 'readme.txt', data: new TextEncoder().encode('nope') }])
    await expect(importBackup(new File([zip as unknown as BlobPart], 'x.zip'))).rejects.toThrow(/manifest/i)
  })
})
