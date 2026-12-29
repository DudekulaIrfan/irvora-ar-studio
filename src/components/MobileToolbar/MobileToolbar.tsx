import { Layers, Settings2, SlidersHorizontal, CircleHelp } from 'lucide-react'
import { useUIStore } from '../../store/uiStore'
import { ARButton } from '../ARViewer/ARButton'
import { cx } from '../ui'

export function MobileToolbar() {
  const set = useUIStore((s) => s.set)
  const mobileSheet = useUIStore((s) => s.mobileSheet)
  const panel = useUIStore((s) => s.panel)

  const item = (id: string, label: string, icon: React.ReactNode, active: boolean, onClick: () => void) => (
    <button
      key={id}
      type="button"
      onClick={onClick}
      className={cx(
        'flex w-[54px] shrink-0 flex-col items-center gap-0.5 rounded-lg py-1.5 text-[8.5px] font-semibold uppercase tracking-tight transition',
        active ? 'text-accent' : 'text-slate-500 active:text-slate-200',
      )}
    >
      {icon}
      {label}
    </button>
  )

  return (
    <div className="z-20 shrink-0 border-t border-white/[0.07] bg-ink-900/95 pb-[var(--safe-bottom)] backdrop-blur-xl lg:hidden">
      <div className="flex items-center gap-1 px-2 py-1.5">
        {item('library', 'Models', <Layers size={17} />, mobileSheet === 'library', () =>
          set({ mobileSheet: mobileSheet === 'library' ? null : 'library' }),
        )}
        {item('tools', 'Tools', <SlidersHorizontal size={17} />, mobileSheet === 'tools' && panel === 'transform', () =>
          set({ mobileSheet: mobileSheet === 'tools' ? null : 'tools', panel: 'transform' }),
        )}

        <div className="min-w-0 max-w-[168px] flex-1 px-1">
          <ARButton variant="compact" />
        </div>

        {item('scene', 'Scene', <Settings2 size={17} />, mobileSheet === 'tools' && panel === 'scene', () =>
          set({ mobileSheet: mobileSheet === 'tools' ? null : 'tools', panel: 'scene' }),
        )}
        {item('help', 'Help', <CircleHelp size={17} />, false, () => set({ helpOpen: true }))}
      </div>
    </div>
  )
}
