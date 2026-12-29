import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js'
import { sceneManager } from '../three/SceneManager'
import type { ModelAsset, ModelFormat } from '../types'
import { countTriangles, groundAndCenter } from '../utils/modelDimensions'
import { formatBytes } from '../utils/format'

export class ModelLoadError extends Error {
  hint?: string
  constructor(message: string, hint?: string) {
    super(message)
    this.name = 'ModelLoadError'
    this.hint = hint
  }
}

export interface LoadProgress {
  stage: string
  ratio: number
}

const SUPPORTED: Record<string, ModelFormat> = {
  glb: 'GLB',
  gltf: 'GLTF',
  obj: 'OBJ',
  stl: 'STL',
  ply: 'PLY',
  fbx: 'FBX',
  usdz: 'USDZ',
}

const TEXTURE_EXT = /\.(png|jpe?g|webp|ktx2?|basis|dds|hdr|exr|bin|mtl)$/i

export function formatOfFile(name: string): ModelFormat | null {
  const ext = name.split('.').pop()?.toLowerCase() ?? ''
  return SUPPORTED[ext] ?? null
}

export function isSupportedModelFile(name: string): boolean {
  return Boolean(formatOfFile(name))
}

/**
 * GLTFLoader extensions: Draco geometry, Meshopt geometry and KTX2/Basis textures.
 * (KTX2 needs a renderer to pick the best transcode target, hence the viewer renderer.)
 */
function decorateGltf(loader: GLTFLoader): GLTFLoader {
  const draco = new DRACOLoader()
  draco.setDecoderPath('/draco/')
  loader.setDRACOLoader(draco)
  loader.setMeshoptDecoder(MeshoptDecoder)

  const renderer = sceneManager.renderer
  if (renderer) {
    const ktx2 = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer)
    loader.setKTX2Loader(ktx2)
  }
  return loader
}

/**
 * Revokes companion URLs only once the LoadingManager has finished every request
 * (plus a grace tick), with a hard 60 s fallback. Previously this was an
 * unconditional 15 s timer, which could fire while a slow texture was still
 * streaming on a phone and silently break the model after a reload.
 */
function scheduleRevoke(manager: THREE.LoadingManager, revoke: () => void): void {
  let done = false
  const run = () => {
    if (done) return
    done = true
    // One macrotask later so any synchronous texture decode can finish.
    setTimeout(revoke, 1000)
  }
  manager.onLoad = () => run()
  setTimeout(run, 60_000)
}

/** Builds a blob-URL map for companion files (MTL, textures, .bin) plus a URL resolver. */
function buildResourceMap(files: File[]): { manager: THREE.LoadingManager; revoke: () => void } {
  const manager = new THREE.LoadingManager()
  const byPath = new Map<string, string>()
  const byBase = new Map<string, string>()
  const urls: string[] = []

  for (const file of files) {
    const url = URL.createObjectURL(file)
    urls.push(url)
    const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name
    const key = rel.toLowerCase().replace(/^\.?\//, '')
    byPath.set(key, url)
    byBase.set(key.split('/').pop() ?? key, url)
  }

  manager.setURLModifier((url) => {
    if (/^(blob:|data:|https?:)/i.test(url)) return url
    const clean = decodeURIComponent(url.split('?')[0].split('#')[0]).replace(/^\.?\//, '').toLowerCase()
    return byPath.get(clean) ?? byBase.get(clean.split('/').pop() ?? clean) ?? url
  })

  return {
    manager,
    revoke: () => urls.forEach((u) => URL.revokeObjectURL(u)),
  }
}

function readAs<T>(file: File, mode: 'arrayBuffer' | 'text'): Promise<T> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new ModelLoadError(`Could not read “${file.name}” from disk.`))
    reader.onload = () => resolve(reader.result as T)
    reader[mode === 'text' ? 'readAsText' : 'readAsArrayBuffer'](file)
  })
}

function finaliseModel(
  object: THREE.Object3D,
  extra: { animations?: THREE.AnimationClip[]; url?: string; usdzUrl?: string; source?: 'upload' | 'sample' },
): ModelAsset {
  const wrapper = new THREE.Group()
  wrapper.name = 'ModelRoot'
  wrapper.add(object)

  const { naturalSize, centerOffset } = groundAndCenter(wrapper)
  const stats = countTriangles(wrapper)

  wrapper.traverse((child) => {
    const mesh = child as THREE.Mesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.receiveShadow = true
    mesh.frustumCulled = true
  })

  return {
    object: wrapper,
    naturalSize,
    centerOffset,
    animations: extra.animations ?? [],
    source: extra.source ?? 'upload',
    url: extra.url,
    usdzUrl: extra.usdzUrl,
    triangleCount: stats.triangles,
    meshCount: stats.meshes,
    hasTextures: stats.hasTextures,
  }
}

/** Loads a model from a set of user files (model + optional MTL / textures / .bin). */
export async function loadModelFromFiles(files: File[], onProgress?: (p: LoadProgress) => void): Promise<ModelAsset> {
  if (!files.length) throw new ModelLoadError('No file was provided.')

  const primary =
    files.find((f) => !TEXTURE_EXT.test(f.name) && isSupportedModelFile(f.name)) ??
    files.find((f) => isSupportedModelFile(f.name))

  if (!primary) {
    throw new ModelLoadError(
      'Unsupported file type.',
      'AR Studio supports GLB, GLTF, OBJ (+MTL/textures), STL, PLY and FBX. Convert your model to GLB for the best browser and AR support.',
    )
  }

  const format = formatOfFile(primary.name)!
  if (format === 'USDZ') {
    throw new ModelLoadError(
      'USDZ cannot be rendered by the browser 3D viewer.',
      'USDZ is Apple’s AR-only format. Upload a GLB/GLTF version for the viewer — you can attach the USDZ file alongside it so iOS Quick Look can use it.',
    )
  }

  const { manager, revoke } = buildResourceMap(files)
  manager.onProgress = (_url, loaded, total) => onProgress?.({ stage: 'Loading resources', ratio: total ? loaded / total : 0.5 })
  manager.onError = (url) => console.warn('[AR Studio] Missing resource:', url)

  try {
    onProgress?.({ stage: `Parsing ${format}`, ratio: 0.05 })
    let object: THREE.Object3D
    let animations: THREE.AnimationClip[] = []

    if (format === 'GLB' || format === 'GLTF') {
      const loader = decorateGltf(new GLTFLoader(manager))
      const data = format === 'GLB' ? await readAs<ArrayBuffer>(primary, 'arrayBuffer') : await readAs<string>(primary, 'text')
      const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((resolve, reject) => {
        loader.parse(
          data as ArrayBuffer,
          '',
          (result) => resolve(result as unknown as { scene: THREE.Group; animations: THREE.AnimationClip[] }),
          (err) => reject(new ModelLoadError(`Failed to parse ${format}: ${(err as unknown as Error)?.message ?? String(err)}`, 'The file may be corrupted or use unsupported extensions (e.g. KTX2 textures).')),
        )
      })
      object = gltf.scene
      animations = gltf.animations ?? []
      onProgress?.({ stage: 'Building scene', ratio: 0.9 })
    } else if (format === 'OBJ') {
      const objLoader = new OBJLoader(manager)
      const mtl = files.find((f) => f.name.toLowerCase().endsWith('.mtl'))
      if (mtl) {
        const mtlLoader = new MTLLoader(manager)
        const mtlUrl = URL.createObjectURL(mtl)
        const materials = await new Promise<MTLLoader.MaterialCreator>((resolve, reject) => {
          mtlLoader.load(mtlUrl, resolve, undefined, () => reject(new ModelLoadError('The .mtl material file could not be parsed.')))
        })
        materials.preload()
        objLoader.setMaterials(materials)
        URL.revokeObjectURL(mtlUrl)
      }
      const text = await readAs<string>(primary, 'text')
      object = objLoader.parse(text)
      if (!mtl) {
        object.traverse((c) => {
          const mesh = c as THREE.Mesh
          if (mesh.isMesh) mesh.material = new THREE.MeshStandardMaterial({ color: 0xc9d2e0, roughness: 0.6, metalness: 0.05 })
        })
      }
    } else if (format === 'STL') {
      const buffer = await readAs<ArrayBuffer>(primary, 'arrayBuffer')
      const geometry = new STLLoader(manager).parse(buffer)
      geometry.computeVertexNormals()
      object = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0xb9c6d8, roughness: 0.45, metalness: 0.12 }))
    } else if (format === 'PLY') {
      const buffer = await readAs<ArrayBuffer>(primary, 'arrayBuffer')
      const geometry = new PLYLoader(manager).parse(buffer)
      geometry.computeVertexNormals()
      const material = new THREE.MeshStandardMaterial({ color: 0xc7d2e2, roughness: 0.55, metalness: 0.05, vertexColors: Boolean(geometry.attributes.color) })
      object = new THREE.Mesh(geometry, material)
    } else if (format === 'FBX') {
      const buffer = await readAs<ArrayBuffer>(primary, 'arrayBuffer')
      const fbx = new FBXLoader(manager).parse(buffer, '')
      object = fbx
      animations = fbx.animations ?? []
    } else {
      throw new ModelLoadError(`Unsupported format: ${format}`)
    }

    const asset = finaliseModel(object, { animations })
    return asset
  } finally {
    scheduleRevoke(manager, revoke)
  }
}

/** Loads a model from a same-origin or CORS-enabled URL. */
export async function loadModelFromUrl(
  url: string,
  opts: { usdzUrl?: string; onProgress?: (p: LoadProgress) => void } = {},
): Promise<{ asset: ModelAsset; size: number; format: ModelFormat; file: File }> {
  const format = formatOfFile(url)
  if (!format || format === 'USDZ') {
    throw new ModelLoadError(`Cannot preview this URL as a 3D model (${url}).`)
  }
  const res = await fetch(url, { cache: 'force-cache' })
  if (!res.ok) throw new ModelLoadError(`Could not download the model (HTTP ${res.status}).`, 'Check that the file exists and the server exposes CORS headers.')
  const buffer = await res.arrayBuffer()
  const blob = new File([buffer], url.split('/').pop() ?? 'model.glb')
  const asset = await loadModelFromFiles([blob], opts.onProgress)
  asset.url = new URL(url, window.location.href).href
  asset.usdzUrl = opts.usdzUrl ? new URL(opts.usdzUrl, window.location.href).href : undefined
  asset.source = 'sample'
  return { asset, size: buffer.byteLength, format, file: blob }
}

export function describeLoadError(error: unknown): { title: string; hint?: string } {
  if (error instanceof ModelLoadError) return { title: error.message, hint: error.hint }
  const message = error instanceof Error ? error.message : String(error)
  return { title: `Could not load the model: ${message}` }
}

export { formatBytes }
