import * as THREE from 'three'
import type { ModelAsset } from '../../types'
import { disposeObject } from '../../utils/modelDimensions'

/**
 * Blob-URL + GPU-resource ownership.
 *
 * The old code revoked every companion URL on a 15 s timer, which is how models
 * lost their textures after a reload or after sitting in the viewer for a while.
 * URLs are now owned per model and only released when the model is actually
 * deleted (or when the whole library is cleared).
 */

interface OwnedUrl {
  url: string
  refs: number
}

const urls = new Map<string, Map<string, OwnedUrl>>()
const assets = new Map<string, ModelAsset>()

function bucket(modelId: string): Map<string, OwnedUrl> {
  let map = urls.get(modelId)
  if (!map) {
    map = new Map()
    urls.set(modelId, map)
  }
  return map
}

/**
 * Returns a stable object URL for `blob`, keyed by (modelId, key).
 * Re-using the key re-uses the same URL instead of leaking a new one.
 */
export function acquireUrl(modelId: string, key: string, blob: Blob): string {
  const map = bucket(modelId)
  const existing = map.get(key)
  if (existing) {
    existing.refs += 1
    return existing.url
  }
  const url = URL.createObjectURL(blob)
  map.set(key, { url, refs: 1 })
  return url
}

export function releaseUrl(modelId: string, key: string): void {
  const map = urls.get(modelId)
  if (!map) return
  const entry = map.get(key)
  if (!entry) return
  entry.refs -= 1
  if (entry.refs > 0) return
  URL.revokeObjectURL(entry.url)
  map.delete(key)
  if (map.size === 0) urls.delete(modelId)
}

export function getUrl(modelId: string, key: string): string | undefined {
  return urls.get(modelId)?.get(key)?.url
}

/** Every URL currently alive for a model (for debugging / diagnostics). */
export function listUrls(modelId: string): string[] {
  return [...(urls.get(modelId)?.values() ?? [])].map((entry) => entry.url)
}

/**
 * Registers the reconstructed three.js asset so it can be disposed exactly once,
 * when the model is genuinely removed. Viewer/AR clones must never do this.
 */
export function registerAsset(modelId: string, asset: ModelAsset): void {
  const previous = assets.get(modelId)
  if (previous && previous !== asset) disposeObject(previous.object)
  assets.set(modelId, asset)
}

export function getAsset(modelId: string): ModelAsset | undefined {
  return assets.get(modelId)
}

/** Releases URLs **and** GPU resources for one model. Call only on real deletion. */
export function releaseModel(modelId: string): void {
  const map = urls.get(modelId)
  if (map) {
    for (const entry of map.values()) URL.revokeObjectURL(entry.url)
    urls.delete(modelId)
  }
  const asset = assets.get(modelId)
  assets.delete(modelId)
  if (!asset) return
  // Duplicated models share the same asset instance — only free it when the last
  // record that references it is gone.
  const stillUsed = [...assets.values()].some((candidate) => candidate === asset)
  if (!stillUsed) disposeObject(asset.object)
}

export function releaseAll(): void {
  for (const modelId of [...urls.keys()]) releaseModel(modelId)
  assets.clear()
}

export function debugUrlCount(): number {
  let total = 0
  for (const map of urls.values()) total += map.size
  return total
}

/**
 * Deep-clones a model for the viewer / AR without duplicating GPU buffers.
 *
 * `clone(true)` shares geometry, textures and materials with the asset — that is
 * intentional (mobile memory), and it is exactly why clones must be disposed with
 * `disposeClone()` instead of `disposeObject()`: disposing shared resources made
 * models vanish after an AR session.
 */
export function cloneForScene(object: THREE.Object3D): THREE.Object3D {
  const clone = object.clone(true)
  clone.userData.sharedResources = true
  return clone
}

/**
 * Detaches a clone from the scene graph and drops only its *own* allocations
 * (skeletons / animation actions), leaving shared geometry + materials intact.
 */
export function disposeClone(object: THREE.Object3D): void {
  object.traverse((child) => {
    const skinned = child as THREE.SkinnedMesh
    if (skinned.isSkinnedMesh && skinned.skeleton) {
      // Skeletons are per-clone (bones are cloned), so they can be released.
      skinned.skeleton.dispose()
    }
  })
  object.removeFromParent()
  object.clear()
}
