import type { ModelFormat, Unit, Vec3 } from '../../types'

/** Where a stored file came from. */
export type FileRole = 'primary' | 'companion' | 'usdz'

export interface StoredFileRef {
  key: string
  name: string
  type: string
  size: number
  role: FileRole
}

/** Row in the `models` object store — manifest only, never the binary. */
export interface ModelManifest {
  id: string
  name: string
  format: ModelFormat
  /** Bytes of the primary file (companions excluded, like before). */
  fileSize: number
  unit: Unit
  realScale: number
  naturalSize: Vec3
  source: 'upload' | 'sample'
  /** Public URL for bundled samples (needed for Scene Viewer / Quick Look). */
  sourceUrl?: string
  usdzUrl?: string
  /** Stored files belonging to this model. */
  files: StoredFileRef[]
  createdAt: number
  updatedAt: number
}

/** Row in `modelFiles` and `modelCompanionFiles`. Blobs are stored raw. */
export interface StoredFileRow {
  key: string
  modelId: string
  name: string
  type: string
  size: number
  role: FileRole
  blob: Blob
}

export interface ModelMetadataRow {
  modelId: string
  format: ModelFormat
  fileSize: number
  triangleCount: number
  meshCount: number
  hasTextures: boolean
  sourceUrl?: string
  usdzUrl?: string
  createdAt: number
  updatedAt: number
}

export interface ModelThumbnailRow {
  modelId: string
  dataUrl: string
  updatedAt: number
}

export interface ModelConfigurationRow {
  modelId: string
  name: string
  position: Vec3
  rotation: Vec3
  scale: Vec3
  unit: Unit
  realScale: number
  visible: boolean
  locked: boolean
  updatedAt: number
}

/** Everything needed to rebuild one model in the viewer. */
export interface RestoredModel {
  manifest: ModelManifest
  primary: StoredFileRow
  companions: StoredFileRow[]
  config: ModelConfigurationRow | null
  thumbnail: string | null
}

export interface StorageUsage {
  usage: number
  quota: number
  ratio: number
  persisted: boolean
}
