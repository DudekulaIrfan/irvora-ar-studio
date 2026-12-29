/**
 * Storage quota + persistence requests.
 *
 * Browsers may evict IndexedDB data under pressure, and Safari additionally wipes
 * it after ~7 days of not being used for some site types. We therefore *request*
 * persistence (best effort) and always tell the user what the browser actually
 * reported — never that storage is guaranteed.
 */
import type { StorageUsage } from './types'

export async function requestPersistentStorage(): Promise<boolean> {
  if (typeof navigator === 'undefined' || !navigator.storage?.persist) return false
  try {
    if (navigator.storage.persisted && (await navigator.storage.persisted())) return true
    return await navigator.storage.persist()
  } catch {
    return false
  }
}

export async function isPersisted(): Promise<boolean> {
  try {
    return Boolean(navigator.storage?.persisted && (await navigator.storage.persisted()))
  } catch {
    return false
  }
}

export async function estimateStorage(): Promise<StorageUsage> {
  try {
    const estimate = navigator.storage?.estimate ? await navigator.storage.estimate() : null
    const usage = estimate?.usage ?? 0
    const quota = estimate?.quota ?? 0
    return {
      usage,
      quota,
      ratio: quota > 0 ? Math.min(1, usage / quota) : 0,
      persisted: await isPersisted(),
    }
  } catch {
    return { usage: 0, quota: 0, ratio: 0, persisted: false }
  }
}

/** Above this share of the quota the UI warns before a write fails. */
export const QUOTA_WARN_RATIO = 0.85

export function describeUsage(usage: StorageUsage): string {
  const mb = (bytes: number) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`)
  if (!usage.quota) return 'Storage quota unknown'
  return `${mb(usage.usage)} used of ~${mb(usage.quota)} (${Math.round(usage.ratio * 100)}%)`
}
