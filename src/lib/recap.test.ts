import { describe, expect, it } from 'vitest'
import type { SetEntry, Workout, WorkoutEntry } from '../store/schema.ts'
import { comparisonRange, firstWorkoutDay, initialOffset, periodRange, recapRecords, recapTotals, topMuscles } from './recap.ts'

const set = (w: number, r: number, extra: Partial<SetEntry> = {}): SetEntry => ({ w, r, done: true, ...extra })
let n = 0
function wk(d: string, entries: WorkoutEntry[], min: number | null = 60): Workout {
  const [y, m, day] = d.split('-').map(Number)
  const start = new Date(y, m - 1, day, 18).getTime()
  return { id: `w${n++}`, d, start, ...(min === null ? {} : { end: start + min * 60000 }), name: 'A', entries }
}
const bench = (...sets: SetEntry[]): WorkoutEntry => ({ exId: 'bench', sets })
const TUE = new Date(2026, 11, 22, 10) // Salı

describe('dönem aralıkları', () => {
  it('hafta ayardaki güne, ay takvime göre', () => {
    expect(periodRange('week', 0, TUE, 1)).toEqual({ from: '2026-12-21', to: '2026-12-27' })
    expect(periodRange('week', -1, TUE, 0)).toEqual({ from: '2026-12-13', to: '2026-12-19' })
    expect(periodRange('month', 0, TUE, 1)).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(periodRange('month', -10, TUE, 1)).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(periodRange('month', -12, TUE, 1)).toEqual({ from: '2025-12-01', to: '2025-12-31' })
  })

  it('süren dönem önceki dönemin aynı gününe kadar, biten dönem tamamıyla karşılaştırılır', () => {
    expect(comparisonRange('week', 0, TUE, 1)).toEqual({ from: '2026-12-14', to: '2026-12-15' })
    expect(comparisonRange('week', -1, TUE, 1)).toEqual({ from: '2026-12-07', to: '2026-12-13' })
    expect(comparisonRange('month', 0, TUE, 1)).toEqual({ from: '2026-11-01', to: '2026-11-22' })
    // Dönemin son günü: tam dönem.
    expect(comparisonRange('week', 0, new Date(2026, 11, 27), 1)).toEqual({ from: '2026-12-14', to: '2026-12-20' })
    // Önceki ay kısa: 30 Mart → Şubat'ın sonu.
    expect(comparisonRange('month', 0, new Date(2026, 2, 30), 1)).toEqual({ from: '2026-02-01', to: '2026-02-28' })
  })
})

describe('recapTotals', () => {
  it('aralıktaki antrenman, gün, set, hacim, süre ve mesafeyi toplar; ısınma sayılmaz', () => {
    const run: WorkoutEntry = { exId: 'run', distance: true, sets: [set(0, 1500, { m: 5000 })] }
    const t = recapTotals(
      [
        wk('2026-12-20', [bench(set(100, 5))]),
        wk('2026-12-21', [bench(set(20, 10, { warmup: true }), set(60, 5), set(60, 5, { done: false }))]),
        wk('2026-12-21', [run], null),
        wk('2026-12-27', [bench(set(50, 10))], 5),
      ],
      { from: '2026-12-21', to: '2026-12-27' },
    )
    expect(t).toEqual({ workouts: 3, days: 2, sets: 3, volume: 800, minutes: 60, timedSessions: 1, meters: 5000 })
  })
})

describe('recapRecords', () => {
  const range = { from: '2026-12-14', to: '2026-12-20' }

  it('ilk seansı saymaz, egzersiz başına en yeni rekoru verir', () => {
    const last = wk('2026-12-18', [bench(set(70, 5))])
    const all = [wk('2026-12-01', [bench(set(60, 5))]), wk('2026-12-15', [bench(set(65, 5)), { exId: 'new', sets: [set(10, 5)] }]), last]
    const r = recapRecords(all, range)
    expect(r.map((x) => [x.entry.exId, x.workout.id])).toEqual([['bench', last.id]])
    expect(recapRecords([...all].reverse(), range)).toEqual(r)
  })

  it('geçilmeyen değer ve farklı türdeki geçmiş rekor saymaz', () => {
    const plank: WorkoutEntry = { exId: 'bench', timed: true, sets: [set(0, 60)] }
    expect(recapRecords([wk('2026-12-01', [bench(set(60, 5))]), wk('2026-12-15', [bench(set(60, 5))]), wk('2026-12-16', [plank])], range)).toEqual([])
  })
})

it('topMuscles: çoktan aza, yardımcı kas yarım, aralık dışı sayılmaz', () => {
  const byId = new Map([['bench', { primaryMuscles: ['chest'], secondaryMuscles: ['triceps', 'shoulders'] }]])
  const ws = [wk('2026-12-15', [bench(set(60, 5), set(60, 5))]), wk('2026-12-01', [bench(set(60, 5))])]
  expect(topMuscles(ws, byId, { from: '2026-12-14', to: '2026-12-20' }, 2)).toEqual([
    { muscle: 'chest', sets: 2 },
    { muscle: 'shoulders', sets: 1 },
  ])
})

it('açılış dönemi ve en eski gün', () => {
  const lastWeek = [wk('2026-12-16', [bench(set(60, 5))]), wk('2026-10-01', [])]
  expect(initialOffset(lastWeek, 'week', TUE, 1)).toBe(-1)
  expect(initialOffset(lastWeek, 'month', TUE, 1)).toBe(0)
  expect(initialOffset([], 'week', TUE, 1)).toBe(0)
  expect(firstWorkoutDay(lastWeek)).toBe('2026-10-01')
  expect(firstWorkoutDay([])).toBeUndefined()
})
