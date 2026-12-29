import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { countTriangles, groundAndCenter } from '../utils/modelDimensions'

describe('geometry helpers', () => {
  it('centres on X/Z and drops the model onto y = 0', () => {
    const root = new THREE.Group()
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 6))
    mesh.position.set(10, 20, -30)
    root.add(mesh)

    const { naturalSize } = groundAndCenter(root)
    expect(naturalSize[0]).toBeCloseTo(2)
    expect(naturalSize[1]).toBeCloseTo(4)
    expect(naturalSize[2]).toBeCloseTo(6)

    const box = new THREE.Box3().setFromObject(root)
    expect(box.min.y).toBeCloseTo(0, 5)
    expect((box.min.x + box.max.x) / 2).toBeCloseTo(0, 5)
    expect((box.min.z + box.max.z) / 2).toBeCloseTo(0, 5)
  })

  it('counts triangles and detects missing textures', () => {
    const root = new THREE.Group()
    root.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial()))
    const stats = countTriangles(root)
    expect(stats.meshes).toBe(1)
    expect(stats.triangles).toBe(12)
    expect(stats.hasTextures).toBe(false)
  })
})
