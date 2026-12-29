import { describe, expect, it } from 'vitest'
import { SAMPLE_MODELS } from '../services/sampleModels'
import { formatOfFile } from '../services/modelLoader'

describe('sample library', () => {
  it('only ships loadable formats with unique ids', () => {
    const ids = new Set(SAMPLE_MODELS.map((s) => s.id))
    expect(ids.size).toBe(SAMPLE_MODELS.length)
    for (const sample of SAMPLE_MODELS) {
      expect(formatOfFile(sample.url)).not.toBeNull()
      expect(sample.url.startsWith('/models/')).toBe(true)
      expect(sample.realHeight).toBeGreaterThan(0)
    }
  })

  it('ships at least one model with a USDZ companion for iOS Quick Look', () => {
    expect(SAMPLE_MODELS.some((s) => Boolean(s.usdzUrl))).toBe(true)
  })

  it('rejects unsupported formats', () => {
    expect(formatOfFile('model.blend')).toBeNull()
    expect(formatOfFile('model.glb')).toBe('GLB')
    expect(formatOfFile('MODEL.OBJ')).toBe('OBJ')
  })
})
