import { create } from 'zustand'
import { shortId } from '../utils/format'

export type ToastKind = 'info' | 'success' | 'error' | 'warn'
export interface Toast {
  id: string
  kind: ToastKind
  title: string
  description?: string
}

interface UIState {
  toasts: Toast[]
  tutorialOpen: boolean
  helpOpen: boolean
  diagnosticsOpen: boolean
  compatibilityOpen: boolean
  arFallbackOpen: boolean
  storageOpen: boolean
  panel: 'transform' | 'scene' | 'info'
  mobileSheet: 'library' | 'tools' | null
  hideTutorial: boolean
  loading: { label: string; ratio: number } | null
  toast: (toast: Omit<Toast, 'id'>) => void
  dismissToast: (id: string) => void
  set: (partial: Partial<UIState>) => void
  setLoading: (loading: UIState['loading']) => void
}

export const useUIStore = create<UIState>((set, get) => ({
  toasts: [],
  tutorialOpen: false,
  helpOpen: false,
  diagnosticsOpen: false,
  compatibilityOpen: false,
  arFallbackOpen: false,
  storageOpen: false,
  panel: 'transform',
  mobileSheet: null,
  hideTutorial: typeof localStorage !== 'undefined' && localStorage.getItem('arstudio:hideTutorial') === '1',
  loading: null,
  toast: (toast) => {
    const id = shortId()
    set((state) => ({ toasts: [...state.toasts.slice(-3), { ...toast, id }] }))
    setTimeout(() => get().dismissToast(id), toast.kind === 'error' ? 8000 : 4500)
  },
  dismissToast: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
  set: (partial) => set(partial),
  setLoading: (loading) => set({ loading }),
}))
