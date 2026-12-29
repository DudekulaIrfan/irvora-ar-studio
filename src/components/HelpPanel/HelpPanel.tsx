import { BookOpen, ExternalLink, Keyboard, Smartphone, TriangleAlert } from 'lucide-react'
import { useUIStore } from '../../store/uiStore'
import { Modal, Badge } from '../ui'

const FORMATS = [
  ['GLB', 'Best choice. Single file, embedded textures, works in the viewer and every AR engine.'],
  ['GLTF', 'Same as GLB but with separate .bin/texture files — upload them together.'],
  ['OBJ', 'Add the matching .mtl and texture images so materials load correctly.'],
  ['STL', 'Geometry only (no colours). Good for architectural massing.'],
  ['PLY', 'Point clouds or meshes; vertex colours are preserved when present.'],
  ['FBX', 'Loaded with embedded media; keep the file self-contained for best results.'],
  ['USDZ', 'AR-only format for iOS Quick Look. Attach it next to a GLB — it cannot be rendered in the viewer.'],
]

export function HelpPanel() {
  const open = useUIStore((s) => s.helpOpen)
  const set = useUIStore((s) => s.set)

  return (
    <Modal
      open={open}
      onClose={() => set({ helpOpen: false })}
      title="Help & documentation"
      subtitle="Formats, AR engines, controls and troubleshooting"
      size="lg"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" className="btn-ghost !text-xs" onClick={() => set({ helpOpen: false, tutorialOpen: true })}>
            <BookOpen size={13} /> Repeat the tutorial
          </button>
          <div className="flex gap-1.5">
            <button type="button" className="btn-ghost !text-xs" onClick={() => set({ helpOpen: false, compatibilityOpen: true })}>
              <Smartphone size={13} /> Device compatibility
            </button>
            <button type="button" className="btn-primary !text-xs" onClick={() => set({ helpOpen: false, diagnosticsOpen: true })}>
              Run AR diagnostics
            </button>
          </div>
        </div>
      }
    >
      <div className="space-y-5 text-xs text-slate-300">
        <section>
          <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <Keyboard size={12} /> Viewer controls
          </h3>
          <div className="grid gap-1.5 sm:grid-cols-2">
            {[
              ['Orbit', 'Left-drag / one finger'],
              ['Pan', 'Right-drag / two fingers'],
              ['Zoom', 'Scroll / pinch'],
              ['Select model', 'Click or tap it'],
              ['Move / rotate / scale', 'Gizmo handles or sliders'],
              ['Cancel gizmo drag', 'Release pointer / press Esc'],
            ].map(([action, keys]) => (
              <div key={action} className="flex items-center justify-between rounded-lg bg-white/[0.03] px-2.5 py-1.5">
                <span className="text-slate-400">{action}</span>
                <span className="font-mono text-[10px] text-slate-200">{keys}</span>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Supported formats</h3>
          <div className="space-y-1.5">
            {FORMATS.map(([format, text]) => (
              <div key={format} className="rounded-lg bg-white/[0.03] px-2.5 py-2">
                <div className="mb-0.5 flex items-center gap-1.5">
                  <Badge tone={format === 'GLB' ? 'good' : format === 'USDZ' ? 'warn' : 'neutral'}>{format}</Badge>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-400">{text}</p>
              </div>
            ))}
          </div>
        </section>

        <section>
          <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <Smartphone size={12} /> Which AR engine runs where
          </h3>
          <div className="overflow-hidden rounded-lg border border-white/[0.07]">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-white/[0.04] text-slate-400">
                <tr>
                  <th className="px-2.5 py-1.5 font-medium">Device / browser</th>
                  <th className="px-2.5 py-1.5 font-medium">Engine</th>
                  <th className="px-2.5 py-1.5 font-medium">Needs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-slate-400">
                {[
                  ['Android Chrome / Edge (ARCore)', 'WebXR immersive-ar + hit-test', 'GLB, HTTPS'],
                  ['Android without WebXR AR', 'Google Scene Viewer', 'Public HTTPS GLB URL'],
                  ['iOS Safari / Chrome / Edge', 'Apple AR Quick Look', 'USDZ file'],
                  ['Desktop / unsupported', '3D viewer only', '—'],
                ].map((row) => (
                  <tr key={row[0]}>
                    <td className="px-2.5 py-1.5">{row[0]}</td>
                    <td className="px-2.5 py-1.5 text-slate-200">{row[1]}</td>
                    <td className="px-2.5 py-1.5 font-mono text-[10px]">{row[2]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h3 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            <TriangleAlert size={12} /> Troubleshooting
          </h3>
          <ul className="space-y-1.5">
            {[
              ['AR button says “not available”', 'AR needs HTTPS (or localhost) plus a WebXR-capable browser. On iOS use Quick Look with a USDZ file.'],
              ['No placement ring appears', 'Improve lighting, move the phone slowly and point at a textured, flat floor. Blank white surfaces and mirrors are hard for ARCore.'],
              ['Model floats or sinks', 'The model is re-centred and dropped onto Y=0 automatically. Use the Y slider in the transform panel if the source file had odd pivots.'],
              ['Model looks tiny or huge', 'Set the correct source unit in the Info panel, or calibrate using a known real height.'],
              ['Scene Viewer will not open', 'Scene Viewer needs a publicly reachable GLB URL. Browser uploads are blob: URLs and cannot be handed to another app.'],
            ].map(([title, body]) => (
              <li key={title} className="rounded-lg bg-white/[0.03] px-2.5 py-2">
                <p className="text-[11px] font-semibold text-slate-200">{title}</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">{body}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="rounded-lg border border-accent/20 bg-accent/[0.06] px-3 py-2.5">
          <p className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-300">
            <ExternalLink size={13} className="mt-0.5 shrink-0 text-accent" />
            Reference behaviour follows the W3C WebXR samples (hit-test, anchors, immersive-ar session) — deployment notes, HTTPS setup and device
            checklists live in the project README.
          </p>
        </section>
      </div>
    </Modal>
  )
}
