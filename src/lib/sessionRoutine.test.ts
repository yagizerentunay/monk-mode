import { describe, expect, it } from 'vitest'
import type { ExCfg, Routine, SetEntry, Workout, WorkoutEntry } from '../store/schema.ts'
import { diffRoutine, routineFromWorkout } from './sessionRoutine.ts'
import { buildWorkout } from './workout.ts'

const cfg = (exId: string, over: Partial<ExCfg> = {}): ExCfg => ({ exId, sets: 3, reps: 6, weight: 50, prog: 'linear', inc: 5, repsMax: 10, ...over })
const routine = (...ex: ExCfg[]): Routine => ({ id: 'r', name: 'R', ex })
const set = (w: number, r: number, over: Partial<SetEntry> = {}): SetEntry => ({ w, r, done: true, ...over })
const done = (e: WorkoutEntry): WorkoutEntry => ({ ...e, sets: e.sets.map((s) => ({ ...s, done: true })) })
const start = (r: Routine): Workout => buildWorkout(r, [], Date.UTC(2026, 11, 22))
const ids = (r: Routine | undefined) => r?.ex.map((e) => e.exId)

describe('seanstaki değişiklikleri rutine yazma', () => {
  const r = routine(cfg('a'), cfg('b', { superset: true, warmups: 2, restSec: 120 }), cfg('c'))

  it('dokunulmamış, yarım kalmış ya da ağırlığı değişmiş seans fark üretmez', () => {
    const w = start(r)
    expect(diffRoutine(r, w)).toBeNull()
    const partial = { ...w, entries: w.entries.map((e, i) => (i === 0 ? { ...e, sets: e.sets.map((s) => ({ ...s, w: 99, r: 3, done: true })) } : e)) }
    expect(diffRoutine(r, partial)).toBeNull()
  })

  it('eklenen egzersiz yalnız yapıldıysa girer', () => {
    const w = start(r)
    const extra: WorkoutEntry = { exId: 'x', sets: [set(20, 12), set(22.5, 10)] }
    const d = diffRoutine(r, { ...w, entries: [...w.entries, extra] })
    expect(d?.changes).toEqual([{ kind: 'add', exId: 'x' }])
    expect(d?.routine.ex[3]).toMatchObject({ exId: 'x', sets: 2, weight: 22.5, reps: 10, repsMax: 14, prog: 'double' })
    const undone = { ...extra, sets: extra.sets.map((s) => ({ ...s, done: false })) }
    expect(diffRoutine(r, { ...w, entries: [...w.entries, undone] })).toBeNull()
  })

  it('değiştirilen egzersiz eskisinin yerini ve ilerleme ayarını alır; yapılmadıysa eskisi kalır', () => {
    const w = start(r)
    const swap = (isDone: boolean) => ({ ...w, entries: w.entries.map((e, i) => (i === 1 ? { ...e, exId: 'y', sets: e.sets.map((s) => ({ ...s, done: isDone })) } : e)) })
    const d = diffRoutine(r, swap(true))
    expect(d?.changes).toEqual([{ kind: 'swap', from: 'b', to: 'y' }])
    expect(ids(d?.routine)).toEqual(['a', 'y', 'c'])
    expect(d?.routine.ex[1]).toMatchObject({ reps: 6, repsMax: 10, prog: 'linear', inc: 5, restSec: 120, superset: true, warmups: 2 })
    expect(diffRoutine(r, swap(false))).toBeNull()
  })

  it('set sayısı değişir; deload haftasında sayılmaz', () => {
    const w = start(r)
    w.entries[0] = { ...w.entries[0], sets: w.entries[0].sets.slice(0, 2) }
    expect(diffRoutine(r, w)).toMatchObject({ changes: [{ kind: 'sets', exId: 'a', from: 3, to: 2 }], routine: { ex: [{ sets: 2 }, {}, {}] } })
    expect(diffRoutine(r, w, true)).toBeNull()
  })

  it('sıra değişince süperset bağı yerinde kalır', () => {
    const w = start(r)
    const [a, b, c] = w.entries
    // Uygulamadaki taşıma bağı konumda bırakır (bkz. moveEntryAt).
    const d = diffRoutine(r, { ...w, entries: [{ ...b, linked: undefined }, { ...a, linked: true }, c] })
    expect(d?.changes).toEqual([{ kind: 'order' }])
    expect(d?.routine.ex.map((e) => [e.exId, !!e.superset])).toEqual([['b', false], ['a', true], ['c', false]])
  })

  it('süperset açıp kapamak ve tek tarafa çevirmek yazılır', () => {
    const w = start(r)
    w.entries[1] = { ...w.entries[1], linked: false }
    w.entries[2] = done({ ...w.entries[2], unilateral: true })
    const d = diffRoutine(r, w)
    expect(d?.changes).toEqual([{ kind: 'superset', exId: 'b', on: false }, { kind: 'mode', exId: 'c' }])
    expect(d?.routine.ex[2].side).toBe(true)
  })

  it('seans sürerken rutine eklenen egzersiz silinmez', () => {
    const w = start(r)
    const grown = routine(r.ex[0], cfg('yeni'), ...r.ex.slice(1))
    expect(diffRoutine(grown, w)).toBeNull()
    w.entries[0] = { ...w.entries[0], sets: w.entries[0].sets.slice(1) }
    expect(ids(diffRoutine(grown, w)?.routine)).toEqual(['a', 'yeni', 'b', 'c'])
  })

  it('kaydedilen rutin aynı seansla karşılaştırılınca fark kalmaz', () => {
    const w = start(r)
    const [a, b, c] = w.entries.map(done)
    const session = { ...w, entries: [c, { ...a, sets: a.sets.slice(1) }, { ...b, exId: 'y' }, { exId: 'x', sets: [set(10, 8)] }] }
    const d = diffRoutine(r, session)
    expect(d).not.toBeNull()
    expect(diffRoutine(d!.routine, session)).toBeNull()
  })
})

describe('antrenmandan rutin', () => {
  const free = (...entries: WorkoutEntry[]): Workout => ({ id: 'w', d: '2026-12-22', start: 0, name: 'Serbest', entries })

  it('hedefler yapılan setlerden gelir; ısınma ve dropset ayrı sayılır', () => {
    const r = routineFromWorkout(
      free({ exId: 'a', linked: true, restSec: 60, sets: [set(20, 10, { warmup: true }), set(60, 8), set(62.5, 7), set(50, 12, { drop: true })] }),
      'n',
      'Yeni',
    )
    expect(r).toEqual({
      id: 'n',
      name: 'Yeni',
      ex: [{ exId: 'a', sets: 2, reps: 7, repsMax: 11, prog: 'double', inc: 2.5, weight: 62.5, side: false, warmups: 1, drops: 1, restSec: 60 }],
    })
  })

  it('süreli, mesafe ve vücut ağırlığı türleri korunur; setsiz egzersiz girmez', () => {
    const r = routineFromWorkout(
      free(
        { exId: 'plank', timed: true, bw: true, sets: [set(0, 45), set(0, 30)] },
        { exId: 'run', distance: true, sets: [set(0, 1500, { m: 5000 })] },
        { exId: 'not', sets: [], note: 'ağrı' },
      ),
      'n',
      'Yeni',
    )
    expect(r?.ex).toHaveLength(2)
    expect(r?.ex[0]).toMatchObject({ timed: true, bw: true, reps: 30, repsMax: 45, inc: 0 })
    expect(r?.ex[1]).toMatchObject({ distance: true, meters: 5000, reps: 1500, prog: 'off' })
  })

  it('yapılmış set yoksa rutin çıkmaz', () => {
    expect(routineFromWorkout(free({ exId: 'a', sets: [] }), 'n', 'Yeni')).toBeNull()
  })
})
