import type { ModelRecord } from '../types'
import { detectCapabilities, isPublicUrl, recommendedARMode, type ARMode, type DeviceInfo } from '../utils/device'

export type DiagnosticStatus = 'pass' | 'fail' | 'unsupported' | 'unverified'

export interface DiagnosticResult {
  id: string
  label: string
  status: DiagnosticStatus
  detail: string
  technical?: string
}

export interface ARSupportReport {
  device: DeviceInfo
  mode: ARMode
  canUseNativeAR: boolean
  canUseSceneViewer: boolean
  canUseQuickLook: boolean
  reason: string
}

/** Cached capability detection (browser probes are expensive to repeat). */
let cached: Promise<DeviceInfo> | null = null
export function getDeviceInfo(force = false): Promise<DeviceInfo> {
  if (!cached || force) cached = detectCapabilities()
  return cached
}

export async function evaluateARSupport(activeModel?: ModelRecord | null): Promise<ARSupportReport> {
  const device = await getDeviceInfo()
  const mode = recommendedARMode(device)
  const hasPublicModelUrl = isPublicUrl(activeModel?.asset.url)
  const hasUsdz = Boolean(activeModel?.asset.usdzUrl)

  let reason = ''
  if (device.nativeAR) {
    reason = 'WebXR immersive-ar with hit-testing is available — in-page AR will be used.'
  } else if (device.isAndroid) {
    reason = hasPublicModelUrl
      ? 'WebXR AR is unavailable in this browser, so Google Scene Viewer will be used.'
      : 'WebXR AR is unavailable and this model has no public URL, so Scene Viewer cannot load it. Use a sample model or host the GLB on HTTPS.'
  } else if (device.isIOS) {
    reason = hasUsdz
      ? 'iOS does not expose immersive WebXR AR — Apple AR Quick Look will be used with the USDZ file.'
      : 'iOS does not expose immersive WebXR AR. Quick Look needs a USDZ file: attach one when uploading (or use the Astronaut sample).'
  } else {
    reason = device.secureContext
      ? 'This browser has no WebXR AR support. The 3D viewer remains fully functional.'
      : 'AR requires HTTPS. Load this page over a secure context to enable AR.'
  }

  return {
    device,
    mode,
    canUseNativeAR: device.nativeAR,
    canUseSceneViewer: device.isAndroid && hasPublicModelUrl,
    canUseQuickLook: device.isIOS && hasUsdz,
    reason,
  }
}

/** Google Scene Viewer intent URL (Android). */
export function buildSceneViewerIntent(modelUrl: string, title: string, fallbackUrl = window.location.href): string {
  const params = new URLSearchParams({
    file: modelUrl,
    mode: 'ar_preferred',
    title,
    resizable: 'true',
  })
  return (
    `intent://arvr.google.com/scene-viewer/1.0?${params.toString()}` +
    `#Intent;scheme=https;package=com.google.android.googlequicksearchbox;` +
    `action=android.intent.action.VIEW;` +
    `S.browser_fallback_url=${encodeURIComponent(fallbackUrl)};end;`
  )
}

/** Absolute URL for a (same-origin) asset, required by Scene Viewer / Quick Look. */
export function absoluteUrl(url: string): string {
  return new URL(url, window.location.href).href
}

export function isQuickLookCapable(device: DeviceInfo): boolean {
  return device.isIOS
}

/**
 * Runs every AR diagnostic that can be executed on this device right now.
 * Anything that genuinely cannot be executed is reported as `unverified` —
 * never as a pass.
 */
export async function runDiagnostics(activeModel?: ModelRecord | null): Promise<DiagnosticResult[]> {
  const results: DiagnosticResult[] = []
  const device = await getDeviceInfo(true)

  results.push({
    id: 'secure-context',
    label: 'Secure context (HTTPS or localhost)',
    status: device.secureContext ? 'pass' : 'fail',
    detail: device.secureContext
      ? 'Page is a secure context; getUserMedia / WebXR are permitted.'
      : 'Page is not secure. WebXR and camera access are blocked — serve over HTTPS.',
    technical: `window.isSecureContext = ${device.secureContext}; origin = ${window.location.origin}`,
  })

  // WebGL (real context creation + offscreen pixel read)
  let webglOk = false
  let webglDetail = ''
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl')
    if (!gl) {
      webglDetail = 'No WebGL context could be created.'
    } else {
      const ext = (gl as WebGL2RenderingContext).getExtension?.('WEBGL_debug_renderer_info')
      const renderer = ext ? (gl as WebGL2RenderingContext).getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
      webglOk = true
      webglDetail = `Renderer: ${renderer}`
    }
  } catch (err) {
    webglDetail = String(err)
  }
  results.push({
    id: 'webgl',
    label: 'WebGL rendering context',
    status: webglOk ? 'pass' : 'fail',
    detail: webglOk ? 'WebGL is available and a context was created.' : 'WebGL is unavailable — 3D and AR cannot render.',
    technical: webglDetail,
  })

  results.push({
    id: 'webxr-api',
    label: 'WebXR Device API present',
    status: device.webxr ? 'pass' : device.isIOS ? 'unsupported' : 'fail',
    detail: device.webxr
      ? 'navigator.xr exists.'
      : device.isIOS
        ? 'Safari/iOS browsers do not implement navigator.xr — Quick Look is the AR path.'
        : 'navigator.xr is missing. Try Chrome/Edge on Android.',
    technical: `typeof navigator.xr = ${typeof navigator.xr}`,
  })

  results.push({
    id: 'immersive-ar',
    label: 'immersive-ar session support',
    status: device.immersiveAR ? 'pass' : device.webxr ? 'fail' : 'unsupported',
    detail: device.immersiveAR
      ? 'navigator.xr.isSessionSupported("immersive-ar") === true.'
      : 'This browser/device reports no immersive-ar support (missing ARCore / AR services or unsupported browser).',
    technical: `isSessionSupported('immersive-ar') = ${device.immersiveAR}`,
  })

  results.push({
    id: 'hit-test',
    label: 'Hit-test (surface detection)',
    status: 'unverified',
    detail: 'Hit-testing can only be confirmed by starting a real AR session — use “Start AR” and watch for the placement ring.',
    technical: 'requestHitTestSource() is requested as a required feature of the session.',
  })

  // Real GLB load test
  try {
    const { loadModelFromUrl } = await import('./modelLoader')
    const { asset } = await loadModelFromUrl('/models/Flamingo.glb')
    results.push({
      id: 'glb-load',
      label: 'GLB download + parse',
      status: asset.meshCount > 0 ? 'pass' : 'fail',
      detail: `Parsed ${asset.meshCount} mesh(es), ${asset.triangleCount} triangles from a test GLB.`,
      technical: `naturalSize = ${asset.naturalSize.map((v) => v.toFixed(3)).join(' × ')}`,
    })
  } catch (err) {
    results.push({
      id: 'glb-load',
      label: 'GLB download + parse',
      status: 'fail',
      detail: 'A test GLB could not be loaded.',
      technical: String(err),
    })
  }

  // Real render test
  try {
    const THREE = await import('three')
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 8
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true })
    const scene = new THREE.Scene()
    scene.background = new THREE.Color(0x000000)
    const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 10)
    cam.position.z = 2
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(3, 3, 3), new THREE.MeshBasicMaterial({ color: 0xffffff })))
    renderer.render(scene, cam)
    const gl = renderer.getContext()
    const pixels = new Uint8Array(4)
    gl.readPixels(4, 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    const bright = pixels[0] + pixels[1] + pixels[2]
    renderer.dispose()
    results.push({
      id: 'render',
      label: 'Offscreen 3D render + pixel readback',
      status: bright > 10 ? 'pass' : 'fail',
      detail: bright > 10 ? 'A test scene rendered and produced pixels.' : 'Rendering produced an empty frame.',
      technical: `pixel = rgba(${pixels.join(', ')})`,
    })
  } catch (err) {
    results.push({ id: 'render', label: 'Offscreen 3D render + pixel readback', status: 'fail', detail: 'Rendering test crashed.', technical: String(err) })
  }

  results.push({
    id: 'placement',
    label: 'AR placement + session lifecycle',
    status: 'unverified',
    detail: 'Requires a physical AR device. Start AR, place a model, then exit and confirm you return to the 3D viewer.',
    technical: 'Covered by the manual device checklist in README.md.',
  })

  const hasPublicUrl = isPublicUrl(activeModel?.asset.url)
  results.push({
    id: 'scene-viewer',
    label: 'Google Scene Viewer fallback',
    status: device.isAndroid ? (hasPublicUrl ? 'pass' : 'unverified') : 'unsupported',
    detail: device.isAndroid
      ? hasPublicUrl
        ? 'An Android device with a publicly reachable GLB is available for the Scene Viewer intent.'
        : 'Android detected, but the active model has no public HTTPS URL — Scene Viewer needs a hosted GLB (samples have one).'
      : 'Only used on Android devices without WebXR AR.',
    technical: `model url = ${activeModel?.asset.url ?? 'none'}`,
  })

  results.push({
    id: 'quick-look',
    label: 'Apple AR Quick Look fallback',
    status: device.isIOS ? (activeModel?.asset.usdzUrl ? 'pass' : 'unverified') : 'unsupported',
    detail: device.isIOS
      ? activeModel?.asset.usdzUrl
        ? 'iOS detected with a USDZ file available for Quick Look.'
        : 'iOS detected but no USDZ file for this model. Attach a .usdz alongside the GLB (the Astronaut sample ships one).'
      : 'Only used on iOS devices (Safari / Chrome / Edge via Quick Look).',
    technical: `usdz = ${activeModel?.asset.usdzUrl ?? 'none'}`,
  })

  return results
}
