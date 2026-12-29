import { useEffect, useState } from 'react'
import { CheckCircle2, Smartphone, TriangleAlert, XCircle } from 'lucide-react'
import { useUIStore } from '../../store/uiStore'
import { useModelStore } from '../../store/modelStore'
import { evaluateARSupport, type ARSupportReport } from '../../services/arService'
import { Modal, Badge, Spinner } from '../ui'

export function CompatibilityModal() {
  const open = useUIStore((s) => s.compatibilityOpen)
  const set = useUIStore((s) => s.set)
  const activeId = useModelStore((s) => s.activeId)
  const active = useModelStore((s) => s.models.find((m) => m.id === activeId))
  const [report, setReport] = useState<ARSupportReport | null>(null)

  useEffect(() => {
    if (!open) return
    let alive = true
    setReport(null)
    evaluateARSupport(active).then((r) => alive && setReport(r))
    return () => {
      alive = false
    }
  }, [open, active?.id])

  const rows = report
    ? [
        { label: 'Device', value: report.device.isAndroid ? 'Android' : report.device.isIOS ? 'iOS' : 'Desktop / other', ok: true },
        { label: 'Browser', value: `${report.device.browser} ${report.device.browserVersion}`, ok: true },
        { label: 'Secure context (HTTPS)', value: report.device.secureContext ? 'yes' : 'no', ok: report.device.secureContext },
        { label: 'WebGL', value: report.device.webgl2 ? 'WebGL 2' : report.device.webgl ? 'WebGL 1' : 'unavailable', ok: report.device.webgl },
        { label: 'navigator.xr', value: report.device.webxr ? 'present' : 'missing', ok: report.device.webxr },
        { label: 'immersive-ar', value: report.device.immersiveAR ? 'supported' : 'not supported', ok: report.device.immersiveAR },
        { label: 'Scene Viewer fallback', value: report.canUseSceneViewer ? 'available' : report.device.isAndroid ? 'needs public GLB URL' : 'n/a', ok: report.canUseSceneViewer },
        { label: 'Quick Look fallback', value: report.canUseQuickLook ? 'available' : report.device.isIOS ? 'needs USDZ' : 'n/a', ok: report.canUseQuickLook },
      ]
    : []

  return (
    <Modal open={open} onClose={() => set({ compatibilityOpen: false })} title="AR compatibility" subtitle="Detected with feature detection, not user-agent guessing" size="md">
      {!report ? (
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Spinner size={14} /> Probing device capabilities…
        </div>
      ) : (
        <div className="space-y-3">
          <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3">
            <div className="mb-2 flex items-center gap-2">
              <Smartphone size={14} className="text-accent" />
              <p className="text-xs font-semibold text-white">
                Recommended path:{' '}
                <span className="text-mint">
                  {report.mode === 'webxr' ? 'WebXR immersive AR' : report.mode === 'scene-viewer' ? 'Google Scene Viewer' : report.mode === 'quick-look' ? 'Apple Quick Look' : '3D viewer only'}
                </span>
              </p>
            </div>
            <p className="text-[11px] leading-relaxed text-slate-400">{report.reason}</p>
          </div>

          <div className="divide-y divide-white/[0.05] overflow-hidden rounded-xl border border-white/[0.07]">
            {rows.map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px]">
                <span className="text-slate-400">{row.label}</span>
                <span className="flex items-center gap-1.5 font-mono text-slate-200">
                  {row.ok ? <CheckCircle2 size={12} className="text-mint" /> : <XCircle size={12} className="text-amber-400" />}
                  {row.value}
                </span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-1.5">
            <Badge tone={report.device.nativeAR ? 'good' : 'warn'}>{report.device.nativeAR ? 'Native WebXR AR' : 'No native WebXR AR'}</Badge>
            {report.device.isAndroid && <Badge tone={report.canUseSceneViewer ? 'good' : 'neutral'}>Scene Viewer</Badge>}
            {report.device.isIOS && <Badge tone={report.canUseQuickLook ? 'good' : 'neutral'}>Quick Look</Badge>}
            {!report.device.secureContext && <Badge tone="bad">HTTPS required</Badge>}
          </div>

          <div className="rounded-xl border border-amber-400/25 bg-amber-400/[0.07] p-3">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300">
              <TriangleAlert size={12} /> Honest limits
            </p>
            <ul className="mt-1 space-y-1 text-[11px] leading-relaxed text-slate-400">
              <li>• iOS browsers never expose immersive WebXR AR — Quick Look is the supported path and requires USDZ.</li>
              <li>• Android devices without ARCore (or with outdated Google Play Services for AR) cannot run WebXR AR.</li>
              <li>• Scene Viewer/Quick Look need a publicly hosted model URL; in-browser uploads are blob URLs.</li>
              <li>• AR requires HTTPS on real devices.</li>
            </ul>
          </div>
        </div>
      )}
    </Modal>
  )
}
