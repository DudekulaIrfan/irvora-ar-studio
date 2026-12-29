import { describe, expect, it } from 'vitest'
import { appliedScale, convertUnit, effectiveSize, formatLength, metersPerUnit } from '../utils/units'
import type { Unit } from '../types'

const record = (unit: Unit, realScale = 1, scale: [number, number, number] = [1, 1, 1], natural: [number, number, number] = [1, 2, 3]) => ({
  unit,
  realScale,
  scale,
  naturalSize: natural,
})

describe('unit conversion', () => {
  it('knows every supported unit', () => {
    for (const unit of ['m', 'cm', 'mm', 'ft', 'in'] as Unit[]) {
      expect(metersPerUnit(unit)).toBeGreaterThan(0)
    }
  })

  it('converts between metric and imperial units', () => {
    expect(convertUnit(100, 'cm', 'm')).toBeCloseTo(1)
    expect(convertUnit(1, 'm', 'cm')).toBeCloseTo(100)
    expect(convertUnit(1, 'ft', 'in')).toBeCloseTo(12, 4)
    expect(convertUnit(1000, 'mm', 'm')).toBeCloseTo(1)
  })

  it('derives real-world size from source units and calibration', () => {
    // 200 source units tall in cm = 2 m
    expect(effectiveSize(record('cm', 1, [1, 1, 1], [50, 200, 50]))[1]).toBeCloseTo(2)
    // calibration doubles it to 4 m
    expect(effectiveSize(record('cm', 2, [1, 1, 1], [50, 200, 50]))[1]).toBeCloseTo(4)
    // user scale of 0.5 halves it back
    expect(effectiveSize(record('cm', 2, [0.5, 0.5, 0.5], [50, 200, 50]))[1]).toBeCloseTo(2)
  })

  it('combines unit and calibration factors', () => {
    expect(appliedScale({ unit: 'mm', realScale: 2 })).toBeCloseTo(0.002)
  })

  it('formats lengths in the requested unit', () => {
    expect(formatLength(3, 'm')).toBe('3.00 m')
    expect(formatLength(1, 'cm')).toContain('100')
  })
})
