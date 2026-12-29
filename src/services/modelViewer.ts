/**
 * Lazily loads Google's <model-viewer> web component. It is only needed for the
 * fallback AR paths (Scene Viewer on Android, Quick Look on iOS), so we keep it
 * out of the initial bundle.
 */
let loader: Promise<void> | null = null

export function ensureModelViewer(): Promise<void> {
  if (!loader) {
    loader = import('@google/model-viewer')
      .then(() => undefined)
      .catch((err) => {
        console.warn('[AR Studio] model-viewer failed to load:', err)
        loader = null
      })
  }
  return loader
}

export interface FallbackElement {
  element: HTMLElement
  activateAR: () => Promise<void> | void
  dispose: () => void
}

/**
 * Creates a hidden <model-viewer> configured for the given AR mode and returns an
 * `activateAR()` trigger that must be called from a real user gesture
 * (browsers require that for Scene Viewer / Quick Look handoff).
 */
export function createFallbackModelViewer(opts: { src: string; iosSrc?: string; alt?: string }): FallbackElement {
  const el = document.createElement('model-viewer')
  el.setAttribute('src', opts.src)
  if (opts.iosSrc) el.setAttribute('ios-src', opts.iosSrc)
  el.setAttribute('ar', '')
  el.setAttribute('ar-modes', 'webxr scene-viewer quick-look')
  el.setAttribute('ar-placement', 'floor')
  el.setAttribute('ar-scale', 'auto')
  el.setAttribute('camera-controls', '')
  el.setAttribute('alt', opts.alt ?? 'AR model')
  el.style.position = 'fixed'
  el.style.left = '-9999px'
  el.style.top = '0'
  el.style.width = '1px'
  el.style.height = '1px'
  el.style.opacity = '0'
  el.style.pointerEvents = 'none'
  document.body.appendChild(el)

  return {
    element: el,
    activateAR: async () => {
      const anyEl = el as unknown as { activateAR?: () => Promise<void> }
      if (typeof anyEl.activateAR === 'function') return anyEl.activateAR()
      throw new Error('model-viewer AR mode is unavailable.')
    },
    dispose: () => el.remove(),
  }
}

/** Last-resort iOS path: a hidden `rel="ar"` anchor (Safari Quick Look). */
export function launchQuickLookAnchor(usdzUrl: string): boolean {
  try {
    const anchor = document.createElement('a')
    anchor.rel = 'ar'
    anchor.href = usdzUrl
    const img = document.createElement('img')
    img.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
    anchor.appendChild(img)
    anchor.style.position = 'fixed'
    anchor.style.left = '-9999px'
    document.body.appendChild(anchor)
    anchor.click()
    setTimeout(() => anchor.remove(), 1000)
    return true
  } catch (err) {
    console.warn('[AR Studio] Quick Look anchor launch failed:', err)
    return false
  }
}
