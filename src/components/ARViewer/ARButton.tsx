import { useEffect, useState } from 'react'
import { Glasses, Smartphone, Sparkles } from 'lucide-react'
import { useARSession } from '../../hooks/useARSession'
import { useARStore } from '../../store/arStore'
import { useModelStore } from '../../store/modelStore'
import { getDeviceInfo } from '../../services/arService'
import type { DeviceInfo } from '../../utils/device'
import { Spinner } from '../ui'

export function ARButton({ variant = 'default' }: { variant?: 'default' | 'compact' | 'full' }) {
  const [device, setDevice] = useState<DeviceInfo | null>(null)
  const hasModel = useModelStore((s) => s.models.length > 0)
  const phase = useARStore((s) => s.phase)
  const { requestAR } = useARSession()

  useEffect(() => {
    let alive = true
    getDeviceInfo().then((info) => alive && setDevice(info))
    return () => {
      alive = false
    }
  }, [])

  const busy = phase === 'checking' || phase === 'requesting'
  const label = device?.nativeAR
    ? 'WebXR · hit-test ready'
    : device?.isAndroid
      ? 'Scene Viewer fallback'
      : device?.isIOS
        ? 'Quick Look fallback'
        : device
          ? 'AR not available here'
          : 'Checking device…'

  if (variant === 'compact') {
    return (
      <button
        type="button"
        onClick={requestAR}
        disabled={!hasModel || busy}
        className="btn-ar w-full !gap-1.5 !rounded-xl !px-2 !py-2.5 !text-[11px] whitespace-nowrap"
        title={hasModel ? `${label} — start augmented reality` : 'Upload a model first'}
      >
        {busy ? <Spinner size={13} /> : <Glasses size={14} />}
        <span className="font-bold tracking-tight">VIEW IN AR</span>
      </button>
    )
  }

  return (
    <div className={variant === 'full' ? 'w-full' : 'flex flex-col items-end gap-1'}>
      <button
        type="button"
        onClick={requestAR}
        disabled={!hasModel || busy}
        className={`btn-ar ${variant === 'full' ? 'w-full !py-3.5 !text-sm' : '!px-3.5 !py-2.5 !text-[12px] sm:!text-[13px]'}`}
        title={hasModel ? 'Start augmented reality' : 'Upload a model first'}
      >
        {busy ? <Spinner size={15} /> : <Glasses size={16} />}
        <span className="font-semibold tracking-tight">
          VIEW IN YOUR SPACE <span className="opacity-70">—</span> AR
        </span>
        <Sparkles size={13} className="opacity-80" />
      </button>
      <span className={`flex items-center gap-1 text-[10px] font-medium ${device?.nativeAR ? 'text-mint/90' : 'text-slate-400'} ${variant === 'full' ? 'mt-1.5' : ''}`}>
        <Smartphone size={9} /> {label}
      </span>
    </div>
  )
}
