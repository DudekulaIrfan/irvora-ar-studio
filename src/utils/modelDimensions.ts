import * as THREE from 'three'
import type { Vec3 } from '../types'

const _box = new THREE.Box3()

/**
 * Re-centres an object on X/Z and drops it onto the ground plane (min Y = 0).
 * Returns the box size *before* re-centring, in source units.
 */
export function groundAndCenter(object: THREE.Object3D): { naturalSize: Vec3; centerOffset: Vec3 } {
  object.updateWorldMatrix(true, true)
  _box.setFromObject(object)

  const size = new THREE.Vector3()
  const center = new THREE.Vector3()
  if (_box.isEmpty()) {
    return { naturalSize: [1, 1, 1], centerOffset: [0, 0, 0] }
  }
  _box.getSize(size)
  _box.getCenter(center)

  const offset: Vec3 = [-center.x, -_box.min.y, -center.z]

  // Move the child content, keep the wrapper transform clean.
  const children = [...object.children]
  for (const child of children) {
    child.position.x += offset[0]
    child.position.y += offset[1]
    child.position.z += offset[2]
  }
  // Also shift the object itself if it has geometry (e.g. a bare mesh root).
  if (children.length === 0) {
    object.position.set(offset[0], offset[1], offset[2])
  }

  object.updateWorldMatrix(true, true)
  return {
    naturalSize: [Math.max(size.x, 1e-4), Math.max(size.y, 1e-4), Math.max(size.z, 1e-4)],
    centerOffset: offset,
  }
}

export function countTriangles(object: THREE.Object3D): { triangles: number; meshes: number; hasTextures: boolean } {
  let triangles = 0
  let meshes = 0
  let hasTextures = false
  object.traverse((child) => {
    const mesh = child as THREE.Mesh
    if (!mesh.isMesh || !mesh.geometry) return
    meshes += 1
    const geo = mesh.geometry
    const count = geo.index ? geo.index.count : geo.attributes.position?.count ?? 0
    triangles += Math.floor(count / 3)
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
    for (const m of mats) {
      const anyMat = m as THREE.MeshStandardMaterial
      if (anyMat && (anyMat.map || anyMat.normalMap || anyMat.emissiveMap)) hasTextures = true
    }
  })
  return { triangles, meshes, hasTextures }
}

/** Deep clone that keeps skinned meshes working. */
export function cloneModel(object: THREE.Object3D): THREE.Object3D {
  const clone = object.clone(true)
  clone.traverse((child) => {
    const src = child as THREE.SkinnedMesh
    const dst = child as THREE.SkinnedMesh
    if (src.isSkinnedMesh && src.skeleton) {
      // Rebind to the cloned bone hierarchy.
      const bones: THREE.Bone[] = []
      const boneMap = new Map<string, THREE.Bone>()
      clone.traverse((node) => {
        if ((node as THREE.Bone).isBone) {
          bones.push(node as THREE.Bone)
          boneMap.set(node.name, node as THREE.Bone)
        }
      })
      const newBones = src.skeleton.bones.map((b: THREE.Bone) => boneMap.get(b.name)).filter(Boolean) as THREE.Bone[]
      if (newBones.length === src.skeleton.bones.length) {
        dst.bind(new THREE.Skeleton(newBones, src.skeleton.boneInverses), dst.bindMatrix)
      } else if (bones.length) {
        dst.bind(new THREE.Skeleton(bones), dst.bindMatrix)
      }
    }
  })
  return clone
}

export function disposeObject(object: THREE.Object3D): void {
  object.traverse((child) => {
    const mesh = child as THREE.Mesh
    if (mesh.geometry) mesh.geometry.dispose()
    const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : []
    for (const m of mats) {
      const mat = m as THREE.MeshStandardMaterial
      for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'alphaMap'] as const) {
        const tex = mat[key] as THREE.Texture | null | undefined
        if (tex) tex.dispose()
      }
      mat.dispose()
    }
  })
}
