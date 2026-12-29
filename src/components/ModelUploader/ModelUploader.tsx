import { useCallback, useRef, useState } from 'react'
import { FileBox, Plus, Sparkles, Upload } from 'lucide-react'
import { useModelImport } from '../../hooks/useModelImport'
import { useUIStore } from '../../store/uiStore'
import { SAMPLE_MODELS } from '../../services/sampleModels'
import { cx } from '../ui'

const ACCEPT = '.glb,.gltf,.obj,.mtl,.stl,.ply,.fbx,.usdz,.png,.jpg,.jpeg,.webp,.bin'

export function ModelUploader({ compact = false }: { compact?: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const { importFiles, importSample } = useModelImport()
  const loading = useUIStore((s) => s.loading)
  const set = useUIStore((s) => s.set)

  const onDrop = useCallback(
    async (event: React.DragEvent) => {
      event.preventDefault()
      setDragging(false)
      const files = Array.from(event.dataTransfer.files ?? [])
      if (files.length) await importFiles(files)
    },
    [importFiles],
  )

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cx(
          'group relative overflow-hidden rounded-xl border border-dashed transition',
          dragging ? 'border-accent bg-accent/10' : 'border-white/15 bg-white/[0.02] hover:border-accent/50 hover:bg-accent/[0.06]',
          compact ? 'p-3' : 'p-4',
        )}
      >
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT}
          multiple
          className="hidden"
          onChange={async (e) => {
            const files = Array.from(e.target.files ?? [])
            e.target.value = ''
            if (files.length) await importFiles(files)
          }}
        />
        <button type="button" onClick={() => inputRef.current?.click()} className="flex w-full flex-col items-center gap-2 text-center" disabled={Boolean(loading)}>
          <span className={cx('grid place-items-center rounded-xl bg-accent/15 text-accent transition group-hover:scale-105', compact ? 'h-9 w-9' : 'h-11 w-11')}>
            {compact ? <Plus size={18} /> : <Upload size={20} />}
          </span>
          <span className="text-xs font-semibold text-slate-100">{compact ? 'Add model' : 'Upload a 3D model'}</span>
          <span className="text-[11px] leading-snug text-slate-500">
            Drag &amp; drop or tap to browse
            <br />
            GLB · GLTF · OBJ · STL · PLY · FBX
          </span>
        </button>
      </div>

      <div>
        <div className="mb-2 flex items-center gap-1.5">
          <Sparkles size={12} className="text-mint" />
          <span className="label">Sample models</span>
        </div>
        <div className="space-y-1">
          {SAMPLE_MODELS.map((sample) => (
            <button
              key={sample.id}
              type="button"
              disabled={Boolean(loading)}
              onClick={() => importSample(sample)}
              title={sample.description}
              className="flex w-full items-center gap-2.5 rounded-lg border border-transparent px-2 py-1.5 text-left transition hover:border-white/10 hover:bg-white/[0.04] disabled:opacity-40"
            >
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-md bg-white/[0.06] text-slate-300">
                <FileBox size={13} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-slate-200">{sample.name}</span>
                <span className="block truncate text-[10px] text-slate-500">{sample.tag}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={() => set({ helpOpen: true })}
        className="w-full rounded-lg border border-white/[0.07] bg-white/[0.02] px-2 py-1.5 text-[11px] text-slate-400 transition hover:border-white/15 hover:text-slate-200"
      >
        Not sure which format to use? Read the guide →
      </button>
    </div>
  )
}
