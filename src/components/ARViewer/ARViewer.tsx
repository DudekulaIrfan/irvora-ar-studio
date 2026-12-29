import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Move3d,
  Plus,
  Rotate3d,
  RotateCcw,
  RotateCw,
  ScanLine,
  Scaling,
  Trash2,
  X,
} from 'lucide-react'
import { arManager, type ARInteractionMode, type ARTransformState } from '../../three/ARManager'
import { sceneManager } from '../../three/SceneManager'
import { useModelStore } from '../../store/modelStore'
import { useARStore } from '../../store/arStore'
import { useUIStore } from '../../store/uiStore'
import { useViewerStore } from '../../store/viewerStore'
import { cx, Spinner } from '../ui'

/**
 * Full-screen immersive AR layer.
 *
 * The <canvas> is handed to the WebXR session and this DOM is the session's
 * `dom-overlay` root. Every element that must NOT be treated as a ground tap is
 * marked `data-ar-control` — ARManager ignores pointer events from those
 * subtrees, which is what stops UI presses from also placing models.
 */
export function ARViewer() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)
  const [starting, setStarting] = useState(true)
  const [presenting, setPresenting] = useState(false)
  const [localError, setLocalError] = useState<{ message: string; hint?: string } | null>(null)
  const [mockTransform, setMockTransform] = useState<ARTransformState>({ scale: 1, yaw: 0, height: 0 })

  const previewParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('arPreview') : null
  const preview = previewParam !== null
  const previewMode: 'scan' | 'edit' = previewParam === 'scan' ? 'scan' : 'edit'

  const phase = useARStore((s) => s.phase)
  const hint = useARStore((s) => s.hint)
  const hitDetected = useARStore((s) => s.hitDetected)
  const placedIds = useARStore((s) => s.placedIds)
  const selectedId = useARStore((s) => s.selectedId)
  const arMode = useARStore((s) => s.arMode)
  const interaction = useARStore((s) => s.interaction)
  const transform = useARStore((s) => s.transform)
  const models = useModelStore((s) => s.models)
  const activeId = useModelStore((s) => s.activeId)
  const toast = useUIStore((s) => s.toast)

  const shownTransform = preview ? mockTransform : transform
  const shownMode = preview ? previewMode : arMode
  const shownHit = preview ? true : hitDetected
  const shownCount = preview ? (previewMode === 'scan' ? 0 : 1) : placedIds.length
  const shownSelected = preview ? 'preview' : selectedId

  const exit = useCallback(async () => {
    await arManager.end()
  }, [])

  useEffect(() => {
    if (preview) {
      setStarting(false)
      setPresenting(true)
      return
    }
    const canvas = canvasRef.current
    const overlay = overlayRef.current
    if (!canvas || !overlay) return
    let mounted = true

    const start = async () => {
      const { models: records, activeId: current } = useModelStore.getState()
      if (!records.length) {
        setLocalError({ message: 'No model loaded', hint: 'Upload a model before starting AR.' })
        setStarting(false)
        return
      }
      sceneManager.pause()
      try {
        await arManager.start({
          canvas,
          overlayRoot: overlay,
          records,
          activeRecordId: current,
          callbacks: {
            onStatus: (status) => {
              if (!mounted) return
              setPresenting(true)
              const patch: Record<string, unknown> = {}
              if (status.phase) patch.phase = status.phase
              if (status.hint !== undefined) patch.hint = status.hint
              if (status.hit !== undefined) patch.hitDetected = status.hit
              if (status.mode !== undefined) patch.arMode = status.mode
              if (status.transform !== undefined) patch.transform = status.transform
              if (status.placed !== undefined) {
                patch.placedIds = Array.from({ length: status.placed }, (_, i) => String(i))
              }
              if (status.selected !== undefined) patch.selectedId = status.selected
              if (Object.keys(patch).length) useARStore.getState().patch(patch as never)
            },
            onError: (message, hintText) => {
              useARStore.getState().patch({ error: message, hint: hintText })
              toast({ kind: 'error', title: message, description: hintText })
            },
            onEnd: () => {
              sceneManager.resume()
              useViewerStore.getState().setMode('3d')
              useARStore.getState().reset()
            },
          },
        })
        if (mounted) {
          setStarting(false)
          setPresenting(true)
        }
        useARStore.getState().setPhase('scanning')
      } catch (error) {
        const err = error as Error & { hint?: string }
        console.error('[AR Studio] AR session failed to start:', error)
        sceneManager.resume()
        if (mounted) {
          setStarting(false)
          setLocalError({ message: err.message || 'AR session could not start.', hint: err.hint })
        }
      }
    }

    start()
    return () => {
      mounted = false
      if (arManager.isRunning) arManager.end()
      sceneManager.resume()
    }
  }, [preview, toast])

  // ---- control helpers (preview mode keeps its own local state) ----
  const updateTransform = (partial: Partial<ARTransformState>) => {
    if (preview) {
      setMockTransform((prev) => ({ ...prev, ...partial }))
      return
    }
    if (partial.scale !== undefined) arManager.setSelectedScale(partial.scale)
    if (partial.yaw !== undefined) arManager.setSelectedYawDegrees(partial.yaw)
    if (partial.height !== undefined) arManager.setSelectedHeight(partial.height)
  }
  const setMode = (mode: ARInteractionMode) => {
    useARStore.getState().patch({ interaction: mode })
    if (!preview) arManager.setInteractionMode(mode)
  }
  const placeOne = () => {
    if (preview) return
    arManager.placeAtReticle()
  }
  const addAnother = () => {
    if (preview) return
    if (!arManager.armPlacement()) return
    useARStore.getState().patch({ selectedId: null, arMode: 'scan' })
  }
  const removeSelected = () => {
    if (preview) return
    arManager.removePlacement()
  }
  const resetSelected = () => {
    if (preview) {
      setMockTransform({ scale: 1, yaw: 0, height: 0 })
      return
    }
    arManager.resetPlacement()
  }
  const nudge = (dx: number, dz: number) => {
    if (preview) return
    arManager.nudgeSelected(dx, dz)
  }

  const statusText = localError
    ? 'AR unavailable'
    : starting
      ? 'Starting AR session…'
      : shownMode === 'scan'
        ? shownHit
          ? 'Surface found — tap the ground once'
          : 'Scanning for a flat surface'
        : 'Model placed — adjust it below'

  return (
    <div className={cx('fixed inset-0 z-40', presenting && !preview ? 'bg-transparent' : 'bg-ink-950')}>
      <canvas
        ref={canvasRef}
        className={cx('absolute inset-0 h-full w-full', presenting && !preview ? 'opacity-100' : 'opacity-0')}
      />

      {/* Hand-off / error layer, shown in the page before the XR session presents */}
      {!presenting && (
        <div className="absolute inset-0 z-20 grid place-items-center p-5">
          <div className="w-full max-w-sm rounded-2xl border border-white/10 bg-ink-850/95 p-5 text-center shadow-panel backdrop-blur-xl">
            {localError ? (
              <>
                <p className="text-sm font-semibold text-white">{localError.message}</p>
                {localError.hint && <p className="mt-2 text-[11px] leading-relaxed text-slate-400">{localError.hint}</p>}
                <div className="mt-4 flex justify-center gap-2">
                  <button type="button" className="btn-ghost !text-xs" onClick={exit}>
                    Back to 3D
                  </button>
                  <button type="button" className="btn-primary !text-xs" onClick={() => useUIStore.getState().set({ diagnosticsOpen: true })}>
                    Run diagnostics
                  </button>
                </div>
              </>
            ) : (
              <>
                <Spinner size={22} />
                <p className="mt-3 text-sm font-semibold text-white">Starting AR session…</p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">Allow camera access if prompted. AR is powered by WebXR + ARCore.</p>
                <button type="button" className="btn-ghost mt-4 !text-xs" onClick={exit}>
                  Cancel
                </button>
              </>
            )}
          </div>
        </div>
      )}

      <div
        ref={overlayRef}
        className={cx(
          'xr-overlay absolute inset-0 flex flex-col justify-between transition-opacity duration-200',
          presenting ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        style={{ paddingTop: 'var(--safe-top)', paddingBottom: 'var(--safe-bottom)' }}
      >
        {/* ---------------- top bar ---------------- */}
        <div className="flex items-start justify-between gap-2 p-3" data-ar-control>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 rounded-full border border-white/15 bg-black/45 px-3 py-1.5 backdrop-blur-md">
              <span className={cx('h-2 w-2 rounded-full', localError ? 'bg-red-400' : starting ? 'bg-amber-300' : shownHit ? 'bg-mint' : 'bg-accent')} />
              <span className="text-[11px] font-semibold text-white">{statusText}</span>
              {starting && <Spinner size={11} />}
            </div>
            <div className="flex flex-wrap gap-1.5">
              <span className="chip !bg-black/45 !text-[10px] backdrop-blur">WebXR AR</span>
              {shownCount > 0 && (
                <span className="chip !border-mint/40 !bg-mint/15 !text-[10px] !text-mint backdrop-blur">
                  {shownCount} placed
                </span>
              )}
              {shownSelected && <span className="chip !bg-black/45 !text-[10px] backdrop-blur">editing</span>}
            </div>
          </div>
          <button
            type="button"
            onClick={exit}
            className="flex items-center gap-1.5 rounded-full border border-red-400/40 bg-red-500/25 px-3.5 py-2 text-[11px] font-semibold text-white backdrop-blur-md active:scale-95"
          >
            <X size={14} /> Exit AR
          </button>
        </div>

        {/* ---------------- centre hint ---------------- */}
        <div className="pointer-events-none flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
          {shownMode === 'scan' && !shownHit && !starting && (
            <div className="relative grid h-28 w-28 place-items-center">
              <span className="absolute inset-0 rounded-full border border-white/40 animate-pulse-ring" />
              <span className="absolute inset-4 rounded-full border border-white/25 animate-pulse-ring" style={{ animationDelay: '0.4s' }} />
              <ScanLine size={30} className="text-white/80" />
            </div>
          )}
          {shownMode === 'scan' && shownHit && (
            <div className="relative grid h-20 w-20 place-items-center">
              <span className="absolute inset-0 rounded-full border-2 border-mint/70" />
              <span className="h-2 w-2 rounded-full bg-mint shadow-[0_0_12px] shadow-mint" />
            </div>
          )}
          <p className="max-w-xs rounded-full bg-black/40 px-3 py-1.5 text-[11px] leading-snug text-white/90 backdrop-blur-sm">
            {hint ??
              (shownMode === 'scan'
                ? shownHit
                  ? 'Tap the ground once to place your model'
                  : 'Move your phone slowly to detect a flat surface'
                : 'Drag to move · pinch to scale · twist to rotate')}
          </p>
        </div>

        {/* ---------------- bottom controls ---------------- */}
        <div className="space-y-2 p-3" data-ar-control>
          {preview && (
            <div className="rounded-xl border border-amber-400/40 bg-amber-400/15 px-3 py-2 text-[10px] leading-snug text-amber-200 backdrop-blur">
              UI PREVIEW ONLY (?arPreview=1) — no camera, no real XR session. Controls are inert.
            </div>
          )}

          {/* which model gets placed next */}
          {shownMode === 'scan' && models.length > 1 && (
            <div className="flex gap-1.5 overflow-x-auto pb-1">
              {models.map((model) => (
                <button
                  key={model.id}
                  type="button"
                  onClick={() => {
                    arManager.setActiveRecord(model.id)
                    useModelStore.getState().setActive(model.id)
                  }}
                  className={cx(
                    'shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium backdrop-blur-md transition',
                    model.id === activeId ? 'border-mint/60 bg-mint/20 text-white' : 'border-white/15 bg-black/45 text-white/80',
                  )}
                >
                  {model.id === activeId && <Check size={10} className="mr-1 inline" />}
                  {model.name}
                </button>
              ))}
            </div>
          )}

          {shownMode === 'scan' ? (
            /* ---------- STEP: place exactly one model ---------- */
            <div className="mx-auto w-full max-w-md space-y-1.5">
              <button
                type="button"
                disabled={!shownHit}
                onClick={placeOne}
                className="w-full rounded-2xl bg-gradient-to-r from-accent via-accent to-mint py-3.5 text-[13px] font-bold text-ink-950 shadow-glow disabled:opacity-40"
              >
                {shownHit ? 'Place model here' : 'Point at the floor…'}
              </button>
              <p className="text-center text-[10px] text-white/60">
                {shownCount > 0 ? `One tap = one model · ${shownCount} placed` : 'One tap places one model'}
              </p>
            </div>
          ) : (
            /* ---------- STEP: edit the placed model ---------- */
            <div className="mx-auto w-full max-w-md space-y-2 rounded-2xl border border-white/12 bg-black/50 p-2.5 backdrop-blur-md">
              <div className="flex gap-1 rounded-xl bg-white/[0.06] p-1">
                {(
                  [
                    { id: 'move' as ARInteractionMode, label: 'Move', icon: <Move3d size={12} /> },
                    { id: 'rotate' as ARInteractionMode, label: 'Rotate', icon: <Rotate3d size={12} /> },
                    { id: 'scale' as ARInteractionMode, label: 'Scale', icon: <Scaling size={12} /> },
                  ]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setMode(tab.id)}
                    className={cx(
                      'flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-semibold transition',
                      interaction === tab.id ? 'bg-mint text-ink-950' : 'text-white/75',
                    )}
                  >
                    {tab.icon}
                    {tab.label}
                  </button>
                ))}
              </div>

              {interaction === 'move' && (
                <div className="flex items-center gap-2.5">
                  <div className="grid shrink-0 grid-cols-3 grid-rows-3 gap-1">
                    <span />
                    <button type="button" aria-label="Move forward" className="grid h-8 w-8 place-items-center rounded-lg bg-white/12 text-white active:bg-white/25" onClick={() => nudge(0, -0.05)}>
                      <ArrowUp size={13} />
                    </button>
                    <span />
                    <button type="button" aria-label="Move left" className="grid h-8 w-8 place-items-center rounded-lg bg-white/12 text-white active:bg-white/25" onClick={() => nudge(-0.05, 0)}>
                      <ArrowLeft size={13} />
                    </button>
                    <button type="button" aria-label="Recentre" className="grid h-8 w-8 place-items-center rounded-lg bg-white/5 text-[8px] font-bold text-white/70" onClick={resetSelected}>
                      RST
                    </button>
                    <button type="button" aria-label="Move right" className="grid h-8 w-8 place-items-center rounded-lg bg-white/12 text-white active:bg-white/25" onClick={() => nudge(0.05, 0)}>
                      <ArrowRight size={13} />
                    </button>
                    <span />
                    <button type="button" aria-label="Move backward" className="grid h-8 w-8 place-items-center rounded-lg bg-white/12 text-white active:bg-white/25" onClick={() => nudge(0, 0.05)}>
                      <ArrowDown size={13} />
                    </button>
                    <span />
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-white/70">
                      <span>Height</span>
                      <span className="font-mono">{shownTransform?.height.toFixed(2) ?? '0.00'} m</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={0.01}
                      value={shownTransform?.height ?? 0}
                      onChange={(e) => updateTransform({ height: Number(e.target.value) })}
                      className="w-full accent-mint"
                    />
                    <div className="flex gap-1.5">
                      <button type="button" className="flex-1 rounded-lg bg-white/10 py-1.5 text-[10px] font-semibold text-white active:bg-white/20" onClick={() => updateTransform({ height: 0 })}>
                        On floor
                      </button>
                      <button type="button" className="flex-1 rounded-lg bg-white/10 py-1.5 text-[10px] font-semibold text-white active:bg-white/20" onClick={resetSelected}>
                        <RotateCcw size={10} className="mr-0.5 inline" /> Reset
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {interaction === 'rotate' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] text-white/70">
                    <span>Rotation</span>
                    <span className="font-mono">{Math.round(shownTransform?.yaw ?? 0)}°</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={359}
                    step={1}
                    value={shownTransform?.yaw ?? 0}
                    onChange={(e) => updateTransform({ yaw: Number(e.target.value) })}
                    className="w-full accent-mint"
                  />
                  <div className="flex gap-1.5">
                    <button type="button" className="flex-1 rounded-lg bg-white/10 py-1.5 text-[10px] font-semibold text-white active:bg-white/20" onClick={() => updateTransform({ yaw: (shownTransform?.yaw ?? 0) - 15 })}>
                      <RotateCcw size={10} className="mr-0.5 inline" /> 15°
                    </button>
                    <button type="button" className="flex-1 rounded-lg bg-white/10 py-1.5 text-[10px] font-semibold text-white active:bg-white/20" onClick={() => updateTransform({ yaw: (shownTransform?.yaw ?? 0) + 15 })}>
                      <RotateCw size={10} className="mr-0.5 inline" /> 15°
                    </button>
                    <button type="button" className="flex-1 rounded-lg bg-white/10 py-1.5 text-[10px] font-semibold text-white active:bg-white/20" onClick={() => updateTransform({ yaw: (shownTransform?.yaw ?? 0) + 90 })}>
                      90°
                    </button>
                    <button type="button" className="flex-1 rounded-lg bg-white/10 py-1.5 text-[10px] font-semibold text-white active:bg-white/20" onClick={() => updateTransform({ yaw: 0 })}>
                      <RotateCcw size={10} className="mr-0.5 inline" />
                    </button>
                  </div>
                </div>
              )}

              {interaction === 'scale' && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[10px] text-white/70">
                    <span>Size</span>
                    <span className="font-mono">{(shownTransform?.scale ?? 1).toFixed(2)}×</span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={3}
                    step={0.01}
                    value={shownTransform?.scale ?? 1}
                    onChange={(e) => updateTransform({ scale: Number(e.target.value) })}
                    className="w-full accent-mint"
                  />
                  <div className="flex gap-1.5">
                    <button type="button" className="flex-1 rounded-lg bg-white/10 py-1.5 text-[11px] font-bold text-white active:bg-white/20" onClick={() => updateTransform({ scale: Math.max(0.2, (shownTransform?.scale ?? 1) * 0.9) })}>
                      −
                    </button>
                    <button type="button" className="flex-1 rounded-lg bg-white/10 py-1.5 text-[10px] font-semibold text-white active:bg-white/20" onClick={() => updateTransform({ scale: 1 })}>
                      1:1 size
                    </button>
                    <button type="button" className="flex-1 rounded-lg bg-white/10 py-1.5 text-[11px] font-bold text-white active:bg-white/20" onClick={() => updateTransform({ scale: Math.min(3, (shownTransform?.scale ?? 1) * 1.1) })}>
                      +
                    </button>
                  </div>
                </div>
              )}

              <div className="flex gap-1.5 border-t border-white/10 pt-2">
                <button
                  type="button"
                  onClick={addAnother}
                  disabled={shownCount >= 12}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-white/10 py-2 text-[11px] font-semibold text-white active:bg-white/20 disabled:opacity-40"
                >
                  <Plus size={12} /> Add another
                </button>
                <button
                  type="button"
                  onClick={removeSelected}
                  className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-red-400/40 bg-red-500/20 py-2 text-[11px] font-semibold text-red-200 active:bg-red-500/30"
                >
                  <Trash2 size={12} /> Delete
                </button>
                <button
                  type="button"
                  aria-label="Done — back to 3D viewer"
                  onClick={exit}
                  className="grid w-10 place-items-center rounded-lg bg-white/10 text-white active:bg-white/20"
                >
                  <Check size={14} />
                </button>
              </div>
            </div>
          )}

          <p className="text-center text-[10px] text-white/55">
            {phase === 'scanning' || starting
              ? 'Point the camera at the floor · move slowly'
              : 'One-finger drag = selected tool · two fingers = pinch scale + twist rotate'}
          </p>
        </div>
      </div>
    </div>
  )
}
