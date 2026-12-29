import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { useUIStore } from '../../store/uiStore'
import { useViewerStore } from '../../store/viewerStore'
import { cx } from './index'

const ICONS = {
  info: <Info size={15} />,
  success: <CheckCircle2 size={15} />,
  error: <XCircle size={15} />,
  warn: <AlertTriangle size={15} />,
}

const TONES = {
  info: 'border-white/10 bg-ink-800/95 text-slate-200',
  success: 'border-mint/30 bg-ink-800/95 text-mint',
  error: 'border-red-400/30 bg-ink-800/95 text-red-300',
  warn: 'border-amber-400/30 bg-ink-800/95 text-amber-300',
}

export function Toasts() {
  const toasts = useUIStore((s) => s.toasts)
  const dismiss = useUIStore((s) => s.dismissToast)
  const mode = useViewerStore((s) => s.mode)
  if (!toasts.length) return null

  // In AR the bottom of the screen belongs to the move/rotate/scale panel, so
  // toasts move to the top and never swallow a tap on Exit/Delete/✓.
  return (
    <div
      className={
        mode === 'ar'
          ? 'pointer-events-none fixed inset-x-3 top-3 z-[70] flex flex-col items-center gap-2 sm:inset-x-auto sm:right-4 sm:items-end'
          : 'pointer-events-none fixed inset-x-3 bottom-3 z-[70] flex flex-col items-center gap-2 sm:inset-x-auto sm:right-4 sm:bottom-4 sm:items-end'
      }
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={cx('animate-slide-up pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-xl border px-3 py-2.5 shadow-panel backdrop-blur-xl', TONES[toast.kind])}
          role="status"
        >
          <span className="mt-0.5 shrink-0">{ICONS[toast.kind]}</span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-white">{toast.title}</p>
            {toast.description && <p className="mt-0.5 text-[11px] leading-snug text-slate-400">{toast.description}</p>}
          </div>
          <button type="button" onClick={() => dismiss(toast.id)} aria-label="Dismiss" className="shrink-0 rounded p-0.5 text-slate-500 hover:text-white">
            <X size={13} />
          </button>
        </div>
      ))}
    </div>
  )
}
