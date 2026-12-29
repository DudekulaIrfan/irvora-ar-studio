import { beforeEach, describe, expect, it } from 'vitest'
import { useModelStore } from '../store/modelStore'
import type { ModelAsset } from '../types'
import * as THREE from 'three'

function fakeAsset(): ModelAsset {
  return {
    object: new THREE.Group(),
    naturalSize: [1, 1, 1],
    centerOffset: [0, 0, 0],
    animations: [],
    source: 'upload',
    triangleCount: 12,
    meshCount: 1,
    hasTextures: false,
  }
}

const add = (name = 'Test') =>
  useModelStore.getState().addModel({ name, format: 'GLB', fileSize: 1000, unit: 'm', asset: fakeAsset() })

describe('model store', () => {
  beforeEach(() => useModelStore.getState().clearAll())

  it('adds a model, selects it and spawns the first one at the origin', () => {
    const record = add()
    const state = useModelStore.getState()
    expect(state.models).toHaveLength(1)
    expect(state.activeId).toBe(record.id)
    expect(record.position).toEqual([0, 0, 0])
  })

  it('spawns additional models apart from the first', () => {
    add('one')
    const second = add('two')
    expect(Math.hypot(second.position[0], second.position[2])).toBeGreaterThan(0.5)
  })

  it('duplicates with an offset and independently mutable transforms', () => {
    const first = add('chair')
    const copy = useModelStore.getState().duplicateModel(first.id)
    expect(copy).not.toBeNull()
    expect(useModelStore.getState().models).toHaveLength(2)
    useModelStore.getState().updateModel(copy!.id, { position: [5, 0, 5] })
    const original = useModelStore.getState().models.find((m) => m.id === first.id)!
    expect(original.position).toEqual([0, 0, 0])
  })

  it('undoes and redoes transform edits', () => {
    const record = add()
    useModelStore.getState().updateModel(record.id, { position: [2, 0, 0] })
    expect(useModelStore.getState().models[0].position[0]).toBe(2)
    useModelStore.getState().undo()
    expect(useModelStore.getState().models[0].position[0]).toBe(0)
    useModelStore.getState().redo()
    expect(useModelStore.getState().models[0].position[0]).toBe(2)
  })

  it('resets position, rotation, scale and calibration', () => {
    const record = add()
    useModelStore.getState().updateModel(record.id, {
      position: [1, 2, 3],
      rotation: [0.4, 0.5, 0.6],
      scale: [2, 2, 2],
      realScale: 3,
    })
    useModelStore.getState().resetTransform(record.id)
    const model = useModelStore.getState().models[0]
    expect(model.position).toEqual([1, 0, 3])
    expect(model.rotation).toEqual([0, 0, 0])
    expect(model.scale).toEqual([1, 1, 1])
    expect(model.realScale).toBe(1)
  })

  it('keeps the active model valid after deletion', () => {
    const a = add('a')
    const b = add('b')
    useModelStore.getState().removeModel(b.id)
    expect(useModelStore.getState().activeId).toBe(a.id)
    useModelStore.getState().removeModel(a.id)
    expect(useModelStore.getState().activeId).toBeNull()
    expect(useModelStore.getState().models).toHaveLength(0)
  })
})
