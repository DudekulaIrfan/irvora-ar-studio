import { useState } from 'react'
import { ArrowLeft, ArrowRight, Box, Camera, Cuboid, Move3d, ScanLine, Sparkles, Upload, X } from 'lucide-react'
import { useUIStore } from '../../store/uiStore'
import { Modal, cx } from '../ui'

const STEPS = [
  { icon: <Upload size={18} />, title: 'Upload your 3D model', body: 'Drag a GLB / GLTF / OBJ / STL / PLY / FBX file into the library, or tap one of the sample models. GLB is the best format for AR.' },
  { icon: <Box size={18} />, title: 'Wait for it to load', body: 'The loader reports progress while geometry, textures and materials are parsed. Corrupted or unsupported files are reported with a reason — never a blank screen.' },
  { icon: <Cuboid size={18} />, title: 'Inspect it in 3D', body: 'Orbit with one finger, zoom with a pinch or scroll, pan with two fingers. Use the toolbar for grid, wireframe, environments and camera modes.' },
  { icon: <Move3d size={18} />, title: 'Move, rotate and scale', body: 'Use the transform gizmo or the numeric sliders. Check the real-world size in the Info panel and calibrate to 1:1 if you know the true height.' },
  { icon: <Camera size={18} />, title: 'Tap “View in your space — AR”', body: 'AR Studio checks WebXR support, ARCore availability and camera permissions, then picks the best AR engine for your device.' },
  { icon: <Sparkles size={18} />, title: 'Allow camera access', body: 'The browser asks for camera permission the first time. AR needs it to see your room — nothing is uploaded anywhere.' },
  { icon: <ScanLine size={18} />, title: 'Slowly scan the floor', body: 'Move your phone in a gentle arc so ARCore can map a flat surface. Good lighting and a textured floor help a lot.' },
  { icon: <ScanLine size={18} />, title: 'Wait for surface detection', body: 'A glowing ring appears when a valid horizontal surface is found. If it never appears, try moving closer to the floor and adding light.' },
  { icon: <Sparkles size={18} />, title: 'Tap to place', body: 'Tap the ring (or “Place model here”). The model lands on the surface at true scale and is anchored so it stays put as you walk.' },
  { icon: <Move3d size={18} />, title: 'Adjust in the real world', body: 'One finger drags, two fingers pinch to resize and twist to rotate. The on-screen pad and buttons work too.' },
  { icon: <ArrowLeft size={18} />, title: 'Exit AR', body: 'Tap “Exit AR”. The session is ended properly, the camera is released and you return to the 3D viewer with your model intact.' },
]

export function InstructionModal() {
  const open = useUIStore((s) => s.tutorialOpen)
  const hideTutorial = useUIStore((s) => s.hideTutorial)
  const set = useUIStore((s) => s.set)
  const [index, setIndex] = useState(0)
  const step = STEPS[index]

  const close = () => {
    set({ tutorialOpen: false })
    setIndex(0)
  }

  return (
    <Modal
      open={open}
      onClose={close}
      title="How AR Studio works"
      subtitle={`Step ${index + 1} of ${STEPS.length}`}
      footer={
        <div className="flex items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-[11px] text-slate-400">
            <input
              type="checkbox"
              checked={hideTutorial}
              onChange={(e) => {
                set({ hideTutorial: e.target.checked })
                localStorage.setItem('arstudio:hideTutorial', e.target.checked ? '1' : '0')
              }}
              className="h-3.5 w-3.5 rounded border-white/20 bg-ink-800"
            />
            Don’t show again
          </label>
          <div className="flex gap-1.5">
            <button type="button" className="btn-ghost !text-xs" onClick={() => setIndex((i) => Math.max(0, i - 1))} disabled={index === 0}>
              <ArrowLeft size={13} /> Back
            </button>
            {index < STEPS.length - 1 ? (
              <button type="button" className="btn-primary !text-xs" onClick={() => setIndex((i) => Math.min(STEPS.length - 1, i + 1))}>
                Next <ArrowRight size={13} />
              </button>
            ) : (
              <button type="button" className="btn-primary !text-xs" onClick={close}>
                Got it <Sparkles size={13} />
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="mb-4 flex gap-1">
        {STEPS.map((s, i) => (
          <button
            key={s.title}
            type="button"
            aria-label={`Step ${i + 1}`}
            onClick={() => setIndex(i)}
            className={cx('h-1 flex-1 rounded-full transition', i === index ? 'bg-accent' : i < index ? 'bg-accent/40' : 'bg-white/10')}
          />
        ))}
      </div>
      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-accent/15 text-accent">{step.icon}</span>
        <h3 className="text-sm font-semibold text-white">{step.title}</h3>
        <p className="max-w-md text-xs leading-relaxed text-slate-400">{step.body}</p>
      </div>
      <div className="mt-2 grid grid-cols-2 gap-1.5 text-[10px] text-slate-500 sm:grid-cols-3">
        {[
          'Android Chrome + ARCore → real WebXR',
          'iOS Safari → AR Quick Look (USDZ)',
          'No AR? 3D viewer still works',
          'HTTPS required for camera',
          'GLB is the safest format',
          'Models scale to true metres',
        ].map((tip) => (
          <div key={tip} className="rounded-lg bg-white/[0.03] px-2 py-1.5">
            {tip}
          </div>
        ))}
      </div>
      <button type="button" onClick={close} className="mt-4 flex w-full items-center justify-center gap-1 text-[11px] text-slate-500 hover:text-slate-300">
        <X size={11} /> Skip tutorial
      </button>
    </Modal>
  )
}
