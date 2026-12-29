import { useEffect, useRef, useState } from 'react'
import {
  Camera,
  Expand,
  Focus,
  Grid3x3,
  HelpCircle,
  Maximize2,
  Minimize2,
  Move3d,
  Rotate3d,
  Scaling,
  Sparkles,
  Upload,
} from 'lucide-react'
import { sceneManager } from '../../three/SceneManager'
import { useModelStore } from '../../store/modelStore'
import { useViewerStore } from '../../store/viewerStore'
import { useUIStore } from '../../store/uiStore'
import { useModelImport } from '../../hooks/useModelImport'
import { effectiveSize } from '../../utils/units'
import { formatCount } from '../../utils/format'
import { SAMPLE_MODELS } from '../../services/sampleModels'
import { Badge, IconButton, Spinner, cx, Segmented } from '../ui'
import { ARButton } from '../ARViewer/ARButton'

export function Viewport() {
  const containerRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [ready, setReady] = useState(false)
  const models = useModelStore((s) => s.models)
  const active = useModelStore((s) => s.models.find((m) => m.id === s.activeId))
  const transformMode = useViewerStore((s) => s.transformMode)
  const fullscreen = useViewerStore((s) => s.fullscreen)
  const grid = useViewerStore((s) => s.grid)
  const loading = useUIStore((s) => s.loading)
  const set = useUIStore((s) => s.set)
  const { importSample } = useModelImport()

  useEffect(() => {
    if (!canvasRef.current || !containerRef.current) return
    sceneManager.init(canvasRef.current, containerRef.current, {
      onSelect: (id) => useModelStore.getState().setActive(id),
    })
    setReady(true)
  }, [])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    if (fullscreen && !document.fullscreenElement) {
      el.requestFullscreen?.().catch(() => useViewerStore.getState().set('fullscreen', false))
    } else if (!fullscreen && document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => undefined)
    }
  }, [fullscreen])

  const size = active ? effectiveSize(active) : null

  return (
    <div ref={containerRef} className="relative h-full w-full overflow-hidden bg-ink-900">
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />

      {/* Top overlay row */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-2 p-3 sm:p-4">
        <div className="pointer-events-auto flex min-w-0 flex-col gap-1.5">
          {active ? (
            <div className="panel flex min-w-0 items-center gap-2 px-2.5 py-1.5">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-mint shadow-[0_0_8px] shadow-mint" />
              <span className="truncate text-xs font-semibold text-white">{active.name}</span>
              <span className="hidden shrink-0 font-mono text-[10px] text-slate-500 sm:inline">
                {formatCount(active.asset.triangleCount)} tris
              </span>
            </div>
          ) : null}
          {size && (
            <div className="chip !bg-ink-850/80 !px-2 !py-1 !text-[10px] backdrop-blur">
              <Ruler />
              {size[0].toFixed(2)} × {size[1].toFixed(2)} × {size[2].toFixed(2)} m
            </div>
          )}
        </div>

        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <div className="hidden lg:block">
            <ARButton />
          </div>
          <div className="flex gap-1.5">
            <Badge tone="accent">
              <Camera size={9} /> 3D viewer
            </Badge>
          </div>
        </div>
      </div>

      {/* Empty state */}
      {!models.length && !loading && (
        <div className="pointer-events-none absolute inset-0 z-10 grid place-items-center p-4">
          <div className="pointer-events-auto w-full max-w-md animate-slide-up rounded-2xl border border-white/10 bg-ink-850/85 p-6 text-center backdrop-blur-xl">
            <div className="mx-auto mb-3 grid h-12 w-12 place-items-center rounded-xl bg-accent/15 text-accent">
              <Upload size={22} />
            </div>
            <h2 className="text-base font-semibold text-white">Drop a 3D model to begin</h2>
            <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
              Upload a GLB, GLTF, OBJ, STL, PLY or FBX file — then place it in your real room with WebXR augmented reality.
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              {SAMPLE_MODELS.slice(0, 3).map((sample) => (
                <button
                  key={sample.id}
                  type="button"
                  onClick={() => importSample(sample)}
                  className="btn-ghost !px-2.5 !py-1 !text-[11px]"
                >
                  <Sparkles size={11} className="text-mint" /> {sample.name}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => set({ helpOpen: true })} className="mt-3 inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-300">
              <HelpCircle size={11} /> How it works
            </button>
          </div>
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div className="absolute inset-0 z-20 grid place-items-center bg-ink-950/70 backdrop-blur-sm">
          <div className="panel w-64 p-4 text-center">
            <Spinner size={22} />
            <p className="mt-3 text-xs font-medium text-slate-200">{loading.label}</p>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
              <div className="h-full rounded-full bg-gradient-to-r from-accent to-mint transition-all duration-200" style={{ width: `${Math.max(4, Math.min(100, loading.ratio * 100))}%` }} />
            </div>
          </div>
        </div>
      )}

      {/* Bottom toolbar */}
      <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col items-center gap-2 p-3 sm:p-4">
        <div className="panel hidden items-center gap-1 p-1.5 sm:flex">
          <Segmented
            value={transformMode}
            onChange={(v) => useViewerStore.getState().set('transformMode', v)}
            options={[
              { value: 'translate', label: <><Move3d size={13} /> <span className="hidden md:inline">Move</span></> },
              { value: 'rotate', label: <><Rotate3d size={13} /> <span className="hidden md:inline">Rotate</span></> },
              { value: 'scale', label: <><Scaling size={13} /> <span className="hidden md:inline">Scale</span></> },
            ]}
            size="sm"
          />
          <span className="mx-1 h-6 w-px bg-white/10" />
          <IconButton label="Toggle grid" active={grid} onClick={() => useViewerStore.getState().toggle('grid')}>
            <Grid3x3 size={15} />
          </IconButton>
          <IconButton label="Frame all models" onClick={() => sceneManager.frameAll()}>
            <Focus size={15} />
          </IconButton>
          <IconButton label="Reset camera" onClick={() => sceneManager.resetView()}>
            <Expand size={15} />
          </IconButton>
          <IconButton label={fullscreen ? 'Exit fullscreen' : 'Fullscreen'} active={fullscreen} onClick={() => useViewerStore.getState().toggle('fullscreen')}>
            {fullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </IconButton>
        </div>
        <p className={cx('hidden text-[10px] text-slate-600 sm:block', !ready && 'invisible')}>
          Drag to orbit · Scroll to zoom · Right-drag to pan · Tap a model to select
        </p>
      </div>
    </div>
  )
}

function Ruler() {
  return (
    <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-slate-500">
      <path d="M3 15L15 3l6 6L9 21z" />
      <path d="M7 11l2 2M11 7l2 2M15 3l2 2" />
    </svg>
  )
}
