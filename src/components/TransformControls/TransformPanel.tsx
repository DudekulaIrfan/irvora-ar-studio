import { Copy, Lock, Move3d, Redo2, Rotate3d, RotateCcw, Scaling, Trash2, Undo2, Unlock } from 'lucide-react'
import { useModelStore } from '../../store/modelStore'
import { useViewerStore } from '../../store/viewerStore'
import { useUIStore } from '../../store/uiStore'
import { RAD } from '../../utils/format'
import { effectiveSize } from '../../utils/units'
import { IconButton, NumberField, SectionTitle, Segmented, SliderRow } from '../ui'

export function TransformPanel() {
  const activeId = useModelStore((s) => s.activeId)
  const model = useModelStore((s) => s.models.find((m) => m.id === s.activeId))
  const updateModel = useModelStore((s) => s.updateModel)
  const resetTransform = useModelStore((s) => s.resetTransform)
  const duplicateModel = useModelStore((s) => s.duplicateModel)
  const removeModel = useModelStore((s) => s.removeModel)
  const undo = useModelStore((s) => s.undo)
  const redo = useModelStore((s) => s.redo)
  const canUndo = useModelStore((s) => s.past.length > 0)
  const canRedo = useModelStore((s) => s.future.length > 0)

  const transformMode = useViewerStore((s) => s.transformMode)
  const gizmo = useViewerStore((s) => s.gizmo)
  const toast = useUIStore((s) => s.toast)

  if (!model) {
    return (
      <div className="rounded-xl border border-dashed border-white/10 p-4 text-center">
        <Move3d size={18} className="mx-auto mb-2 text-slate-600" />
        <p className="text-xs font-medium text-slate-400">No model selected</p>
        <p className="mt-1 text-[11px] text-slate-600">Upload or pick a model to edit its transform.</p>
      </div>
    )
  }

  const disabled = model.locked
  const size = effectiveSize(model)
  const setPos = (axis: number, value: number) => {
    const next = [...model.position] as [number, number, number]
    next[axis] = value
    updateModel(model.id, { position: next })
  }
  const setRot = (axis: number, degrees: number) => {
    const next = [...model.rotation] as [number, number, number]
    next[axis] = degrees * RAD
    updateModel(model.id, { rotation: next })
  }
  const setScale = (axis: number, value: number) => {
    const next = [...model.scale] as [number, number, number]
    next[axis] = Math.max(0.001, value)
    updateModel(model.id, { scale: next })
  }
  const setUniform = (value: number) => updateModel(model.id, { scale: [value, value, value] })

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <SectionTitle
          right={
            <div className="flex items-center gap-1">
              <IconButton label="Undo" onClick={undo} disabled={!canUndo}>
                <Undo2 size={14} />
              </IconButton>
              <IconButton label="Redo" onClick={redo} disabled={!canRedo}>
                <Redo2 size={14} />
              </IconButton>
            </div>
          }
        >
          Transform
        </SectionTitle>
        <Segmented
          value={transformMode}
          onChange={(value) => useViewerStore.getState().set('transformMode', value)}
          options={[
            { value: 'translate', label: <><Move3d size={13} /> Move</> },
            { value: 'rotate', label: <><Rotate3d size={13} /> Rotate</> },
            { value: 'scale', label: <><Scaling size={13} /> Scale</> },
          ]}
          size="sm"
        />
        <div className="flex items-center justify-between rounded-lg bg-white/[0.03] px-2 py-1.5">
          <span className="text-[11px] text-slate-400">3D gizmo</span>
          <button
            type="button"
            onClick={() => useViewerStore.getState().toggle('gizmo')}
            className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
              gizmo ? 'bg-accent/20 text-accent-soft' : 'bg-white/5 text-slate-500'
            }`}
          >
            {gizmo ? 'ON' : 'OFF'}
          </button>
        </div>
      </div>

      {/* MOVE */}
      <div className="space-y-2">
        <SectionTitle
          right={
            <button
              type="button"
              className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 hover:text-accent"
              onClick={() => updateModel(model.id, { position: [model.position[0], 0, model.position[2]] })}
            >
              Level Y
            </button>
          }
        >
          Move (metres)
        </SectionTitle>
        <SliderRow label="X" value={model.position[0]} min={-12} max={12} step={0.01} suffix=" m" onChange={(v) => setPos(0, v)} disabled={disabled} />
        <SliderRow label="Y (up)" value={model.position[1]} min={-1} max={6} step={0.01} suffix=" m" onChange={(v) => setPos(1, v)} />
        <SliderRow label="Z" value={model.position[2]} min={-12} max={12} step={0.01} suffix=" m" onChange={(v) => setPos(2, v)} />
        <div className="grid grid-cols-3 gap-1.5">
          <NumberField label="X" value={model.position[0]} onChange={(v) => setPos(0, v)} suffix="m" disabled={disabled} />
          <NumberField label="Y" value={model.position[1]} onChange={(v) => setPos(1, v)} suffix="m" disabled={disabled} />
          <NumberField label="Z" value={model.position[2]} onChange={(v) => setPos(2, v)} suffix="m" disabled={disabled} />
        </div>
      </div>

      {/* ROTATE */}
      <div className="space-y-2">
        <SectionTitle
          right={
            <button
              type="button"
              className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 hover:text-accent"
              onClick={() => updateModel(model.id, { rotation: [0, 0, 0] })}
            >
              Reset
            </button>
          }
        >
          Rotate (degrees)
        </SectionTitle>
        <SliderRow label="X" value={model.rotation[0] / RAD} min={-180} max={180} step={1} suffix="°" onChange={(v) => setRot(0, v)} />
        <SliderRow label="Y" value={model.rotation[1] / RAD} min={-180} max={180} step={1} suffix="°" onChange={(v) => setRot(1, v)} />
        <SliderRow label="Z" value={model.rotation[2] / RAD} min={-180} max={180} step={1} suffix="°" onChange={(v) => setRot(2, v)} />
        <div className="grid grid-cols-4 gap-1.5">
          {[
            { label: '−90°', delta: -90 },
            { label: '+90°', delta: 90 },
            { label: '180°', delta: 180 },
          ].map((action) => (
            <button
              key={action.label}
              type="button"
              className="btn-ghost !px-1 !py-1 !text-[11px]"
              onClick={() => setRot(1, (model.rotation[1] / RAD + action.delta) % 360)}
            >
              {action.label}
            </button>
          ))}
          <button type="button" className="btn-ghost !px-1 !py-1 !text-[11px]" onClick={() => resetTransform(model.id)} title="Reset all transforms">
            <RotateCcw size={12} />
          </button>
        </div>
      </div>

      {/* SCALE */}
      <div className="space-y-2">
        <SectionTitle right={<span className="font-mono text-[10px] text-slate-500">1 : 1 real size = {model.realScale.toFixed(2)}×</span>}>
          Scale
        </SectionTitle>
        <SliderRow label="Uniform" value={model.scale[0]} min={0.05} max={6} step={0.01} suffix="×" onChange={setUniform} />
        <div className="grid grid-cols-3 gap-1.5">
          <NumberField label="X" value={model.scale[0]} step={0.05} min={0.001} onChange={(v) => setScale(0, v)} />
          <NumberField label="Y" value={model.scale[1]} step={0.05} min={0.001} onChange={(v) => setScale(1, v)} />
          <NumberField label="Z" value={model.scale[2]} step={0.05} min={0.001} onChange={(v) => setScale(2, v)} />
        </div>
        <div className="flex items-center justify-between rounded-lg bg-white/[0.03] px-2 py-1.5 text-[11px] text-slate-400">
          <span>Real-world size</span>
          <span className="font-mono text-slate-200">
            {size[0].toFixed(2)} × {size[1].toFixed(2)} × {size[2].toFixed(2)} m
          </span>
        </div>
      </div>

      {/* ACTIONS */}
      <div className="space-y-2 border-t border-white/[0.07] pt-3">
        <SectionTitle>Model</SectionTitle>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            className="btn-ghost !text-[11px]"
            onClick={() => {
              const clone = duplicateModel(model.id)
              if (clone) toast({ kind: 'success', title: 'Duplicated', description: clone.name })
            }}
          >
            <Copy size={13} /> Duplicate
          </button>
          <button
            type="button"
            className="btn-ghost !text-[11px]"
            onClick={() => updateModel(model.id, { locked: !model.locked })}
          >
            {model.locked ? <Unlock size={13} /> : <Lock size={13} />}
            {model.locked ? 'Unlock' : 'Lock'}
          </button>
          <button type="button" className="btn-ghost !text-[11px]" onClick={() => resetTransform(model.id)}>
            <RotateCcw size={13} /> Reset all
          </button>
          <button
            type="button"
            className="btn-ghost !text-[11px] !border-red-500/30 !text-red-300 hover:!bg-red-500/15"
            onClick={() => {
              removeModel(model.id)
              toast({ kind: 'info', title: 'Model removed', description: model.name })
            }}
          >
            <Trash2 size={13} /> Delete
          </button>
        </div>
        <p className="text-[10px] leading-relaxed text-slate-600">
          Tip: select a model inside the viewport and drag the coloured gizmo handles. Changes stay in sync between the 3D viewer and AR.
        </p>
        <input type="hidden" value={activeId ?? ''} readOnly />
      </div>
    </div>
  )
}
