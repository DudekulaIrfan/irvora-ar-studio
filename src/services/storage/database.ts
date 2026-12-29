/**
 * IndexedDB foundation for AR Studio.
 *
 * Everything the app needs to survive a reload lives here. The schema is versioned
 * so future upgrades can migrate instead of dropping data (`onupgradeneeded` below
 * only ever *adds* stores/indexes; per-record migrations go in storageMigration.ts).
 */

export const DB_NAME = 'irvora-ar-studio'
export const DB_VERSION = 1

export const STORES = {
  models: 'models',
  modelFiles: 'modelFiles',
  modelMetadata: 'modelMetadata',
  modelThumbnails: 'modelThumbnails',
  modelCompanionFiles: 'modelCompanionFiles',
  modelConfigurations: 'modelConfigurations',
} as const

export type StoreName = (typeof STORES)[keyof typeof STORES]

export class StorageError extends Error {
  kind: 'unavailable' | 'quota' | 'blocked' | 'transaction' | 'corrupt'
  hint?: string
  constructor(kind: StorageError['kind'], message: string, hint?: string) {
    super(message)
    this.name = 'StorageError'
    this.kind = kind
    this.hint = hint
  }
}

let dbPromise: Promise<IDBDatabase> | null = null

export function resetDatabaseHandle() {
  dbPromise = null
}

/** True when the browser exposes IndexedDB at all (private mode may throw on open). */
export function isIndexedDBAvailable(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null
  } catch {
    return false
  }
}

export function openDatabase(): Promise<IDBDatabase> {
  if (!isIndexedDBAvailable()) {
    return Promise.reject(
      new StorageError(
        'unavailable',
        'This browser does not expose IndexedDB.',
        'Private/incognito windows usually block it. Open the app in a normal tab to keep models saved locally.',
      ),
    )
  }
  if (dbPromise) return dbPromise

  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION)
    } catch (error) {
      reject(new StorageError('unavailable', 'IndexedDB could not be opened.', String(error)))
      return
    }

    request.onupgradeneeded = () => {
      const db = request.result
      // ---- models: one manifest row per model (no binary payloads) ----
      if (!db.objectStoreNames.contains(STORES.models)) {
        const store = db.createObjectStore(STORES.models, { keyPath: 'id' })
        store.createIndex('createdAt', 'createdAt')
        store.createIndex('name', 'name')
      }
      // ---- primary model binary (Blob) ----
      if (!db.objectStoreNames.contains(STORES.modelFiles)) {
        const store = db.createObjectStore(STORES.modelFiles, { keyPath: 'key' })
        store.createIndex('modelId', 'modelId')
      }
      // ---- companion files: MTL, .bin, textures, USDZ ----
      if (!db.objectStoreNames.contains(STORES.modelCompanionFiles)) {
        const store = db.createObjectStore(STORES.modelCompanionFiles, { keyPath: 'key' })
        store.createIndex('modelId', 'modelId')
        store.createIndex('role', 'role')
      }
      // ---- derived metadata ----
      if (!db.objectStoreNames.contains(STORES.modelMetadata)) {
        db.createObjectStore(STORES.modelMetadata, { keyPath: 'modelId' })
      }
      // ---- thumbnails (data URL strings) ----
      if (!db.objectStoreNames.contains(STORES.modelThumbnails)) {
        db.createObjectStore(STORES.modelThumbnails, { keyPath: 'modelId' })
      }
      // ---- user configuration: transform, units, visibility, lock ----
      if (!db.objectStoreNames.contains(STORES.modelConfigurations)) {
        db.createObjectStore(STORES.modelConfigurations, { keyPath: 'modelId' })
      }
    }

    request.onsuccess = () => {
      const db = request.result
      // A newer tab upgrading the schema must be able to take over.
      db.onversionchange = () => {
        db.close()
        dbPromise = null
      }
      db.onclose = () => {
        dbPromise = null
      }
      resolve(db)
    }
    request.onerror = () =>
      reject(
        new StorageError(
          'blocked',
          'The browser refused to open the local database.',
          request.error?.message ?? 'Another tab may be holding an old version. Close other tabs and retry.',
        ),
      )
    request.onblocked = () =>
      reject(new StorageError('blocked', 'The local database is locked by another tab.', 'Close other AR Studio tabs and try again.'))
  })

  return dbPromise
}

function isQuotaError(error: unknown): boolean {
  const err = error as { name?: string; message?: string }
  return err?.name === 'QuotaExceededError' || err?.name === 'NS_ERROR_DOM_QUOTA_REACHED' || /quota/i.test(err?.message ?? '')
}

/** Promise wrapper around a transaction. Resolves after the transaction commits. */
export async function runTransaction<T>(
  stores: StoreName[],
  mode: IDBTransactionMode,
  work: (tx: IDBTransaction) => Promise<T> | T,
): Promise<T> {
  const db = await openDatabase()
  return new Promise<T>((resolve, reject) => {
    let tx: IDBTransaction
    try {
      tx = db.transaction(stores, mode)
    } catch (error) {
      reject(new StorageError('transaction', 'Could not start a database transaction.', String(error)))
      return
    }
    let result: T
    let settled = false
    const fail = (error: unknown) => {
      if (settled) return
      settled = true
      if (isQuotaError(error)) {
        reject(
          new StorageError(
            'quota',
            'The device storage is full.',
            'Delete a model you no longer need (or export a backup and clear it) — the browser refused to write more data.',
          ),
        )
        return
      }
      reject(error instanceof StorageError ? error : new StorageError('transaction', 'The storage operation failed.', String(error)))
    }

    tx.onabort = () => fail(tx.error)
    tx.onerror = () => fail(tx.error)
    tx.oncomplete = () => {
      if (!settled) {
        settled = true
        resolve(result)
      }
    }

    Promise.resolve(work(tx))
      .then((value) => {
        result = value
      })
      .catch(fail)
  })
}

/** Small promise helpers for individual requests. */
export function req<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'))
  })
}

export async function getAllFrom<T>(store: StoreName): Promise<T[]> {
  return runTransaction([store], 'readonly', (tx) => req(tx.objectStore(store).getAll() as IDBRequest<T[]>))
}

export async function getFrom<T>(store: StoreName, key: IDBValidKey): Promise<T | undefined> {
  return runTransaction([store], 'readonly', (tx) => req(tx.objectStore(store).get(key) as IDBRequest<T | undefined>))
}

export async function putIn<S>(store: StoreName, value: S): Promise<void> {
  await runTransaction([store], 'readwrite', (tx) => req(tx.objectStore(store).put(value as unknown as never)))
}

export async function deleteFrom(store: StoreName, key: IDBValidKey): Promise<void> {
  await runTransaction([store], 'readwrite', (tx) => req(tx.objectStore(store).delete(key)))
}

/** Reads every row of a store whose `modelId` index matches. */
export async function getAllByModel<T>(store: StoreName, modelId: string): Promise<T[]> {
  return runTransaction([store], 'readonly', (tx) => {
    const index = tx.objectStore(store).index('modelId')
    return req(index.getAll(IDBValidKeyRange(modelId)) as IDBRequest<T[]>)
  })
}

function IDBValidKeyRange(value: string): IDBKeyRange {
  return IDBKeyRange.only(value)
}
