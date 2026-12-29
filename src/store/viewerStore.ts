import { create } from 'zustand'
import type { BackgroundMode, EnvPreset, TransformMode } from '../types'

interface ViewerState {
  mode: '3d' | 'ar'
  transformMode: TransformMode
  gizmo: boolean
  grid: boolean
  axes: boolean
  wireframe: boolean
  shadows: boolean
  autoRotate: boolean
  env: EnvPreset
  envIntensity: number
  background: BackgroundMode
  cameraType: 'perspective' | 'orthographic'
  fullscreen: boolean
  /** true when the WebGL context was lost and has not been restored yet */
  rendererLost: boolean
  setMode: (mode: '3d' | 'ar') => void
  set: <K extends keyof ViewerState>(key: K, value: ViewerState[K]) => void
  toggle: (key: 'gizmo' | 'grid' | 'axes' | 'wireframe' | 'shadows' | 'autoRotate' | 'fullscreen') => void
}

export const useViewerStore = create<ViewerState>((set) => ({
  mode: '3d',
  transformMode: 'translate',
  gizmo: true,
  grid: true,
  axes: false,
  wireframe: false,
  shadows: true,
  autoRotate: false,
  env: 'studio',
  envIntensity: 1,
  background: 'studio',
  cameraType: 'perspective',
  fullscreen: false,
  rendererLost: false,
  setMode: (mode) => set({ mode }),
  set: (key, value) => set({ [key]: value } as Partial<ViewerState>),
  toggle: (key) => set((state) => ({ [key]: !state[key] }) as Partial<ViewerState>),
}))
