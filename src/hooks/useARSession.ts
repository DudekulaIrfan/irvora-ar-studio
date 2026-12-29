import { useCallback } from 'react'
import { useModelStore } from '../store/modelStore'
import { useARStore } from '../store/arStore'
import { useUIStore } from '../store/uiStore'
import { useViewerStore } from '../store/viewerStore'
import { buildSceneViewerIntent, getDeviceInfo } from '../services/arService'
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

  /**
   * Opens the AR layer. Deliberately does *no* awaiting before switching mode:
   * the AR layer's pre-flight screen is what requests the XR session, inside a
   * real tap. Awaiting capability probes here used to burn Chrome's transient
   * user activation, which is why "View in AR" failed silently on Android.
   */
  const requestAR = useCallback(async () => {
    const active = useModelStore.getState().models.find((m) => m.id === useModelStore.getState().activeId)
    if (!active) {
      useUIStore.getState().set({ compatibilityOpen: true })
      return
    }
    useARStore.getState().patch({ error: null, hint: null, supportReason: null })
    useViewerStore.getState().setMode('ar')
    // Probe in the background only to keep the button label honest.
    getDeviceInfo().then((device) => useARStore.getState().patch({ device }))
  }, [])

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
