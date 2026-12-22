import { describe, expect, it } from 'vitest'
import exercisesFile from '../../public/data/exercises.json?raw'
import { migrate } from '../store/migrate.ts'
import { lostIds } from './exerciseData.ts'
import { sanitizeRoutine } from './mergeRoutines.ts'
import { RENAMED_EXERCISES } from './renamedExercises.ts'

const OLD = 'atlas:standing-cable-chest-press'
const NEW = 'Cable_Chest_Press'
const set = { w: 20, r: 10, done: true }
const workout = (id: string, exId: string) => ({ id, d: '2026-11-01', start: 1, name: 'A', entries: [{ exId, sets: [set] }] })
const cfg = { exId: OLD, sets: 3, reps: 8, weight: 20, prog: 'double', inc: 2.5, repsMax: 12 }

describe('kimliği değişen egzersizler', () => {
  it('her yeni kimlik kütüphanede vardır, eskisi yoktur', () => {
    const ids = new Set((JSON.parse(exercisesFile) as { id: string }[]).map((e) => e.id))
    for (const [from, to] of Object.entries(RENAMED_EXERCISES)) {
      expect(ids.has(to), to).toBe(true)
      expect(ids.has(from), from).toBe(false)
    }
  })

  it('kayıtlı veri açılışta yeni kimliğe taşınır: geçmiş, devam eden seans, rutin, hedef ve kas düzeltmesi', () => {
    const fix = { primary: ['chest'], secondary: [] }
    const s = migrate({
      workouts: [workout('w1', OLD), workout('w2', NEW)],
      active: workout('w3', OLD),
      routines: [{ id: 'r', name: 'R', ex: [cfg] }],
      goals: [{ id: 'g', exId: OLD, target: 60, by: '2027-01-01', created: '2026-11-01' }],
      muscleFix: { [OLD]: fix },
    })
    expect(s.workouts.map((w) => w.entries[0].exId)).toEqual([NEW, NEW])
    expect(s.workouts[0].entries[0].sets).toEqual([set])
    expect(s.active?.entries[0].exId).toBe(NEW)
    expect(s.routines[0].ex[0].exId).toBe(NEW)
    expect(s.goals[0].exId).toBe(NEW)
    expect(s.muscleFix).toEqual({ [NEW]: fix })
    expect(migrate(s)).toEqual(s)
  })

  it('yeni kimlikte düzeltme varsa eskisi onu ezmez', () => {
    const keep = { primary: ['chest'], secondary: [] }
    const s = migrate({ muscleFix: { [NEW]: keep, [OLD]: { primary: ['triceps'], secondary: [] } } })
    expect(s.muscleFix).toEqual({ [NEW]: keep })
  })

  it('paylaşılan ya da yedekten eklenen rutin de yeni kimliği alır', () => {
    expect(sanitizeRoutine({ id: 'r', name: 'R', ex: [cfg] })?.ex[0].exId).toBe(NEW)
  })
})

describe('lostIds', () => {
  it('çözülemeyen kimliği bildirir; kütüphane, eski tablo ya da yeni ad tablosu çözüyorsa bildirmez', () => {
    const prev = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }]
    expect(lostIds(prev, [{ id: 'a' }, { id: 'x' }], [{ id: 'b' }], { c: 'x' })).toEqual(['d'])
    expect(lostIds([{ id: 'c' }], [], [], { c: 'yok' })).toEqual(['c'])
  })
})
