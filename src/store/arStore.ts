import { create } from 'zustand'
import type { DeviceInfo } from '../utils/device'
import type { ARInteractionMode, ARMode, ARTransformState } from '../three/ARManager'

export type ARPhase = 'idle' | 'checking' | 'requesting' | 'scanning' | 'placing' | 'placed' | 'paused' | 'error' | 'ended'

export interface ARAction {
  type: 'message'
  text: string
}

interface ARState {
  phase: ARPhase
  device: DeviceInfo | null
  error: string | null
  hint: string | null
  hitDetected: boolean
  /** id of the model record currently selected inside the AR session */
  selectedId: string | null
  placedIds: string[]
  supportReason: string | null
  scaledBy: number
  /** 'scan' = next ground tap places a model, 'edit' = a model is placed & editable */
  arMode: ARMode
  interaction: ARInteractionMode
  transform: ARTransformState | null
  setPhase: (phase: ARPhase) => void
  patch: (partial: Partial<ARState>) => void
  reset: () => void
}

export const useARStore = create<ARState>((set) => ({
  phase: 'idle',
  device: null,
  error: null,
  hint: null,
  hitDetected: false,
  selectedId: null,
  placedIds: [],
  supportReason: null,
  scaledBy: 1,
  arMode: 'scan',
  interaction: 'move',
  transform: null,
  setPhase: (phase) => set({ phase }),
  patch: (partial) => set(partial),
  reset: () =>
    set({
      phase: 'idle',
      error: null,
      hint: null,
      hitDetected: false,
      selectedId: null,
      placedIds: [],
      scaledBy: 1,
      arMode: 'scan',
      interaction: 'move',
      transform: null,
    }),
}))
