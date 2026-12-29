import { useEffect, useRef, useState } from 'react'
import { ExternalLink, Smartphone, TriangleAlert } from 'lucide-react'
import { useUIStore } from '../../store/uiStore'
import { useModelStore } from '../../store/modelStore'
import { absoluteUrl, buildSceneViewerIntent } from '../../services/arService'
import { createFallbackModelViewer, ensureModelViewer, launchQuickLookAnchor } from '../../services/modelViewer'
import { isPublicUrl } from '../../utils/device'
import { Modal, Spinner, Badge } from '../ui'

/**
 * Fallback AR launcher. Used when immersive WebXR AR is not available:
 *  • Android → Google Scene Viewer (model-viewer handoff / intent URL)
 *  • iOS     → Apple AR Quick Look (USDZ)
 */
export function ARFallbackSheet() {
  const open = useUIStore((s) => s.arFallbackOpen)
  const set = useUIStore((s) => s.set)
  const toast = useUIStore((s) => s.toast)
  const activeId = useModelStore((s) => s.activeId)
  const model = useModelStore((s) => s.models.find((m) => m.id === activeId))
  const [busy, setBusy] = useState(false)
  const fallbackRef = useRef<ReturnType<typeof createFallbackModelViewer> | null>(null)

  const publicUrl = model?.asset.url && isPublicUrl(model.asset.url) ? absoluteUrl(model.asset.url) : null
  const usdz = model?.asset.usdzUrl ?? null
  const isIOS = typeof navigator !== 'undefined' && /iPad|iPhone|iPod|Macintosh/.test(navigator.userAgent)

  useEffect(() => () => fallbackRef.current?.dispose(), [])

  const launchSceneViewer = async () => {
    if (!publicUrl || !model) return
    setBusy(true)
    try {
      await ensureModelViewer()
      if (!fallbackRef.current) {
        fallbackRef.current = createFallbackModelViewer({ src: publicUrl, iosSrc: usdz ? absoluteUrl(usdz) : undefined, alt: model.name })
      }
      await new Promise((r) => setTimeout(r, 600))
      try {
        await fallbackRef.current.activateAR()
      } catch {
        // Direct intent handoff (works even if model-viewer AR is unavailable).
        window.location.href = buildSceneViewerIntent(publicUrl, model.name)
      }
    } catch (err) {
      console.error('[AR Studio] Scene Viewer launch failed:', err)
      toast({
        kind: 'error',
        title: 'Could not launch Scene Viewer',
        description: 'Google app / Play Services for AR may be missing or outdated on this device.',
      })
    } finally {
      setBusy(false)
    }
  }

  const launchQuickLook = async () => {
    if (!usdz) return
    setBusy(true)
    try {
      const url = absoluteUrl(usdz)
      await ensureModelViewer()
      if (!fallbackRef.current) {
        fallbackRef.current = createFallbackModelViewer({ src: publicUrl ?? url, iosSrc: url, alt: model?.name })
      }
      await new Promise((r) => setTimeout(r, 500))
      try {
        await fallbackRef.current.activateAR()
      } catch {
        launchQuickLookAnchor(url)
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={() => set({ arFallbackOpen: false })}
      title="Open AR with a system AR viewer"
      subtitle={model ? `${model.name} · ${model.format}` : 'No model selected'}
      size="md"
    >
      <div className="space-y-3">
        <div className="rounded-xl border border-accent/25 bg-accent/[0.07] p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-accent-soft">
            <Smartphone size={12} /> Why a fallback?
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            {isIOS
              ? 'iOS browsers do not implement immersive WebXR AR. Apple AR Quick Look is Apple’s supported way to place models in the real world.'
              : 'This browser does not expose WebXR immersive-ar, so AR Studio hands the model to Google Scene Viewer instead.'}
          </p>
        </div>

        <div className="space-y-2">
          <button
            type="button"
            className="btn-ar w-full !py-3"
            disabled={!publicUrl || busy || isIOS}
            onClick={launchSceneViewer}
          >
            {busy ? <Spinner size={14} /> : <ExternalLink size={14} />} Launch Google Scene Viewer
          </button>
          <p className="text-[10px] leading-relaxed text-slate-500">
            {publicUrl ? (
              <>
                Model URL: <code className="break-all font-mono text-slate-400">{publicUrl}</code>
              </>
            ) : (
              'Scene Viewer needs a public HTTPS model URL. Local uploads live in memory (blob:) and are invisible to other apps — use a sample model or host your GLB.'
            )}
          </p>

          <button type="button" className="btn-ghost w-full !py-3" disabled={!usdz || busy || !isIOS} onClick={launchQuickLook}>
            {busy ? <Spinner size={14} /> : <ExternalLink size={14} />} Launch Apple AR Quick Look
          </button>
          <p className="text-[10px] leading-relaxed text-slate-500">
            {usdz ? 'A USDZ file is available for this model.' : 'Quick Look requires a USDZ file — attach one when uploading (the Astronaut sample includes one).'}
          </p>
        </div>

        <div className="rounded-xl border border-amber-400/25 bg-amber-400/[0.07] p-3">
          <p className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
            <TriangleAlert size={12} /> Heads-up
          </p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
            Scene Viewer and Quick Look are native apps: AR Studio cannot control placement, gestures or capture from there. For the
            full in-page experience (reticle, drag/pinch/twist, anchors) use WebXR on Android Chrome with ARCore.
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          <Badge tone="neutral">ar-modes="webxr scene-viewer quick-look"</Badge>
          <Badge tone="neutral">ar-placement="floor"</Badge>
          <Badge tone="neutral">ar-scale="auto"</Badge>
        </div>
      </div>
    </Modal>
  )
}
