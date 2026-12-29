import type * as THREE from 'three'

export type ModelFormat = 'GLB' | 'GLTF' | 'OBJ' | 'STL' | 'FBX' | 'PLY' | 'USDZ'

export type Unit = 'm' | 'cm' | 'mm' | 'ft' | 'in'

export type Vec3 = [number, number, number]

export type TransformMode = 'translate' | 'rotate' | 'scale'

export type EnvPreset = 'studio' | 'sunset' | 'warehouse' | 'neutral' | 'night'

export type BackgroundMode = 'studio' | 'dark' | 'light' | 'gradient'

/** The loaded three.js asset, normalised so the model is centred on X/Z and rests on Y = 0. */
export interface ModelAsset {
  /** Wrapper group in *source model units* (never mutated by user transforms). */
  object: THREE.Object3D
  /** Raw bounding box size in source units. */
  naturalSize: Vec3
  /** Offset applied inside the wrapper to centre + ground the model. */
  centerOffset: Vec3
  animations: THREE.AnimationClip[]
  source: 'upload' | 'sample'
  /** Publicly reachable URL (same-origin asset or remote) — required for Scene Viewer / Quick Look. */
  url?: string
  usdzUrl?: string
  triangleCount: number
  meshCount: number
  hasTextures: boolean
}

export interface ModelRecord {
  id: string
  name: string
  format: ModelFormat
  fileSize: number
  /** Unit the uploaded file was authored in. */
  unit: Unit
  /** Extra multiplier on top of the unit conversion (real-world calibration). */
  realScale: number
  naturalSize: Vec3
  position: Vec3
  rotation: Vec3
  scale: Vec3
  locked: boolean
  visible: boolean
  thumbnail?: string
  asset: ModelAsset
  createdAt: number
}

export const UNIT_TO_METERS: Record<Unit, number> = {
  m: 1,
  cm: 0.01,
  mm: 0.001,
  ft: 0.3048,
  in: 0.0254,
}

export const UNIT_LABEL: Record<Unit, string> = {
  m: 'metres',
  cm: 'centimetres',
  mm: 'millimetres',
  ft: 'feet',
  in: 'inches',
}
