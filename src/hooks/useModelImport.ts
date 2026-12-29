import { useCallback, useRef } from 'react'
import { useModelStore } from '../store/modelStore'
import { useUIStore } from '../store/uiStore'
import { describeLoadError, formatOfFile, loadModelFromFiles, loadModelFromUrl } from '../services/modelLoader'
import type { SampleModelDefinition } from '../services/sampleModels'
import { effectiveSize, metersPerUnit } from '../utils/units'
import { sceneManager } from '../three/SceneManager'
import { persistModel, persistThumbnail } from '../services/persistence'
import { acquireUrl, registerAsset } from '../services/storage/assetRepository'

const MAX_FILE_BYTES = 120 * 1024 * 1024
const MAIN_FILE = /\.(glb|gltf|obj|stl|ply|fbx|usdz)$/i

/**
 * Splits a multi-file drop into independent models. Companion files (MTL,
 * textures, .bin) stay bundled with the model files they arrived with.
 */
function groupFiles(files: File[]): File[][] {
  const mains = files.filter((f) => MAIN_FILE.test(f.name))
  const companions = files.filter((f) => !MAIN_FILE.test(f.name))
  if (mains.length <= 1) return [files]
  return mains.map((main) => [main, ...companions])
}

export function useModelImport() {
  const addModel = useModelStore((s) => s.addModel)
  const updateModel = useModelStore((s) => s.updateModel)
  const setLoading = useUIStore((s) => s.setLoading)
  const toast = useUIStore((s) => s.toast)
  const busyRef = useRef(false)

  const captureThumbnail = useCallback(
    (id: string) => {
      // Two frames so the gizmo / camera settle before capture.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const thumb = sceneManager.setThumbnail(id)
          if (thumb) {
            updateModel(id, { thumbnail: thumb })
            void persistThumbnail(id, thumb)
          }
        })
      })
    },
    [updateModel],
  )

  const importFiles = useCallback(
    async (input: File[]) => {
      if (busyRef.current) return
      const files = input.filter((f) => f.size > 0)
      if (!files.length) return
      const total = files.reduce((sum, f) => sum + f.size, 0)
      if (total > MAX_FILE_BYTES) {
        toast({ kind: 'error', title: 'File too large', description: `The upload is ${Math.round(total / 1024 / 1024)} MB. Keep models under 120 MB for mobile AR performance.` })
        return
      }

      busyRef.current = true
      const bundles = groupFiles(files)
      let loaded = 0
      try {
        for (const [index, bundle] of bundles.entries()) {
          const usdz = bundle.find((f) => f.name.toLowerCase().endsWith('.usdz')) ?? files.find((f) => f.name.toLowerCase().endsWith('.usdz'))
          const modelFiles = bundle.filter((f) => f !== usdz && !f.name.toLowerCase().endsWith('.usdz'))
          const primary = bundle.find((f) => formatOfFile(f.name) && f !== usdz) ?? modelFiles[0] ?? bundle[0]
          if (!primary) continue

          const label = bundles.length > 1 ? `[${index + 1}/${bundles.length}] ` : ''
          setLoading({ label: `${label}Loading ${primary.name}`, ratio: 0.1 })

          const asset = await loadModelFromFiles(modelFiles.length ? modelFiles : bundle, (p) =>
            setLoading({ label: `${label}${p.stage}`, ratio: p.ratio }),
          )

          const format = formatOfFile(primary.name) ?? 'GLB'
          const bundleSize = modelFiles.reduce((sum, f) => sum + f.size, 0) || primary.size
          const record = addModel({
            name: primary.name.replace(/\.[^.]+$/, ''),
            format,
            fileSize: bundleSize,
            unit: 'm',
            asset,
          })
          registerAsset(record.id, asset)
          if (usdz) {
            asset.usdzUrl = acquireUrl(record.id, 'usdz', usdz)
          }

          // Save the ORIGINAL bytes before telling the user the upload worked.
          setLoading({ label: `${label}Saving locally…`, ratio: 0.85 })
          const companions = modelFiles.filter((f) => f !== primary)
          const saved = await persistModel(record, { primary, companions, usdz: usdz ?? null })
          if (!saved) {
            toast({
              kind: 'warn',
              title: 'Saved to this session only',
              description: 'The model could not be written to local storage (quota or private mode). It works now, but will be gone after a reload.',
            })
          }

          setLoading({ label: `${label}Framing model…`, ratio: 0.95 })
          sceneManager.frameAll()
          captureThumbnail(record.id)
          loaded += 1

          // Nudge the user when the assumed unit produces an implausible size.
          const realSize = effectiveSize(record)
          const largest = Math.max(...realSize)
          if (largest > 30 || largest < 0.05) {
            const guess = largest > 30 ? 'cm' : 'mm'
            toast({
              kind: 'info',
              title: 'Check the source unit',
              description: `${primary.name} measures ${largest.toFixed(1)} m at 1:1. If that is wrong, set the source unit (likely “${guess}”) in Info → Source units.`,
            })
          }
        }
        if (loaded > 0) {
          toast({
            kind: 'success',
            title: loaded === 1 ? 'Model loaded' : `${loaded} models loaded`,
            description: 'Drag the gizmo or use the transform panel to position them, then press “View in your space”.',
          })
        }
      } catch (error) {
        const { title, hint } = describeLoadError(error)
        console.error('[AR Studio] Model import failed:', error)
        toast({ kind: 'error', title, description: hint })
      } finally {
        busyRef.current = false
        setLoading(null)
      }
    },
    [addModel, captureThumbnail, setLoading, toast],
  )

  const importSample = useCallback(
    async (sample: SampleModelDefinition) => {
      if (busyRef.current) return
      busyRef.current = true
      setLoading({ label: `Downloading ${sample.name}…`, ratio: 0.1 })
      try {
        const { asset, size, file } = await loadModelFromUrl(sample.url, {
          usdzUrl: sample.usdzUrl,
          onProgress: (p) => setLoading({ label: p.stage, ratio: Math.max(0.2, p.ratio) }),
        })
        const perUnit = metersPerUnit(sample.unit)
        const realScale = sample.realHeight > 0 ? sample.realHeight / (asset.naturalSize[1] * perUnit) : 1
        const record = addModel({
          name: sample.name,
          format: sample.format,
          fileSize: size,
          unit: sample.unit,
          asset,
          realScale,
        })
        registerAsset(record.id, asset)
        setLoading({ label: `Saving ${sample.name} locally…`, ratio: 0.9 })
        const saved = await persistModel(record, { primary: file, companions: [], usdz: null })
        sceneManager.frameAll()
        captureThumbnail(record.id)
        toast({
          kind: 'success',
          title: `${sample.name} ready`,
          description: saved
            ? 'Calibrated to a realistic real-world size and saved on this device — it will be here after a reload.'
            : 'Calibrated to a realistic real-world size. Local saving failed, so it will not survive a reload.',
        })
      } catch (error) {
        const { title, hint } = describeLoadError(error)
        console.error('[AR Studio] Sample import failed:', error)
        toast({ kind: 'error', title, description: hint })
      } finally {
        busyRef.current = false
        setLoading(null)
      }
    },
    [addModel, captureThumbnail, setLoading, toast],
  )

  return { importFiles, importSample }
}
