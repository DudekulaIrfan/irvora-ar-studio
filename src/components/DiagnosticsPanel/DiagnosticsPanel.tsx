import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, CircleDashed, Copy, MinusCircle, PlayCircle, RefreshCw, XCircle } from 'lucide-react'
import { useUIStore } from '../../store/uiStore'
import { useModelStore } from '../../store/modelStore'
import { runDiagnostics, type DiagnosticResult, type DiagnosticStatus } from '../../services/arService'
import { Modal, Spinner, cx } from '../ui'

const STATUS_META: Record<DiagnosticStatus, { label: string; tone: string; icon: React.ReactNode }> = {
  pass: { label: 'PASS', tone: 'text-mint border-mint/30 bg-mint/10', icon: <CheckCircle2 size={13} /> },
  fail: { label: 'FAIL', tone: 'text-red-300 border-red-400/30 bg-red-400/10', icon: <XCircle size={13} /> },
  unsupported: { label: 'NOT SUPPORTED', tone: 'text-slate-400 border-white/10 bg-white/[0.04]', icon: <MinusCircle size={13} /> },
  unverified: { label: 'NOT TESTED', tone: 'text-amber-300 border-amber-400/30 bg-amber-400/10', icon: <CircleDashed size={13} /> },
}

export function DiagnosticsPanel() {
  const open = useUIStore((s) => s.diagnosticsOpen)
  const set = useUIStore((s) => s.set)
  const toast = useUIStore((s) => s.toast)
  const [results, setResults] = useState<DiagnosticResult[]>([])
  const [running, setRunning] = useState(false)

  const run = useCallback(async () => {
    setRunning(true)
    try {
      const active = useModelStore.getState().models.find((m) => m.id === useModelStore.getState().activeId) ?? null
      const next = await runDiagnostics(active)
      setResults(next)
      const failed = next.filter((r) => r.status === 'fail').length
      toast({
        kind: failed ? 'warn' : 'success',
        title: failed ? `${failed} check(s) failed` : 'Diagnostics complete',
        description: failed ? 'See the report below for details.' : 'All executable checks passed.',
      })
    } catch (err) {
      toast({ kind: 'error', title: 'Diagnostics crashed', description: String(err) })
    } finally {
      setRunning(false)
    }
  }, [toast])

  useEffect(() => {
    if (open && !results.length && !running) void run()
  }, [open, results.length, running, run])

  const report = results.map((r) => `[${r.status.toUpperCase()}] ${r.label} — ${r.detail}${r.technical ? ` (${r.technical})` : ''}`).join('\n')

  return (
    <Modal
      open={open}
      onClose={() => set({ diagnosticsOpen: false })}
      title="AR diagnostics"
      subtitle="Each check below was executed on this device right now"
      size="lg"
      footer={
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] leading-snug text-slate-500">
            Checks that genuinely cannot run without hardware are marked NOT TESTED — never passed.
          </p>
          <div className="flex gap-1.5">
            <button
              type="button"
              className="btn-ghost !text-xs"
              onClick={async () => {
                await navigator.clipboard.writeText(report).catch(() => undefined)
                toast({ kind: 'info', title: 'Report copied' })
              }}
              disabled={!results.length}
            >
              <Copy size={12} /> Copy
            </button>
            <button type="button" className="btn-primary !text-xs" onClick={run} disabled={running}>
              {running ? <Spinner size={12} /> : <RefreshCw size={12} />} Re-run
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-1.5">
        {results.map((result) => {
          const meta = STATUS_META[result.status]
          return (
            <div key={result.id} className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-2.5">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-semibold text-slate-200">{result.label}</p>
                <span className={cx('inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide', meta.tone)}>
                  {meta.icon}
                  {meta.label}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{result.detail}</p>
              {result.technical && <p className="mt-1 break-all font-mono text-[10px] leading-relaxed text-slate-600">{result.technical}</p>}
            </div>
          )
        })}
        {running && (
          <div className="flex items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 text-[11px] text-slate-400">
            <Spinner size={13} /> Running device probes…
          </div>
        )}
        {!running && !results.length && <p className="text-[11px] text-slate-500">No results yet.</p>}
      </div>
      <div className="mt-3 rounded-xl border border-accent/20 bg-accent/[0.06] p-3">
        <p className="flex items-center gap-1.5 text-[11px] font-semibold text-accent-soft">
          <PlayCircle size={13} /> Live AR test
        </p>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
          Hit-testing, placement and session teardown can only be verified with a real AR session. Close this panel, press
          <span className="mx-1 rounded bg-white/10 px-1 font-mono text-[10px] text-slate-200">View in your space — AR</span>
          and place a model. If the ring appears and the model stays anchored while you walk, those checks pass.
        </p>
      </div>
    </Modal>
  )
}
