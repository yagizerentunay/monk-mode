import { describe, expect, it } from 'vitest'
import type { Routine, Workout } from '../store/schema.ts'
import { NEXT_IN_ROTATION as N, planFor, rotationRoutines } from './program.ts'

const routine = (id: string): Routine => ({ id, name: id.toUpperCase(), ex: [] })
const [A, B, C] = ['a', 'b', 'c'].map(routine)
const wk = (d: string, routineId?: string): Workout => ({ id: d + routineId, d, start: 0, routineId, name: 't', entries: [] })

// 21 Aralık 2026 Pazartesi. Pzt-Çar-Cum sıraya bağlı.
const TODAY = '2026-12-21'
const MWF = { 1: N, 3: N, 5: N }
const plan = (date: string, over: Partial<Parameters<typeof planFor>[0]> = {}, today = TODAY) =>
  planFor({ routines: [A, B], week: MWF, rotation: [], workouts: [], ...over }, date, today)
const names = (dates: string[], over = {}, today = TODAY) => dates.map((d) => plan(d, over, today)?.routine?.name)

describe('program: günün planı', () => {
  it('sıra A-B-A gider, sonraki hafta B-A-B olur', () => {
    expect(names(['2026-12-21', '2026-12-23', '2026-12-25', '2026-12-28', '2026-12-30', '2027-01-01'])).toEqual(['A', 'B', 'A', 'B', 'A', 'B'])
  })

  it('plansız gün undefined döner', () => {
    expect(plan('2026-12-22')).toBeUndefined()
  })

  it('bugün sıradan biri yapıldıysa bugünün planı odur, sonraki gün ilerler', () => {
    const over = { workouts: [wk(TODAY, 'a')] }
    expect(names([TODAY, '2026-12-23', '2026-12-25'], over)).toEqual(['A', 'B', 'A'])
  })

  it('bugün serbest antrenman yapmak sırayı ilerletmez', () => {
    expect(names([TODAY, '2026-12-23'], { workouts: [wk(TODAY)] })).toEqual(['A', 'B'])
  })

  it('kaçırılan gün sırayı bozmaz', () => {
    // Pazartesi A yapıldı, çarşamba kaçtı; cuma yine B.
    expect(names(['2026-12-25'], { workouts: [wk(TODAY, 'a')] }, '2026-12-24')).toEqual(['B'])
  })

  it('geçmişteki sıra gününde yapılan rutin görünür; yapılmadıysa bilinmez ama gün planlıdır', () => {
    expect(plan('2026-12-18')).toEqual({ rotates: true })
    expect(plan('2026-12-18', { workouts: [wk('2026-12-18', 'b')] })).toEqual({ rotates: true, routine: B })
  })

  it('yalnız programdaki rutinler, programdaki sırayla döner', () => {
    expect(names(['2026-12-21', '2026-12-23', '2026-12-25'], { routines: [A, B, C], rotation: ['c', 'a'] })).toEqual(['C', 'A', 'C'])
  })

  it('sabit gün kendi rutinini gösterir; sıradaysa sıra ondan sürer', () => {
    const over = { week: { ...MWF, 2: 'b' } }
    expect(plan('2026-12-22', over)).toEqual({ rotates: false, routine: B })
    // Pzt A, Sal sabit B, Çar yine A.
    expect(names(['2026-12-23'], over)).toEqual(['A'])
    // Sıra dışı sabit rutin sırayı etkilemez.
    expect(names(['2026-12-23'], { routines: [A, B, C], rotation: ['a', 'b'], week: { ...MWF, 2: 'c' } })).toEqual(['B'])
  })

  it('silinmiş rutine bağlı gün ve rutinsiz program plan sayılmaz', () => {
    expect(plan(TODAY, { week: { 1: 'yok' } })).toBeUndefined()
    expect(plan(TODAY, { routines: [] })).toBeUndefined()
  })

  it('programdaki bütün rutinler silindiyse kalanlar döner', () => {
    expect(rotationRoutines([A, B], ['yok'])).toEqual([A, B])
    expect(rotationRoutines([A, B], ['b', 'yok'])).toEqual([B])
  })
})
