import { useEffect, useState } from 'react'
import { Info, Layers, SlidersHorizontal, Sun } from 'lucide-react'
import { TopNav } from './components/Navigation/TopNav'
import { Viewport } from './components/ModelViewer/Viewport'
import { ModelUploader } from './components/ModelUploader/ModelUploader'
import { ModelLibrary } from './components/ModelLibrary/ModelLibrary'
import { TransformPanel } from './components/TransformControls/TransformPanel'
import { ScenePanel } from './components/LightingControls/ScenePanel'
import { ModelProperties } from './components/ModelProperties/ModelProperties'
import { InstructionModal } from './components/InstructionModal/InstructionModal'
import { HelpPanel } from './components/HelpPanel/HelpPanel'
import { DiagnosticsPanel } from './components/DiagnosticsPanel/DiagnosticsPanel'
import { CompatibilityModal } from './components/ARViewer/CompatibilityModal'
import { ARFallbackSheet } from './components/ARViewer/ARFallbackSheet'
import { ARViewer } from './components/ARViewer/ARViewer'
import { MobileToolbar } from './components/MobileToolbar/MobileToolbar'
import { Toasts } from './components/ui/Toasts'
import { ErrorBoundary } from './components/ErrorBoundary'
import { StoragePanel } from './components/StoragePanel/StoragePanel'
import { usePersistentModels } from './hooks/usePersistentModels'
import { RotateCcw } from 'lucide-react'
import { Segmented, SectionTitle, Sheet } from './components/ui'
import { useUIStore } from './store/uiStore'
import { useViewerStore } from './store/viewerStore'
import { useModelStore } from './store/modelStore'
import { useModelImport } from './hooks/useModelImport'
import { getDeviceInfo } from './services/arService'
import { useARStore } from './store/arStore'
import { useStorageStore } from './store/storageStore'
import { arManager } from './three/ARManager'
import { sceneManager } from './three/SceneManager'

function LibraryCount() {
  const count = useModelStore((s) => s.models.length)
  return <span className="font-mono text-[10px] text-slate-600">{count} item{count === 1 ? '' : 's'}</span>
}

function PanelContent({ panel }: { panel: 'transform' | 'scene' | 'info' }) {
  if (panel === 'scene') return <ScenePanel />
  if (panel === 'info') return <ModelProperties />
  return <TransformPanel />
}

export default function App() {
  const mode = useViewerStore((s) => s.mode)
  const panel = useUIStore((s) => s.panel)
  const set = useUIStore((s) => s.set)
  const mobileSheet = useUIStore((s) => s.mobileSheet)
  const hideTutorial = useUIStore((s) => s.hideTutorial)
  const { importFiles } = useModelImport()
  const [dragOver, setDragOver] = useState(false)
  const { restoring, stage } = usePersistentModels()
  const rendererLost = useViewerStore((s) => s.rendererLost)

  // `?arPreview=scan|edit` renders the AR overlay for UI work without a headset.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    if (params.has('arPreview')) useViewerStore.getState().setMode('ar')
  }, [])

  // Detect capabilities once on boot so every panel can display them.
  useEffect(() => {
    let alive = true
    getDeviceInfo().then((device) => {
      if (alive) useARStore.getState().patch({ device })
    })
    return () => {
      alive = false
    }
  }, [])

  // Dev/testing hook — lets you inspect engines from the browser console.
  useEffect(() => {
    ;(window as unknown as Record<string, unknown>).__arStudio = {
      arManager,
      sceneManager,
      stores: { useModelStore, useViewerStore, useUIStore, useARStore, useStorageStore },
      setMode: (mode: '3d' | 'ar') => useViewerStore.getState().setMode(mode),
    }
  }, [])

  // First-visit tutorial
  useEffect(() => {
    const seen = localStorage.getItem('arstudio:seenTutorial') === '1'
    // Never pop the tutorial over an AR takeover / UI preview — it hides the controls.
    if (new URLSearchParams(window.location.search).has('arPreview')) return
    if (useViewerStore.getState().mode === 'ar') return
    if (!seen && !hideTutorial) {
      set({ tutorialOpen: true })
      localStorage.setItem('arstudio:seenTutorial', '1')
    }
  }, [hideTutorial, set])

  // Global drag & drop anywhere in the app
  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return
      e.preventDefault()
      setDragOver(true)
    }
    const onDragLeave = (e: DragEvent) => {
      if (e.relatedTarget === null) setDragOver(false)
    }
    const onDrop = (e: DragEvent) => {
      e.preventDefault()
      setDragOver(false)
      const files = Array.from(e.dataTransfer?.files ?? [])
      if (files.length) void importFiles(files)
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('dragleave', onDragLeave)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('dragleave', onDragLeave)
      window.removeEventListener('drop', onDrop)
    }
  }, [importFiles])

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      const viewer = useViewerStore.getState()
      const models = useModelStore.getState()
      if (e.key === 'g') viewer.toggle('gizmo')
      else if (e.key === 'w') viewer.set('transformMode', 'translate')
      else if (e.key === 'e') viewer.set('transformMode', 'rotate')
      else if (e.key === 'r') viewer.set('transformMode', 'scale')
      else if (e.key === 'f') viewer.set('fullscreen', !viewer.fullscreen)
      else if (e.key === 'Escape' && models.activeId) models.setActive(null)
      else if ((e.metaKey || e.ctrlKey) && e.key === 'z') {
        e.preventDefault()
        e.shiftKey ? models.redo() : models.undo()
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (models.activeId) models.removeModel(models.activeId)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <>
      <ErrorBoundary>
      <div
        className={`flex h-[100dvh] flex-col overflow-hidden bg-ink-950 ${
          mode === 'ar' ? 'pointer-events-none opacity-0' : ''
        }`}
        aria-hidden={mode === 'ar'}
      >
        <TopNav />

      <div className="flex min-h-0 flex-1">
        {/* Left: upload + library */}
        <aside className="hidden w-[272px] shrink-0 flex-col border-r border-white/[0.07] bg-ink-900/50 lg:flex">
          <div className="border-b border-white/[0.07] p-3">
            <ModelUploader />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <SectionTitle right={<LibraryCount />}>
              Model library
            </SectionTitle>
            <div className="mt-2">
              <ModelLibrary />
            </div>
          </div>
          <div className="border-t border-white/[0.07] p-3">
            <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-2.5">
              <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                <Layers size={11} /> Session library
              </p>
              <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                Models live in this tab only — nothing is uploaded to a server. Refresh to start clean.
              </p>
            </div>
          </div>
        </aside>

        {/* Center: viewport */}
        <main className="relative min-w-0 flex-1">
          <Viewport />
          {dragOver && (
            <div className="pointer-events-none absolute inset-2 z-30 grid place-items-center rounded-2xl border-2 border-dashed border-accent bg-accent/10 backdrop-blur-sm">
              <p className="rounded-full bg-ink-900/90 px-4 py-2 text-sm font-semibold text-white">Drop your 3D model to load it</p>
            </div>
          )}
        </main>

        {/* Right: panels */}
        <aside className="hidden w-[320px] shrink-0 flex-col border-l border-white/[0.07] bg-ink-900/50 xl:flex">
          <div className="border-b border-white/[0.07] p-2">
            <Segmented
              value={panel}
              onChange={(value) => set({ panel: value })}
              options={[
                { value: 'transform', label: <><SlidersHorizontal size={12} /> Transform</> },
                { value: 'scene', label: <><Sun size={12} /> Scene</> },
                { value: 'info', label: <><Info size={12} /> Info</> },
              ]}
              size="sm"
            />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            <PanelContent panel={panel} />
          </div>
        </aside>
      </div>

      <MobileToolbar />

      {restoring && (
        <div className="pointer-events-none fixed inset-x-0 top-0 z-50 flex justify-center p-3">
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-accent/40 bg-ink-900/95 px-3 py-1.5 shadow-panel backdrop-blur">
            <span className="h-2 w-2 animate-pulse rounded-full bg-accent" />
            <span className="text-[11px] font-semibold text-white">{stage}</span>
          </div>
        </div>
      )}

      {rendererLost && (
        <div className="fixed inset-x-0 top-0 z-50 flex justify-center p-3">
          <div className="flex items-center gap-2 rounded-xl border border-amber-400/40 bg-amber-400/15 px-3 py-2 backdrop-blur">
            <span className="text-[11px] font-semibold text-amber-100">Graphics context lost — the browser is restoring it.</span>
            <button type="button" onClick={() => sceneManager.recover()} className="rounded-lg bg-white/10 px-2 py-1 text-[10px] font-semibold text-white">
              <RotateCcw size={10} className="mr-1 inline" /> Retry viewer
            </button>
          </div>
        </div>
      )}

      {/* Mobile sheets */}
      <Sheet open={mobileSheet === 'library'} onClose={() => set({ mobileSheet: null })} title="Model library">
        <div className="space-y-3">
          <ModelLibrary onSelect={() => set({ mobileSheet: null })} />
          <ModelUploader compact />
        </div>
      </Sheet>

      <Sheet open={mobileSheet === 'tools'} onClose={() => set({ mobileSheet: null })} title="Model tools">
        <div className="space-y-3">
          <Segmented
            value={panel}
            onChange={(value) => set({ panel: value })}
            options={[
              { value: 'transform', label: 'Transform' },
              { value: 'scene', label: 'Scene' },
              { value: 'info', label: 'Info' },
            ]}
            size="sm"
          />
          <PanelContent panel={panel} />
        </div>
      </Sheet>

      </div>
      </ErrorBoundary>

      {/* AR takeover — sibling of the shell so it keeps its own stacking + opacity */}
      {mode === 'ar' && <ARViewer />}

      {/* Modals */}
      <InstructionModal />
      <HelpPanel />
      <DiagnosticsPanel />
      <CompatibilityModal />
      <ARFallbackSheet />
      <StoragePanel />
      <Toasts />
    </>
  )
}
