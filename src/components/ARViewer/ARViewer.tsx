import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Camera,
  CameraOff,
  Check,
  ExternalLink,
  Glasses,
  Move3d,
  Plus,
  Rotate3d,
  RotateCcw,
  RotateCw,
  Save,
  ScanLine,
  Scaling,
  Smartphone,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react'
import { arManager, type AREngine, type ARInteractionMode, type ARTransformState } from '../../three/ARManager'
import { sceneManager } from '../../three/SceneManager'
import { useModelStore } from '../../store/modelStore'
import { useARStore } from '../../store/arStore'
import { useUIStore } from '../../store/uiStore'
import { useViewerStore } from '../../store/viewerStore'
import { absoluteUrl, buildSceneViewerIntent, getDeviceInfo } from '../../services/arService'
import { flushPersistence } from '../../services/persistence'
import { isPublicUrl, type DeviceInfo } from '../../utils/device'
import { cx, Spinner } from '../ui'

type Step = 'preflight' | 'starting' | 'live'

interface StartError {
  engine: AREngine
  message: string
  hint?: string
  technical?: string
}

/** In-app webviews (WhatsApp, Instagram, …) block WebXR and often the camera. */
function inAppBrowserName(): string | null {
  const ua = navigator.userAgent
  if (/FBAN|FBAV|FB_IAB/i.test(ua)) return 'Facebook'
  if (/Instagram/i.test(ua)) return 'Instagram'
  if (/WhatsApp/i.test(ua)) return 'WhatsApp'
  if (/Line\//i.test(ua)) return 'LINE'
  if (/Twitter/i.test(ua)) return 'X / Twitter'
  if (/Snapchat/i.test(ua)) return 'Snapchat'
  if (/musical_ly|BytedanceWebview|TikTok/i.test(ua)) return 'TikTok'
  if (/GSA\//i.test(ua)) return 'Google app'
  if (/; wv\)/i.test(ua) && /Version\/\d+\.\d+ Chrome/i.test(ua)) return 'an in-app browser'
  return null
}

/**
 * Full-screen AR layer with an explicit engine choice.
 *
 * Why a pre-flight screen: `XRSession.requestSession('immersive-ar')` must be
 * called directly inside the user's tap. The previous version mounted this
 * component, awaited a capability probe and only then requested the session —
 * Chrome's transient activation had often expired by then, which is exactly the
 * "View in AR does nothing on my Android" failure. Now the request happens in
 * the click handler, and if WebXR is missing the user gets real alternatives
 * instead of a dead button.
 */
export function ARViewer() {
  const rootRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const overlayRef = useRef<HTMLDivElement>(null)

  const [step, setStep] = useState<Step>('preflight')
  const [engine, setEngine] = useState<AREngine>('webxr')
  const [localError, setLocalError] = useState<StartError | null>(null)
  const [device, setDevice] = useState<DeviceInfo | null>(null)
  const [mockTransform, setMockTransform] = useState<ARTransformState>({ scale: 1, yaw: 0, height: 0 })

  const previewParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('arPreview') : null
  const preview = previewParam !== null
  const previewMode: 'scan' | 'edit' = previewParam === 'scan' ? 'scan' : 'edit'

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

  const presenting = preview || step === 'live'
  const shownTransform = preview ? mockTransform : transform
  const shownMode = preview ? previewMode : arMode
  const shownHit = preview ? true : hitDetected
  const shownCount = preview ? (previewMode === 'scan' ? 0 : 1) : placedIds.length
  const shownSelected = preview ? 'preview' : selectedId

  const activeModel = models.find((m) => m.id === activeId) ?? models[0] ?? null
  const publicModelUrl = activeModel?.asset.url && isPublicUrl(activeModel.asset.url) ? absoluteUrl(activeModel.asset.url) : null
  const usdzUrl = activeModel?.asset.usdzUrl ? absoluteUrl(activeModel.asset.usdzUrl) : null
  const inApp = inAppBrowserName()

  // ---- capability probe (display only — never gate a session request on it) ----
  useEffect(() => {
    if (preview) return
    let alive = true
    getDeviceInfo().then((info) => {
      if (!alive) return
      setDevice(info)
      useARStore.getState().patch({ device: info })
    })
    return () => {
      alive = false
    }
  }, [preview])

  useEffect(() => {
    if (preview) {
      setStep('live')
      return
    }
    return () => {
      // Leaving the layer must always release the camera / XR session. end() is
      // idempotent, so an exit race with the unmount cannot double-tear-down.
      if (arManager.isRunning) void arManager.end()
      sceneManager.recover()
    }
  }, [preview])

  /**
   * The one and only exit path (tick button, Exit AR, hardware back, session end).
   * Guarded so repeated taps are ignored, and it never touches the model library.
   */
  const exitInFlight = useRef(false)
  const exit = useCallback(async () => {
    if (exitInFlight.current) return
    exitInFlight.current = true
    try {
      arManager.setAcceptingInput(false) // 1. stop new AR interactions
      await arManager.end() // 2-9. end session, listeners, hit-test, camera, AR clones
      void flushPersistence() // make sure pending transform edits are on disk
      // 10-11. ARManager.onEnd already switched the mode; make sure the viewer
      // loop is alive and actually drew a frame.
      const healthy = sceneManager.recover()
      if (!healthy) {
        useUIStore.getState().toast({
          kind: 'warn',
          title: 'Viewer is recovering',
          description: 'The graphics context was re-created. If the canvas stays blank, press “Retry viewer”.',
        })
      }
    } catch (error) {
      console.error('[AR Studio] AR exit failed:', error)
      // Never leave the user on a black overlay: force the 3D mode back.
      useViewerStore.getState().setMode('3d')
      sceneManager.recover()
    } finally {
      exitInFlight.current = false
    }
  }, [])

  const makeCallbacks = () => ({
    onStatus: (status: {
      phase?: string
      hint?: string
      hit?: boolean
      placed?: number
      selected?: string | null
      mode?: 'scan' | 'edit'
      transform?: ARTransformState | null
      engine?: AREngine
    }) => {
      const patch: Record<string, unknown> = {}
      if (status.phase) patch.phase = status.phase
      if (status.hint !== undefined) patch.hint = status.hint
      if (status.hit !== undefined) patch.hitDetected = status.hit
      if (status.mode !== undefined) patch.arMode = status.mode
      if (status.transform !== undefined) patch.transform = status.transform
      if (status.placed !== undefined) patch.placedIds = Array.from({ length: status.placed }, (_, i) => String(i))
      if (status.selected !== undefined) patch.selectedId = status.selected
      if (Object.keys(patch).length) useARStore.getState().patch(patch as never)
    },
    onError: (message: string, hintText?: string) => {
      useARStore.getState().patch({ error: message, hint: hintText })
      toast({ kind: 'error', title: message, description: hintText })
    },
    onEnd: () => {
      // AR is over (by us or by the browser). Restore the 3D viewer without
      // touching the model library, then verify a frame was drawn.
      useViewerStore.getState().setMode('3d')
      useARStore.getState().reset()
      const drawn = sceneManager.recover()
      if (!drawn) console.warn('[AR Studio] Viewer health check failed after AR exit — recovery screen armed.')
    },
  })

  /**
   * Starts real WebXR AR. `requestImmersiveSession()` is invoked synchronously in
   * the tap handler — everything after it is allowed to await.
   */
  const startWebXR = async () => {
    const canvas = canvasRef.current
    const overlay = overlayRef.current
    if (!canvas || !overlay) return
    const { models: records, activeId: current } = useModelStore.getState()
    if (!records.length) {
      setLocalError({ engine: 'webxr', message: 'No model loaded', hint: 'Pick a model from the library first.' })
      return
    }

    setLocalError(null)
    setEngine('webxr')
    setStep('starting')
    // Persist any pending transform edits before the AR layer takes over.
    void flushPersistence()

    let pendingSession: Promise<XRSession>
    try {
      pendingSession = arManager.requestImmersiveSession(overlay)
    } catch (error) {
      const err = error as Error & { hint?: string; technical?: string }
      setStep('preflight')
      setLocalError({ engine: 'webxr', message: err.message, hint: err.hint, technical: err.technical })
      return
    }

    sceneManager.pause()
    try {
      await arManager.start({
        canvas,
        overlayRoot: overlay,
        records,
        activeRecordId: current,
        callbacks: makeCallbacks(),
        pendingSession,
      })
      setStep('live')
      useARStore.getState().setPhase('scanning')
    } catch (error) {
      const err = error as Error & { hint?: string; technical?: string }
      console.error('[AR Studio] WebXR start failed:', error)
      sceneManager.resume()
      setStep('preflight')
      setLocalError({ engine: 'webxr', message: err.message || 'The AR session could not start.', hint: err.hint, technical: err.technical })
    }
  }

  /** Camera passthrough engine — works on iOS Safari/Chrome, any browser with a camera. */
  const startCamera = async () => {
    const canvas = canvasRef.current
    const overlay = overlayRef.current
    const host = rootRef.current
    if (!canvas || !overlay || !host) return
    const { models: records, activeId: current } = useModelStore.getState()
    if (!records.length) {
      setLocalError({ engine: 'camera', message: 'No model loaded', hint: 'Pick a model from the library first.' })
      return
    }

    setLocalError(null)
    setEngine('camera')
    setStep('starting')
    void flushPersistence()
    sceneManager.pause()
    try {
      await arManager.startCamera({
        canvas,
        overlayRoot: overlay,
        videoHost: host,
        records,
        activeRecordId: current,
        callbacks: makeCallbacks(),
      })
      setStep('live')
      useARStore.getState().setPhase('scanning')
    } catch (error) {
      const err = error as Error & { hint?: string; technical?: string }
      console.error('[AR Studio] camera engine failed to start:', error)
      sceneManager.resume()
      setStep('preflight')
      setLocalError({
        engine: 'camera',
        message: err.message || 'The camera could not be opened.',
        hint: err.hint,
        technical: err.technical,
      })
    }
  }

  const launchSceneViewer = () => {
    if (!publicModelUrl || !activeModel) return
    window.location.href = buildSceneViewerIntent(publicModelUrl, activeModel.name)
  }

  const launchQuickLook = () => {
    if (!usdzUrl) return
    // Safari only honours Quick Look for a direct tap on an <a rel="ar"> element.
    const anchor = document.createElement('a')
    anchor.rel = 'ar'
    anchor.href = usdzUrl
    const img = document.createElement('img')
    img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
    img.alt = activeModel?.name ?? 'AR model'
    anchor.appendChild(img)
    anchor.style.display = 'none'
    document.body.appendChild(anchor)
    anchor.click()
    window.setTimeout(() => anchor.remove(), 1500)
  }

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
  /**
   * Copies the AR size + facing back into the saved 3D record. Deliberately
   * explicit (a button, not an automatic write): the room placement and the 3D
   * scene are different spaces, so silently overwriting the model would surprise.
   */
  const applyArSizeToModel = () => {
    if (preview) return
    const recordId = arManager.getSelectedPlacementRecordId()
    const t = arManager.getSelectedTransform()
    if (!recordId || !t) return
    const yawRadians = (t.yaw * Math.PI) / 180
    useModelStore.getState().updateModel(recordId, {
      scale: [t.scale, t.scale, t.scale],
      rotation: [0, yawRadians, 0],
    })
    toast({ kind: 'success', title: 'Saved to the 3D model', description: `Size ${t.scale.toFixed(2)}× · facing ${Math.round(t.yaw)}° — it will be restored next time.` })
  }

  const webxrReady = Boolean(device?.nativeAR)
  const cameraReady = typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)
  const isAndroid = Boolean(device?.isAndroid)
  const isIOS = Boolean(device?.isIOS)

  const statusText = localError
    ? 'AR unavailable'
    : step === 'starting'
      ? 'Starting…'
      : shownMode === 'scan'
        ? engine === 'camera'
          ? 'Camera mode — tap to place'
          : shownHit
            ? 'Surface found — tap the ground once'
            : 'Scanning for a flat surface'
        : 'Model placed — adjust it below'

  return (
    <div ref={rootRef} className={cx('fixed inset-0 z-40 overflow-hidden', presenting && !preview ? 'bg-transparent' : 'bg-ink-950')}>
      <canvas
        ref={canvasRef}
        className={cx('absolute inset-0 h-full w-full', presenting && !preview ? 'opacity-100' : 'opacity-0')}
        style={{ zIndex: 1 }}
      />

      {/* ------------------------------ pre-flight ------------------------------ */}
      {!presenting && (
        <div className="absolute inset-0 z-20 overflow-y-auto bg-ink-950/98 px-4 pb-8 pt-4 backdrop-blur-xl">
          <div className="mx-auto w-full max-w-md">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold tracking-tight text-white">Show it in your space</h2>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-400">
                  {activeModel ? `Model: ${activeModel.name}` : 'No model selected'} · pick how to launch
                </p>
              </div>
              <button
                type="button"
                onClick={exit}
                aria-label="Close AR"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-white/15 bg-white/5 text-white"
              >
                <X size={16} />
              </button>
            </div>

            {inApp && (
              <div className="mb-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-200">
                  <TriangleAlert size={12} /> You are inside {inApp}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-amber-100/80">
                  In-app browsers block WebXR and usually the camera. Open this page in Chrome (Android) or Safari (iOS) —
                  the ⋯ menu → “Open in browser”.
                </p>
              </div>
            )}

            {localError && (
              <div className="mb-3 rounded-xl border border-red-400/40 bg-red-500/10 p-3">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold text-red-200">
                  <TriangleAlert size={12} /> {localError.message}
                </p>
                {localError.hint && <p className="mt-1 text-[11px] leading-relaxed text-red-100/80">{localError.hint}</p>}
                {localError.technical && (
                  <p className="mt-1.5 break-words rounded-md bg-black/40 p-1.5 font-mono text-[9px] leading-relaxed text-red-200/70">
                    {localError.technical}
                  </p>
                )}
              </div>
            )}

            {step === 'starting' ? (
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center">
                <Spinner size={24} />
                <p className="mt-3 text-sm font-semibold text-white">
                  {engine === 'camera' ? 'Opening the camera…' : 'Starting the AR session…'}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
                  {engine === 'camera'
                    ? 'Allow camera access if your browser asks.'
                    : 'Allow camera access if prompted. AR is powered by WebXR + ARCore.'}
                </p>
                <button type="button" className="btn-ghost mt-4 !text-xs" onClick={() => setStep('preflight')}>
                  Cancel
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {/* 1 — WebXR */}
                <button
                  type="button"
                  onClick={startWebXR}
                  disabled={!webxrReady}
                  className={cx(
                    'w-full rounded-2xl border p-3 text-left transition active:scale-[0.99]',
                    webxrReady ? 'border-mint/50 bg-mint/10' : 'border-white/10 bg-white/[0.02] opacity-60',
                  )}
                >
                  <div className="flex items-center gap-2">
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-mint/20 text-mint">
                      <Glasses size={15} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 text-[13px] font-bold text-white">
                        In-page AR <span className="rounded bg-mint/20 px-1 py-0.5 text-[9px] font-bold text-mint">BEST</span>
                      </p>
                      <p className="text-[10px] text-slate-400">WebXR + ARCore · real surface detection, the model stays put as you walk</p>
                    </div>
                    {webxrReady ? <Check size={14} className="text-mint" /> : <CameraOff size={13} className="text-slate-500" />}
                  </div>
                  {!webxrReady && (
                    <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
                      {device
                        ? device.webxr
                          ? 'This browser has WebXR but reports immersive-ar as unsupported — ARCore / Play Services for AR is probably missing or out of date.'
                          : 'No navigator.xr in this browser. Android needs Chrome; iPhone/iPad has no WebXR at all.'
                        : 'Checking this device…'}
                    </p>
                  )}
                </button>

                {/* 2 — Camera engine */}
                <button
                  type="button"
                  onClick={startCamera}
                  disabled={!cameraReady}
                  className={cx(
                    'w-full rounded-2xl border p-3 text-left transition active:scale-[0.99]',
                    cameraReady ? 'border-accent/45 bg-accent/10' : 'border-white/10 bg-white/[0.02] opacity-60',
                  )}
                >
                  <div className="flex items-center gap-2">
                    <span className="grid h-8 w-8 place-items-center rounded-lg bg-accent/20 text-accent">
                      <Camera size={15} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-bold text-white">
                        Camera mode{' '}
                        <span className="rounded bg-white/10 px-1 py-0.5 text-[9px] font-bold text-white/70">WORKS EVERYWHERE</span>
                      </p>
                      <p className="text-[10px] text-slate-400">
                        Live camera behind the 3D model · manual placement, <b className="text-white/70">no surface tracking</b>
                      </p>
                    </div>
                    <Check size={14} className="text-accent" />
                  </div>
                  <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
                    Use this on iPhone, in-app browsers, or any Android phone without ARCore. The phone is assumed to be
                    ~1.45 m above the floor and you position the model by hand.
                  </p>
                </button>

                {/* 3 — Android Scene Viewer */}
                {isAndroid && (
                  <button
                    type="button"
                    onClick={launchSceneViewer}
                    disabled={!publicModelUrl}
                    className="w-full rounded-2xl border border-white/12 bg-white/[0.03] p-3 text-left active:scale-[0.99] disabled:opacity-50"
                  >
                    <div className="flex items-center gap-2">
                      <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-white">
                        <Smartphone size={15} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-bold text-white">Google Scene Viewer</p>
                        <p className="text-[10px] text-slate-400">
                          {publicModelUrl ? 'Opens the Google app with ARCore tracking' : 'Needs a hosted GLB — sample models have one'}
                        </p>
                      </div>
                      <ExternalLink size={13} className="text-slate-400" />
                    </div>
                  </button>
                )}

                {/* 4 — iOS Quick Look */}
                {isIOS && (
                  <button
                    type="button"
                    onClick={launchQuickLook}
                    disabled={!usdzUrl}
                    className="w-full rounded-2xl border border-white/12 bg-white/[0.03] p-3 text-left active:scale-[0.99] disabled:opacity-50"
                  >
                    <div className="flex items-center gap-2">
                      <span className="grid h-8 w-8 place-items-center rounded-lg bg-white/10 text-white">
                        <Smartphone size={15} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[13px] font-bold text-white">AR Quick Look</p>
                        <p className="text-[10px] text-slate-400">
                          {usdzUrl ? 'Apple’s native AR — real room tracking, hands off to iOS' : 'This model has no USDZ file attached'}
                        </p>
                      </div>
                      <ExternalLink size={13} className="text-slate-400" />
                    </div>
                  </button>
                )}

                <div className="flex items-center justify-between gap-2 pt-1">
                  <p className="text-[10px] leading-relaxed text-slate-500">
                    {device
                      ? `${device.browser}${device.browserVersion ? ' ' + device.browserVersion : ''} · ${device.secureContext ? 'HTTPS' : 'insecure'} · WebXR ${device.webxr ? 'yes' : 'no'} · AR ${device.immersiveAR ? 'ready' : 'unavailable'}`
                      : 'Detecting capabilities…'}
                  </p>
                  <div className="flex shrink-0 gap-1.5">
                    <button
                      type="button"
                      className="rounded-lg border border-white/12 bg-white/5 px-2 py-1 text-[10px] font-semibold text-white"
                      onClick={() => useUIStore.getState().set({ arFallbackOpen: true })}
                    >
                      More ways to open AR
                    </button>
                    <button
                      type="button"
                      className="rounded-lg border border-white/12 bg-white/5 px-2 py-1 text-[10px] font-semibold text-white"
                      onClick={() => useUIStore.getState().set({ diagnosticsOpen: true })}
                    >
                      Diagnostics
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* -------------------------------- live AR -------------------------------- */}
      <div
        ref={overlayRef}
        className={cx(
          'xr-overlay absolute inset-0 flex flex-col justify-between transition-opacity duration-200',
          presenting ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        style={{ paddingTop: 'var(--safe-top)', paddingBottom: 'var(--safe-bottom)', zIndex: 2 }}
      >
        {/* ---------------- top bar ---------------- */}
        <div className="flex items-start justify-between gap-2 p-3" data-ar-control>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center gap-2 rounded-full border border-white/15 bg-black/45 px-3 py-1.5 backdrop-blur-md">
              <span className={cx('h-2 w-2 rounded-full', shownHit ? 'bg-mint' : 'bg-accent')} />
              <span className="text-[11px] font-semibold text-white">{statusText}</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <span className="chip !bg-black/45 !text-[10px] backdrop-blur">
                {engine === 'camera' ? 'Camera · no tracking' : 'WebXR AR'}
              </span>
              {shownCount > 0 && (
                <span className="chip !border-mint/40 !bg-mint/15 !text-[10px] !text-mint backdrop-blur">{shownCount} placed</span>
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
          {shownMode === 'scan' && !shownHit && (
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
                {shownHit ? (engine === 'camera' ? 'Place model here' : 'Place model here') : engine === 'camera' ? 'Aim at the floor…' : 'Point at the floor…'}
              </button>
              <p className="text-center text-[10px] text-white/60">
                {engine === 'camera'
                  ? `Manual placement — drag anywhere to aim · ${shownCount > 0 ? shownCount + ' placed' : 'nothing placed yet'}`
                  : shownCount > 0
                    ? `One tap = one model · ${shownCount} placed`
                    : 'One tap places one model'}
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
                  aria-label="Copy AR size to the 3D model"
                  title="Copy this size and facing to the saved 3D model"
                  onClick={applyArSizeToModel}
                  className="grid w-10 place-items-center rounded-lg bg-white/10 text-white active:bg-white/20"
                >
                  <Save size={13} />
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
            {engine === 'camera'
              ? 'Camera mode: drag = selected tool · two fingers = pinch scale + twist rotate · no surface tracking'
              : 'One-finger drag = selected tool · two fingers = pinch scale + twist rotate'}
          </p>
        </div>
      </div>
    </div>
  )
}
