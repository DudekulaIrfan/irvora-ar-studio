import { useEffect, useState } from 'react'
import { Boxes, Camera, FileBox, Ruler, Smartphone, Download } from 'lucide-react'
import { useModelStore } from '../../store/modelStore'
import { useARStore } from '../../store/arStore'
import { useUIStore } from '../../store/uiStore'
import { formatBytes, formatCount } from '../../utils/format'
import { appliedScale, convertUnit, effectiveSize, formatLength, metersPerUnit } from '../../utils/units'
import type { Unit } from '../../types'
import { SectionTitle, Segmented } from '../ui'
import { sceneManager } from '../../three/SceneManager'

const UNITS: { value: Unit; label: string }[] = [
  { value: 'm', label: 'm' },
  { value: 'cm', label: 'cm' },
  { value: 'mm', label: 'mm' },
  { value: 'ft', label: 'ft' },
  { value: 'in', label: 'in' },
]

export function ModelProperties() {
  const model = useModelStore((s) => s.models.find((m) => m.id === s.activeId))
  const updateModel = useModelStore((s) => s.updateModel)
  const device = useARStore((s) => s.device)
  const toast = useUIStore((s) => s.toast)
  const [height, setHeight] = useState('')

  useEffect(() => {
    if (model) setHeight((model.naturalSize[1] * metersPerUnit(model.unit)).toFixed(3))
  }, [model?.id, model?.unit, model?.naturalSize[1]])

  if (!model) {
    return (
      <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-[11px] text-slate-500">
        Model properties will appear here once a model is loaded.
      </div>
    )
  }

  const size = effectiveSize(model)
  const natural = model.naturalSize
  const k = appliedScale(model)

  const applyCalibration = () => {
    const target = Number(height)
    if (!Number.isFinite(target) || target <= 0) {
      toast({ kind: 'error', title: 'Enter a valid real-world height', description: 'For example 3 for a 3 metre tall building.' })
      return
    }
    const unitMeters = metersPerUnit(model.unit)
    const naturalHeightMeters = model.naturalSize[1] * unitMeters
    if (naturalHeightMeters <= 0) return
    updateModel(model.id, { realScale: target / naturalHeightMeters })
    toast({ kind: 'success', title: 'Scale calibrated', description: `Model is now ${target.toFixed(2)} m tall at 1:1.` })
  }

  const downloadSnapshot = () => {
    const url = sceneManager.snapshot()
    if (!url) {
      toast({ kind: 'error', title: 'Snapshot failed', description: 'The renderer is not ready yet.' })
      return
    }
    const link = document.createElement('a')
    link.href = url
    link.download = `${model.name.replace(/\s+/g, '-').toLowerCase()}-snapshot.png`
    link.click()
    toast({ kind: 'success', title: 'Snapshot saved', description: 'Rendered at the current viewport resolution.' })
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <SectionTitle right={<FileBox size={13} className="text-slate-400" />}>File</SectionTitle>
        <dl className="space-y-1 rounded-lg bg-white/[0.03] p-2.5 text-[11px]">
          {[
            ['Name', model.name],
            ['Format', model.format],
            ['File size', formatBytes(model.fileSize)],
            ['Meshes', formatCount(model.asset.meshCount)],
            ['Triangles', formatCount(model.asset.triangleCount)],
            ['Textures', model.asset.hasTextures ? 'Embedded' : 'None'],
            ['Animations', String(model.asset.animations.length)],
          ].map(([key, value]) => (
            <div key={key} className="flex items-center justify-between gap-3">
              <dt className="text-slate-500">{key}</dt>
              <dd className="truncate font-mono text-slate-200">{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div className="space-y-2">
        <SectionTitle right={<Ruler size={13} className="text-slate-400" />}>Source units</SectionTitle>
        <Segmented value={model.unit} onChange={(unit) => updateModel(model.id, { unit })} options={UNITS} size="sm" />
        <p className="text-[10px] leading-relaxed text-slate-500">
          The unit the file was authored in. Choosing the right unit keeps 1:1 real-world scale accurate in AR.
        </p>
        <div className="grid grid-cols-3 gap-1.5">
          {[
            ['W', natural[0]],
            ['H', natural[1]],
            ['D', natural[2]],
          ].map(([label, value]) => (
            <div key={label as string} className="rounded-lg bg-white/[0.03] px-2 py-1.5 text-center">
              <div className="text-[10px] uppercase tracking-wide text-slate-500">{label}</div>
              <div className="font-mono text-[11px] text-slate-200">{formatLength((value as number) * metersPerUnit(model.unit), 'm', 3)}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-2 border-t border-white/[0.07] pt-3">
        <SectionTitle>Real-world calibration</SectionTitle>
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-500">Known real height</span>
          <div className="flex gap-1.5">
            <input className="field" inputMode="decimal" value={height} onChange={(e) => setHeight(e.target.value)} />
            <span className="grid place-items-center rounded-lg bg-white/5 px-2 text-[11px] text-slate-400">m</span>
            <button type="button" className="btn-primary !px-3 !text-[11px]" onClick={applyCalibration}>
              Apply
            </button>
          </div>
        </label>
        <div className="rounded-lg bg-white/[0.03] p-2.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-slate-500">Calibration factor</span>
            <span className="font-mono text-slate-200">{k.toFixed(4)}×</span>
          </div>
          <div className="mt-1 flex items-center justify-between text-[11px]">
            <span className="text-slate-500">Real size (1:1)</span>
            <span className="font-mono text-mint">
              {size[0].toFixed(2)} × {size[1].toFixed(2)} × {size[2].toFixed(2)} m
            </span>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <button type="button" className="btn-ghost !text-[11px]" onClick={() => updateModel(model.id, { realScale: 1 })}>
            Original scale
          </button>
          <button type="button" className="btn-ghost !text-[11px]" onClick={applyCalibration}>
            Use 1:1
          </button>
        </div>
      </div>

      <div className="space-y-2 border-t border-white/[0.07] pt-3">
        <SectionTitle right={<Camera size={13} className="text-slate-400" />}>Capture</SectionTitle>
        <button type="button" className="btn-ghost w-full !text-[11px]" onClick={downloadSnapshot}>
          <Download size={13} /> Save viewport snapshot (PNG)
        </button>
        <div className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-2.5 text-[10px] leading-relaxed text-slate-500">
          <Smartphone size={12} className="mb-1 inline text-slate-400" /> Device: {device ? `${device.browser} · ${device.isAndroid ? 'Android' : device.isIOS ? 'iOS' : 'Desktop'}` : 'detecting…'}
          <br />
          WebXR immersive-ar: <span className={device?.nativeAR ? 'text-mint' : 'text-amber-300'}>{device ? (device.nativeAR ? 'supported' : 'not available') : '…'}</span>
        </div>
        {model.asset.url && (
          <div className="rounded-lg bg-white/[0.03] p-2.5">
            <div className="mb-1 flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-slate-500">
              <Boxes size={11} /> Public model URL (for Scene Viewer)
            </div>
            <code className="block break-all font-mono text-[10px] text-slate-300">{model.asset.url}</code>
          </div>
        )}
        {model.asset.usdzUrl && (
          <div className="rounded-lg bg-white/[0.03] p-2.5">
            <div className="mb-1 text-[10px] uppercase tracking-wide text-slate-500">USDZ (for Quick Look)</div>
            <code className="block break-all font-mono text-[10px] text-slate-300">{model.asset.usdzUrl.slice(0, 96)}</code>
          </div>
        )}
      </div>
      <div className="flex items-center justify-between rounded-lg bg-white/[0.03] px-2 py-1.5 text-[10px] text-slate-500">
        <span>Convert helper</span>
        <span className="font-mono">
          1 {model.unit} = {convertUnit(1, model.unit, 'm').toFixed(4)} m
        </span>
      </div>
    </div>
  )
}
