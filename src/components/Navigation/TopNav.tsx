import { useEffect, useState } from 'react'
import { Activity, Box, CircleHelp, Layers, Settings2, Terminal } from 'lucide-react'
import { useUIStore } from '../../store/uiStore'
import { StorageBadge } from '../StoragePanel/StoragePanel'
import { getDeviceInfo } from '../../services/arService'
import type { DeviceInfo } from '../../utils/device'
import { Badge, cx } from '../ui'

export function TopNav() {
  const set = useUIStore((s) => s.set)
  const panel = useUIStore((s) => s.panel)
  const [device, setDevice] = useState<DeviceInfo | null>(null)

  useEffect(() => {
    let alive = true
    getDeviceInfo().then((info) => alive && setDevice(info))
    return () => {
      alive = false
    }
  }, [])

  return (
    <header className="z-30 flex h-14 shrink-0 items-center gap-3 border-b border-white/[0.07] bg-ink-900/90 px-3 backdrop-blur-xl sm:px-4">
      <div className="flex items-center gap-2.5">
        <span className="grid h-8 w-8 place-items-center rounded-xl bg-gradient-to-br from-accent to-mint text-ink-950 shadow-glow">
          <Box size={17} strokeWidth={2.4} />
        </span>
        <div className="leading-none">
          <h1 className="text-[13px] font-bold tracking-tight text-white">
            AR Studio
            <span className="ml-1.5 rounded bg-white/10 px-1 py-0.5 align-middle text-[9px] font-semibold uppercase tracking-wider text-slate-400">beta</span>
          </h1>
          <p className="mt-0.5 hidden text-[10px] text-slate-500 sm:block">WebAR / WebXR model placement</p>
        </div>
      </div>

      <nav className="ml-2 hidden items-center gap-0.5 md:flex">
        {[
          { id: 'home', label: 'Home' },
          { id: 'models', label: 'My Models' },
          { id: 'help', label: 'Help' },
          { id: 'settings', label: 'Settings' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              if (item.id === 'help') set({ helpOpen: true })
              else if (item.id === 'models') set({ mobileSheet: 'library' })
              else if (item.id === 'settings') set({ panel: 'scene' })
              else set({ tutorialOpen: true })
            }}
            className={cx(
              'rounded-lg px-2.5 py-1.5 text-[12px] font-medium transition',
              item.id === 'settings' && panel === 'scene'
                ? 'bg-white/[0.07] text-white'
                : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-100',
            )}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <div className="ml-auto flex items-center gap-1.5">
        <StorageBadge />
        <button type="button" onClick={() => set({ compatibilityOpen: true })} className="hidden sm:block" title="Device compatibility">
          <Badge tone={device?.nativeAR ? 'good' : device?.isAndroid || device?.isIOS ? 'warn' : 'neutral'}>
            <Activity size={9} />
            {device ? (device.nativeAR ? 'WebXR AR ready' : device.isAndroid ? 'Scene Viewer' : device.isIOS ? 'Quick Look' : 'No AR') : 'detecting…'}
          </Badge>
        </button>
        <button type="button" onClick={() => set({ mobileSheet: 'library' })} title="Model library" className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 hover:text-white lg:hidden">
          <Layers size={15} />
        </button>
        <button type="button" onClick={() => set({ diagnosticsOpen: true })} title="AR diagnostics" className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 hover:text-white">
          <Terminal size={15} />
        </button>
        <button type="button" onClick={() => set({ helpOpen: true })} title="Help" className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 hover:text-white">
          <CircleHelp size={15} />
        </button>
        <button type="button" onClick={() => set({ panel: 'scene' })} title="Settings" className="hidden h-9 w-9 place-items-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 hover:text-white xl:grid">
          <Settings2 size={15} />
        </button>
      </div>
    </header>
  )
}
