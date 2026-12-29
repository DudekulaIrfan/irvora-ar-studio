import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(' ')
}

export function IconButton({
  label,
  onClick,
  active,
  disabled,
  children,
  className,
}: {
  label: string
  onClick?: () => void
  active?: boolean
  disabled?: boolean
  children: ReactNode
  className?: string
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={cx(
        'grid h-9 w-9 place-items-center rounded-lg border transition active:scale-95 disabled:opacity-35',
        active
          ? 'border-accent/60 bg-accent/15 text-accent-soft'
          : 'border-white/10 bg-white/[0.04] text-slate-300 hover:border-white/20 hover:bg-white/[0.08] hover:text-white',
        className,
      )}
    >
      {children}
    </button>
  )
}

export function SectionTitle({ children, right }: { children: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex items-center justify-between">
      <h3 className="label">{children}</h3>
      {right}
    </div>
  )
}

export function ToggleRow({
  label,
  description,
  checked,
  onChange,
}: {
  label: string
  description?: string
  checked: boolean
  onChange: (value: boolean) => void
}) {
  const id = useId()
  return (
    <label htmlFor={id} className="flex cursor-pointer items-center justify-between gap-3 rounded-lg px-1 py-1.5 hover:bg-white/[0.03]">
      <span className="min-w-0">
        <span className="block text-xs font-medium text-slate-200">{label}</span>
        {description && <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">{description}</span>}
      </span>
      <span className="relative shrink-0">
        <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
        <span className="block h-5 w-9 rounded-full bg-ink-500 transition peer-checked:bg-accent" />
        <span className="pointer-events-none absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition peer-checked:translate-x-4" />
      </span>
    </label>
  )
}

export function SliderRow({
  label,
  value,
  min,
  max,
  step = 0.01,
  suffix,
  onChange,
  onCommit,
  disabled,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  suffix?: string
  onChange: (value: number) => void
  onCommit?: () => void
  disabled?: boolean
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between">
        <span className="text-[11px] font-medium text-slate-400">{label}</span>
        <span className="font-mono text-[11px] text-slate-300">
          {Number.isFinite(value) ? value.toFixed(step < 0.01 ? 3 : 2) : '—'}
          {suffix}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(value) ? value : 0}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerUp={onCommit}
        onKeyUp={onCommit}
      />
    </div>
  )
}

export function NumberField({
  label,
  value,
  step = 0.01,
  min,
  max,
  suffix,
  onChange,
  disabled,
}: {
  label: string
  value: number
  step?: number
  min?: number
  max?: number
  suffix?: string
  onChange: (value: number) => void
  disabled?: boolean
}) {
  const [draft, setDraft] = useState(String(Number(value.toFixed(4))))
  useEffect(() => setDraft(String(Number(value.toFixed(4)))), [value])
  const commit = (raw: string) => {
    const next = Number(raw)
    if (!Number.isFinite(next)) {
      setDraft(String(Number(value.toFixed(4))))
      return
    }
    const clamped = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, next))
    onChange(clamped)
    setDraft(String(Number(clamped.toFixed(4))))
  }
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</span>
      <div className="relative">
        <input
          className="field pr-7"
          type="number"
          inputMode="decimal"
          step={step}
          value={draft}
          disabled={disabled}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={(e) => commit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit((e.target as HTMLInputElement).value)
          }}
        />
        {suffix && <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-500">{suffix}</span>}
      </div>
    </label>
  )
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  size = 'md',
}: {
  options: { value: T; label: ReactNode; title?: string }[]
  value: T
  onChange: (value: T) => void
  size?: 'sm' | 'md'
}) {
  return (
    <div className="flex gap-1 rounded-xl border border-white/10 bg-ink-800/70 p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          title={option.title}
          onClick={() => onChange(option.value)}
          className={cx(
            'flex flex-1 items-center justify-center gap-1.5 rounded-lg font-medium transition',
            size === 'sm' ? 'px-2 py-1 text-[11px]' : 'px-2.5 py-1.5 text-xs',
            value === option.value ? 'bg-accent text-ink-950 shadow' : 'text-slate-400 hover:bg-white/5 hover:text-slate-200',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
  size = 'md',
}: {
  open: boolean
  onClose: () => void
  title: string
  subtitle?: string
  children: ReactNode
  footer?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null
  const widths = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' }
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-black/70 p-0 backdrop-blur-sm sm:items-center sm:p-6" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={cx('animate-slide-up flex max-h-[92vh] w-full flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-ink-850 shadow-panel sm:rounded-2xl', widths[size])}>
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.07] px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-white">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white">
            <X size={18} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="border-t border-white/[0.07] px-5 py-3">{footer}</div>}
      </div>
    </div>
  )
}

export function Sheet({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/60 backdrop-blur-sm lg:hidden" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="animate-slide-up max-h-[76vh] overflow-hidden rounded-t-3xl border-t border-white/10 bg-ink-850 pb-[var(--safe-bottom)]">
        <div className="px-4 pb-1 pt-3">
          <div className="sheet-grabber" />
          <div className="flex items-center justify-between pb-2">
            <h3 className="text-sm font-semibold text-white">{title}</h3>
            <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white">
              <X size={16} />
            </button>
          </div>
        </div>
        <div className="max-h-[64vh] overflow-y-auto px-4 pb-6">{children}</div>
      </div>
    </div>
  )
}

export function Badge({ tone = 'neutral', children }: { tone?: 'neutral' | 'good' | 'warn' | 'bad' | 'accent'; children: ReactNode }) {
  const tones = {
    neutral: 'border-white/10 bg-white/[0.05] text-slate-300',
    good: 'border-mint/30 bg-mint/10 text-mint',
    warn: 'border-amber-400/30 bg-amber-400/10 text-amber-300',
    bad: 'border-red-400/30 bg-red-400/10 text-red-300',
    accent: 'border-accent/40 bg-accent/10 text-accent-soft',
  }
  return <span className={cx('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide', tones[tone])}>{children}</span>
}

export function Spinner({ size = 16 }: { size?: number }) {
  return (
    <span
      className="inline-block animate-spin rounded-full border-2 border-white/25 border-t-white"
      style={{ width: size, height: size }}
      role="status"
      aria-label="Loading"
    />
  )
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className="btn-ghost !px-2 !py-1 !text-[11px]"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        } catch {
          setCopied(false)
        }
      }}
    >
      {copied ? 'Copied' : label}
    </button>
  )
}

export function useAutoHide(active: boolean, delay = 4000) {
  const [visible, setVisible] = useState(active)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => {
    setVisible(active)
    if (!active) return
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setVisible(false), delay)
    return () => window.clearTimeout(timer.current)
  }, [active, delay])
  return visible
}
