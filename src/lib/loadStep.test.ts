import { describe, expect, it } from 'vitest'
import { migrate } from '../store/migrate.ts'
import type { ExCfg, Routine } from '../store/schema.ts'
import { applySteps, cleanLoadSteps, stepFor } from './loadStep.ts'
import { defaultExCfg } from './routineAdd.ts'

describe('stepFor', () => {
  it('ekipmana göre varsayılan ya da kullanıcının adımı', () => {
    expect(stepFor('dumbbell', { unit: 'kg' })).toBe(2)
    expect(stepFor('e-z curl bar', { unit: 'kg', loadSteps: { barbell: 1 } })).toBe(1)
    expect(stepFor('machine', { unit: 'kg', loadSteps: { machine: 4.5 } })).toBe(4.5)
    expect(stepFor('bands', { unit: 'kg' })).toBe(2.5)
    expect(stepFor(null, { unit: 'kg' })).toBe(2.5)
    expect(stepFor('barbell', { unit: 'lb' })).toBeCloseTo(2.27, 2)
  })

  it('yeni egzersiz bu adımla gelir; süreli egzersizde artış yoktur', () => {
    expect(defaultExCfg({ id: 'a', name: 'Dumbbell Row', equipment: 'dumbbell' }, 2).inc).toBe(2)
    expect(defaultExCfg({ id: 'p', name: 'Plank', equipment: 'body only' }, 2).inc).toBe(0)
  })
})

describe('cleanLoadSteps', () => {
  it('geçersiz değerleri atar, yedekten geçerlileri korur', () => {
    expect(cleanLoadSteps({ dumbbell: 1, barbell: 0, machine: 'x', cable: 99, foo: 3 })).toEqual({ dumbbell: 1 })
    expect(cleanLoadSteps({ barbell: NaN })).toBeUndefined()
    expect(cleanLoadSteps(null)).toBeUndefined()
    expect(migrate({ settings: { loadSteps: { cable: 5 } } }).settings.loadSteps).toEqual({ cable: 5 })
  })
})

describe('applySteps', () => {
  const ex = (exId: string, over: Partial<ExCfg> = {}): ExCfg => ({ exId, sets: 3, reps: 8, repsMax: 12, weight: 0, prog: 'double', inc: 2.5, ...over })
  const eq: Record<string, string> = { db: 'dumbbell', bar: 'barbell', band: 'bands' }
  const routines: Routine[] = [
    { id: 'a', name: 'A', ex: [ex('db'), ex('bar'), ex('band')] },
    { id: 'b', name: 'B', ex: [ex('db', { inc: 0 }), ex('db', { timed: true }), ex('db', { bw: true }), ex('yok')] },
  ]

  it('yalnız farklı adımı olan ağırlıklı egzersizleri değiştirir', () => {
    const out = applySteps(routines, (id) => eq[id], { unit: 'kg' })
    expect(out.count).toBe(1)
    expect(out.routines.map((r) => r.id)).toEqual(['a'])
    expect(out.routines[0].ex.map((c) => c.inc)).toEqual([2, 2.5, 2.5])
    expect(applySteps(out.routines, (id) => eq[id], { unit: 'kg' }).count).toBe(0)
  })
})
