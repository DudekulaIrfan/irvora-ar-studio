import { useCallback } from 'react'
import { useModelStore } from '../store/modelStore'
import { useARStore } from '../store/arStore'
import { useUIStore } from '../store/uiStore'
import { useViewerStore } from '../store/viewerStore'
import { buildSceneViewerIntent, evaluateARSupport } from '../services/arService'
import { isPublicUrl } from '../utils/device'
import { arManager } from '../three/ARManager'

/**
 * Entry point for the AR button. Decides between:
 *  • native WebXR immersive-ar (Android Chrome / Edge with ARCore)
 *  • Google Scene Viewer / Apple Quick Look fallback via <model-viewer>
 *  • an explicit "not supported" explanation
 */
export function useARSession() {
  const toast = useUIStore((s) => s.toast)
  const setArState = useARStore((s) => s.patch)
  const setPhase = useARStore((s) => s.setPhase)

  const requestAR = useCallback(async () => {
    const active = useModelStore.getState().models.find((m) => m.id === useModelStore.getState().activeId)
    if (!active) {
      useUIStore.getState().set({ compatibilityOpen: true })
      return
    }

    setPhase('checking')
    const report = await evaluateARSupport(active)
    setArState({ device: report.device, supportReason: report.reason })

    if (report.canUseNativeAR) {
      // ARViewer mounts the XR canvas + overlay, then starts the session itself.
      useARStore.getState().patch({ error: null, hint: null })
      useViewerStore.getState().setMode('ar')
      return
    }

    if (report.canUseSceneViewer || report.canUseQuickLook) {
      useUIStore.getState().set({ arFallbackOpen: true })
      return
    }

    // Nothing native is possible — explain why, honestly.
    setPhase('idle')
    useUIStore.getState().set({ compatibilityOpen: true })
    toast({
      kind: 'warn',
      title: 'AR is not available on this device',
      description: report.reason,
    })
  }, [setArState, setPhase, toast])

  const exitAR = useCallback(async () => {
    if (arManager.isRunning) await arManager.end()
    useViewerStore.getState().setMode('3d')
    useARStore.getState().reset()
  }, [])

  const launchSceneViewer = useCallback(
    (model: { name: string; asset: { url?: string } }) => {
      if (!isPublicUrl(model.asset.url)) {
        toast({
          kind: 'error',
          title: 'Scene Viewer needs a public model URL',
          description: 'Local uploads live in browser memory (blob:) and cannot be handed to Scene Viewer. Use a sample model, or host your GLB on HTTPS and load it from a URL.',
        })
        return
      }
      window.location.href = buildSceneViewerIntent(model.asset.url!, model.name)
    },
    [toast],
  )

  return { requestAR, exitAR, launchSceneViewer }
}
