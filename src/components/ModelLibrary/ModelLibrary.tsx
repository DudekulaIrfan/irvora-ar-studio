import { Copy, Eye, EyeOff, Layers, Lock, Trash2, Unlock } from 'lucide-react'
import { useModelStore } from '../../store/modelStore'
import { useUIStore } from '../../store/uiStore'
import { formatBytes } from '../../utils/format'
import { effectiveSize } from '../../utils/units'
import { cx } from '../ui'

export function ModelLibrary({ onSelect }: { onSelect?: () => void }) {
  const models = useModelStore((s) => s.models)
  const activeId = useModelStore((s) => s.activeId)
  const setActive = useModelStore((s) => s.setActive)
  const removeModel = useModelStore((s) => s.removeModel)
  const duplicateModel = useModelStore((s) => s.duplicateModel)
  const updateModel = useModelStore((s) => s.updateModel)
  const toast = useUIStore((s) => s.toast)

  if (!models.length) {
    return (
      <div className="rounded-xl border border-dashed border-white/10 px-3 py-6 text-center">
        <Layers size={18} className="mx-auto mb-2 text-slate-600" />
        <p className="text-xs font-medium text-slate-400">Your library is empty</p>
        <p className="mt-1 text-[11px] text-slate-600">Upload a model or try a sample to get started.</p>
      </div>
    )
  }

  return (
    <ul className="space-y-1.5">
      {models.map((model) => {
        const active = model.id === activeId
        const size = effectiveSize(model)
        return (
          <li key={model.id}>
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                setActive(model.id)
                onSelect?.()
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') setActive(model.id)
              }}
              className={cx(
                'group flex cursor-pointer items-center gap-2.5 rounded-xl border p-2 transition',
                active ? 'border-accent/60 bg-accent/10' : 'border-white/[0.06] bg-white/[0.02] hover:border-white/15 hover:bg-white/[0.05]',
              )}
            >
              <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-ink-800 ring-1 ring-white/10">
                {model.thumbnail ? (
                  <img src={model.thumbnail} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="grid h-full w-full place-items-center text-slate-600">
                    <Layers size={14} />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className={cx('truncate text-xs font-semibold', active ? 'text-white' : 'text-slate-200')}>{model.name}</p>
                <p className="mt-0.5 truncate font-mono text-[10px] text-slate-500">
                  {model.format} · {formatBytes(model.fileSize)} · {size[0].toFixed(2)}×{size[1].toFixed(2)}×{size[2].toFixed(2)} m
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-0.5 opacity-60 transition group-hover:opacity-100">
                <button
                  type="button"
                  title={model.visible ? 'Hide model' : 'Show model'}
                  aria-label={model.visible ? 'Hide model' : 'Show model'}
                  onClick={(e) => {
                    e.stopPropagation()
                    updateModel(model.id, { visible: !model.visible })
                  }}
                  className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  {model.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                </button>
                <button
                  type="button"
                  title={model.locked ? 'Unlock' : 'Lock transform'}
                  aria-label={model.locked ? 'Unlock model' : 'Lock model'}
                  onClick={(e) => {
                    e.stopPropagation()
                    updateModel(model.id, { locked: !model.locked })
                  }}
                  className={cx('rounded p-1 hover:bg-white/10 hover:text-white', model.locked ? 'text-amber-300' : 'text-slate-400')}
                >
                  {model.locked ? <Lock size={13} /> : <Unlock size={13} />}
                </button>
                <button
                  type="button"
                  title="Duplicate"
                  aria-label="Duplicate model"
                  onClick={(e) => {
                    e.stopPropagation()
                    duplicateModel(model.id)
                  }}
                  className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <Copy size={13} />
                </button>
                <button
                  type="button"
                  title="Delete"
                  aria-label="Delete model"
                  onClick={(e) => {
                    e.stopPropagation()
                    removeModel(model.id)
                    toast({ kind: 'info', title: 'Model removed', description: model.name })
                  }}
                  className="rounded p-1 text-slate-400 hover:bg-red-500/20 hover:text-red-300"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}
