import { create } from 'zustand'
import type { ModelAsset, ModelRecord, Unit, Vec3 } from '../types'
import { shortId } from '../utils/format'

interface TransformSnapshot {
  id: string
  position: Vec3
  rotation: Vec3
  scale: Vec3
  unit: Unit
  realScale: number
}

interface ModelState {
  models: ModelRecord[]
  activeId: string | null
  past: TransformSnapshot[]
  future: TransformSnapshot[]
  addModel: (data: { name: string; format: ModelRecord['format']; fileSize: number; unit: Unit; asset: ModelAsset; realScale?: number }) => ModelRecord
  /** Inserts a fully-formed record (used when rebuilding the library from IndexedDB). */
  addRestoredModel: (record: ModelRecord) => void
  /** Restores records in one shot without triggering per-record undo entries. */
  replaceModels: (records: ModelRecord[], activeId: string | null) => void
  removeModel: (id: string) => void
  duplicateModel: (id: string) => ModelRecord | null
  setActive: (id: string | null) => void
  /** Patch any user-editable field; transform changes are recorded for undo. */
  updateModel: (id: string, patch: Partial<Pick<ModelRecord, 'position' | 'rotation' | 'scale' | 'unit' | 'realScale' | 'locked' | 'visible' | 'name' | 'thumbnail'>>, opts?: { record?: boolean }) => void
  resetTransform: (id: string) => void
  undo: () => void
  redo: () => void
  clearAll: () => void
  snapshot: () => TransformSnapshot | undefined
  restore: (snap: TransformSnapshot) => void
  getActive: () => ModelRecord | undefined
}

let lastRecordedAt = 0
let lastRecordedId = ''

function snapshotOf(model: ModelRecord): TransformSnapshot {
  return {
    id: model.id,
    position: [...model.position] as Vec3,
    rotation: [...model.rotation] as Vec3,
    scale: [...model.scale] as Vec3,
    unit: model.unit,
    realScale: model.realScale,
  }
}

/** Spread new models out so they do not overlap when several are loaded. */
function spawnPosition(index: number): Vec3 {
  if (index === 0) return [0, 0, 0]
  const ring = Math.floor((index - 1) / 4)
  const slot = (index - 1) % 4
  const angle = (slot / 4) * Math.PI * 2 + ring * 0.4
  const radius = 1.1 + ring * 0.85
  return [Math.cos(angle) * radius, 0, Math.sin(angle) * radius]
}

export const useModelStore = create<ModelState>((set, get) => ({
  models: [],
  activeId: null,
  past: [],
  future: [],

  addModel: ({ name, format, fileSize, unit, asset, realScale = 1 }) => {
    const index = get().models.length
    const record: ModelRecord = {
      id: shortId(),
      name,
      format,
      fileSize,
      unit,
      realScale,
      naturalSize: [...asset.naturalSize] as Vec3,
      position: spawnPosition(index),
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      locked: false,
      visible: true,
      asset,
      createdAt: Date.now(),
    }
    set((state) => ({ models: [...state.models, record], activeId: record.id }))
    return record
  },

  addRestoredModel: (record) =>
    set((state) => {
      if (state.models.some((m) => m.id === record.id)) return state
      return { models: [...state.models, record], activeId: state.activeId ?? record.id }
    }),

  replaceModels: (records, activeId) =>
    set({ models: records, activeId: activeId ?? records[records.length - 1]?.id ?? null, past: [], future: [] }),

  removeModel: (id) =>
    set((state) => {
      const models = state.models.filter((m) => m.id !== id)
      return {
        models,
        activeId: state.activeId === id ? models[models.length - 1]?.id ?? null : state.activeId,
      }
    }),

  duplicateModel: (id) => {
    const source = get().models.find((m) => m.id === id)
    if (!source) return null
    const index = get().models.length
    const clone: ModelRecord = {
      ...source,
      id: shortId(),
      name: `${source.name} copy`,
      position: [source.position[0] + 0.6, source.position[1], source.position[2] + 0.3],
      rotation: [...source.rotation] as Vec3,
      scale: [...source.scale] as Vec3,
      createdAt: Date.now() + index,
      locked: false,
    }
    set((state) => ({ models: [...state.models, clone], activeId: clone.id }))
    return clone
  },

  setActive: (id) => set({ activeId: id }),

  updateModel: (id, patch, opts) => {
    const state = get()
    const current = state.models.find((m) => m.id === id)
    if (!current) return

    const touchesTransform =
      patch.position !== undefined || patch.rotation !== undefined || patch.scale !== undefined || patch.unit !== undefined || patch.realScale !== undefined

    let past = state.past
    const now = Date.now()
    // Coalesce rapid slider / gizmo updates into a single undo entry.
    if (touchesTransform && opts?.record !== false && (now - lastRecordedAt > 700 || lastRecordedId !== id)) {
      past = [...state.past.slice(-49), snapshotOf(current)]
      lastRecordedAt = now
      lastRecordedId = id
    }

    set({
      models: state.models.map((m) => (m.id === id ? { ...m, ...patch } : m)),
      past,
      future: touchesTransform ? [] : state.future,
    })
  },

  resetTransform: (id) => {
    const model = get().models.find((m) => m.id === id)
    if (!model) return
    set((state) => ({
      past: [...state.past.slice(-49), snapshotOf(model)],
      future: [],
      models: state.models.map((m) =>
        m.id === id
          ? {
              ...m,
              position: [m.position[0], 0, m.position[2]] as Vec3,
              rotation: [0, 0, 0] as Vec3,
              scale: [1, 1, 1] as Vec3,
              realScale: 1,
            }
          : m,
      ),
    }))
  },

  undo: () => {
    const state = get()
    const snap = state.past[state.past.length - 1]
    if (!snap) return
    const model = state.models.find((m) => m.id === snap.id)
    if (!model) {
      set({ past: state.past.slice(0, -1) })
      return
    }
    set({
      past: state.past.slice(0, -1),
      future: [...state.future, snapshotOf(model)],
      models: state.models.map((m) => (m.id === snap.id ? { ...m, ...snap } : m)),
    })
  },

  redo: () => {
    const state = get()
    const snap = state.future[state.future.length - 1]
    if (!snap) return
    const model = state.models.find((m) => m.id === snap.id)
    if (!model) {
      set({ future: state.future.slice(0, -1) })
      return
    }
    set({
      future: state.future.slice(0, -1),
      past: [...state.past, snapshotOf(model)],
      models: state.models.map((m) => (m.id === snap.id ? { ...m, ...snap } : m)),
    })
  },

  clearAll: () => set({ models: [], activeId: null, past: [], future: [] }),
  snapshot: () => {
    const active = get().models.find((m) => m.id === get().activeId)
    return active ? snapshotOf(active) : undefined
  },
  restore: (snap) => set((state) => ({ models: state.models.map((m) => (m.id === snap.id ? { ...m, ...snap } : m)) })),
  getActive: () => get().models.find((m) => m.id === get().activeId),
}))
