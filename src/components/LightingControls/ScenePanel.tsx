import { Camera, Grid3x3, Lightbulb, Palette, Sun } from 'lucide-react'
import { useViewerStore } from '../../store/viewerStore'
import type { BackgroundMode, EnvPreset } from '../../types'
import { SectionTitle, Segmented, SliderRow, ToggleRow } from '../ui'

const ENVIRONMENTS: { value: EnvPreset; label: string }[] = [
  { value: 'studio', label: 'Studio' },
  { value: 'sunset', label: 'Sunset' },
  { value: 'warehouse', label: 'Warehouse' },
  { value: 'neutral', label: 'Neutral' },
  { value: 'night', label: 'Night' },
]

const BACKGROUNDS: { value: BackgroundMode; label: string }[] = [
  { value: 'studio', label: 'Studio' },
  { value: 'dark', label: 'Black' },
  { value: 'gradient', label: 'Gradient' },
  { value: 'light', label: 'Light' },
]

export function ScenePanel() {
  const viewer = useViewerStore()
  const set = viewer.set

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <SectionTitle right={<Lightbulb size={13} className="text-amber-300" />}>Lighting preset</SectionTitle>
        <div className="grid grid-cols-2 gap-1.5">
          {ENVIRONMENTS.map((env) => (
            <button
              key={env.value}
              type="button"
              onClick={() => set('env', env.value)}
              className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                viewer.env === env.value
                  ? 'border-accent/60 bg-accent/15 text-accent-soft'
                  : 'border-white/10 bg-white/[0.03] text-slate-400 hover:border-white/20 hover:text-slate-200'
              }`}
            >
              {env.label}
            </button>
          ))}
        </div>
        <SliderRow label="Environment intensity" value={viewer.envIntensity} min={0} max={2.5} step={0.05} onChange={(v) => set('envIntensity', v)} />
        <ToggleRow label="Ground shadows" description="Contact shadow under models" checked={viewer.shadows} onChange={(v) => set('shadows', v)} />
      </div>

      <div className="space-y-2 border-t border-white/[0.07] pt-3">
        <SectionTitle right={<Palette size={13} className="text-slate-400" />}>Background</SectionTitle>
        <Segmented value={viewer.background} onChange={(v) => set('background', v)} options={BACKGROUNDS} size="sm" />
      </div>

      <div className="space-y-2 border-t border-white/[0.07] pt-3">
        <SectionTitle right={<Camera size={13} className="text-slate-400" />}>Camera</SectionTitle>
        <Segmented
          value={viewer.cameraType}
          onChange={(v) => set('cameraType', v)}
          options={[
            { value: 'perspective', label: 'Perspective' },
            { value: 'orthographic', label: 'Orthographic' },
          ]}
          size="sm"
        />
        <ToggleRow label="Auto-rotate" description="Slowly orbit the camera" checked={viewer.autoRotate} onChange={(v) => set('autoRotate', v)} />
      </div>

      <div className="space-y-2 border-t border-white/[0.07] pt-3">
        <SectionTitle right={<Grid3x3 size={13} className="text-slate-400" />}>Viewport helpers</SectionTitle>
        <ToggleRow label="Metric grid" description="1 m grid with 0.5 m sub-divisions" checked={viewer.grid} onChange={(v) => set('grid', v)} />
        <ToggleRow label="Axes" description="X = red, Y = green, Z = blue" checked={viewer.axes} onChange={(v) => set('axes', v)} />
        <ToggleRow label="Wireframe" description="Inspect topology" checked={viewer.wireframe} onChange={(v) => set('wireframe', v)} />
      </div>

      <div className="rounded-lg border border-white/[0.07] bg-white/[0.02] p-2.5">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-300">
          <Sun size={12} className="text-amber-300" /> Studio lighting
        </div>
        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
          Physically based IBL from a generated room environment plus a shadow-casting key light. All presets are tone-mapped with ACES.
        </p>
      </div>
    </div>
  )
}
