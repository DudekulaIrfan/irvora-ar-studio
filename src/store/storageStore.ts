import { create } from 'zustand'
import type { StorageUsage } from '../services/storage/types'

export type StorageStatus = 'unknown' | 'idle' | 'saving' | 'saved' | 'restoring' | 'error' | 'unavailable' | 'full'

interface StorageState {
  status: StorageStatus
  /** Human readable detail for the badge tooltip / storage panel. */
  message: string | null
  /** 0..1 progress for restores. */
  progress: number | null
  usage: StorageUsage | null
  lastSavedAt: number | null
  restoredCount: number
  set: (partial: Partial<StorageState>) => void
  reset: () => void
}

export const useStorageStore = create<StorageState>((set) => ({
  status: 'unknown',
  message: null,
  progress: null,
  usage: null,
  lastSavedAt: null,
  restoredCount: 0,
  set: (partial) => set(partial),
  reset: () =>
    set({ status: 'unknown', message: null, progress: null, lastSavedAt: null, restoredCount: 0 }),
}))
