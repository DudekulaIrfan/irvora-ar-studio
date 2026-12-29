export type ARMode = 'webxr' | 'scene-viewer' | 'quick-look' | 'none'

export interface DeviceInfo {
  userAgent: string
  isIOS: boolean
  isIPadOS: boolean
  isAndroid: boolean
  isMobile: boolean
  browser: string
  browserVersion: string
  secureContext: boolean
  webgl: boolean
  webgl2: boolean
  webxr: boolean
  immersiveAR: boolean
  /** True when navigator.xr exists AND immersive-ar is reported as supported. */
  nativeAR: boolean
}

const UA = typeof navigator !== 'undefined' ? navigator.userAgent : ''

export function detectBrowser(ua = UA): { browser: string; browserVersion: string; isIOS: boolean; isIPadOS: boolean; isAndroid: boolean } {
  const isIPadOS = /Macintosh/.test(ua) && typeof navigator !== 'undefined' && navigator.maxTouchPoints > 1
  const isIOS = /iPad|iPhone|iPod/.test(ua) || isIPadOS
  const isAndroid = /Android/i.test(ua)

  let browser = 'Unknown'
  let browserVersion = ''
  const matchers: [RegExp, string][] = [
    [/Edg\/([\d.]+)/, 'Edge'],
    [/OPR\/([\d.]+)/, 'Opera'],
    [/SamsungBrowser\/([\d.]+)/, 'Samsung Internet'],
    [/CriOS\/([\d.]+)/, 'Chrome (iOS)'],
    [/FxiOS\/([\d.]+)/, 'Firefox (iOS)'],
    [/Chrome\/([\d.]+)/, 'Chrome'],
    [/Firefox\/([\d.]+)/, 'Firefox'],
    [/Version\/([\d.]+).*Safari/, 'Safari'],
  ]
  for (const [re, name] of matchers) {
    const m = ua.match(re)
    if (m) {
      browser = name
      browserVersion = m[1]?.split('.').slice(0, 2).join('.') ?? ''
      break
    }
  }
  return { browser, browserVersion, isIOS, isIPadOS, isAndroid }
}

export function webglSupport(): { webgl: boolean; webgl2: boolean } {
  if (typeof document === 'undefined') return { webgl: false, webgl2: false }
  const test = (type: string) => {
    try {
      const canvas = document.createElement('canvas')
      return Boolean(canvas.getContext(type as 'webgl'))
    } catch {
      return false
    }
  }
  return { webgl: test('webgl'), webgl2: test('webgl2') }
}

export async function detectCapabilities(): Promise<DeviceInfo> {
  const base = detectBrowser()
  const { webgl, webgl2 } = webglSupport()
  const xr = typeof navigator !== 'undefined' ? navigator.xr : undefined
  let immersiveAR = false
  if (xr?.isSessionSupported) {
    try {
      immersiveAR = await xr.isSessionSupported('immersive-ar')
    } catch {
      immersiveAR = false
    }
  }
  return {
    userAgent: UA,
    ...base,
    isMobile: base.isAndroid || base.isIOS,
    secureContext: typeof window !== 'undefined' ? window.isSecureContext : false,
    webgl,
    webgl2,
    webxr: Boolean(xr),
    immersiveAR,
    nativeAR: Boolean(xr) && immersiveAR,
  }
}

/** Recommended AR engine for this device given what we can actually do. */
export function recommendedARMode(info: DeviceInfo | null): ARMode {
  if (!info) return 'none'
  if (info.nativeAR) return 'webxr'
  if (info.isAndroid) return 'scene-viewer'
  if (info.isIOS) return 'quick-look'
  return 'none'
}

export function isPublicUrl(url?: string | null): boolean {
  if (!url) return false
  return /^https?:\/\//i.test(url) && !url.startsWith('blob:') && !url.startsWith('data:')
}
