import { UNIT_TO_METERS, type ModelRecord, type Unit, type Vec3 } from '../types'

/** Meters per one source unit for a record. */
export function metersPerUnit(unit: Unit): number {
  return UNIT_TO_METERS[unit] ?? 1
}

/** Total source-units -> meters factor (unit conversion × real-world calibration). */
export function appliedScale(record: Pick<ModelRecord, 'unit' | 'realScale'>): number {
  return metersPerUnit(record.unit) * record.realScale
}

/** Real-world size of a model in meters (unit conversion + calibration + user scale). */
export function effectiveSize(record: Pick<ModelRecord, 'unit' | 'realScale' | 'naturalSize' | 'scale'>): Vec3 {
  const k = appliedScale(record)
  return [
    record.naturalSize[0] * k * record.scale[0],
    record.naturalSize[1] * k * record.scale[1],
    record.naturalSize[2] * k * record.scale[2],
  ]
}

export function formatLength(meters: number, unit: Unit = 'm', digits = 2): string {
  const value = meters / metersPerUnit(unit)
  if (!Number.isFinite(value)) return '—'
  const abs = Math.abs(value)
  const d = abs >= 100 ? 0 : abs >= 10 ? 1 : digits
  return `${value.toFixed(d)} ${unit}`
}

/** Convert a value expressed in `from` units into `to` units. */
export function convertUnit(value: number, from: Unit, to: Unit): number {
  return (value * metersPerUnit(from)) / metersPerUnit(to)
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}
