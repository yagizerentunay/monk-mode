import { beforeEach, describe, expect, it } from 'vitest'
import { defaultState } from './schema.ts'
import { fingerprint } from '../lib/backupReminder.ts'
import { dayString, doneSetCount } from '../lib/workout.ts'
import { snapshot, useStore } from './useStore.ts'

const routine = {
  id: 'r1',
  name: 'Push',
  ex: [{ exId: 'bench', sets: 2, reps: 5, weight: 60, prog: 'linear' as const, inc: 2.5, repsMax: 8 }],
}

beforeEach(() => {
  useStore.getState().replaceAll(defaultState())
})

describe('store akışı', () => {
  it('rutin kaydedip güne atar, silinince atamayı kaldırır', () => {
    const s = useStore.getState()
    s.saveRoutine(routine)
    s.assignDay(1, 'r1')
    expect(useStore.getState().week[1]).toBe('r1')
    useStore.getState().deleteRoutine('r1')
    expect(useStore.getState().week[1]).toBeUndefined()
    expect(useStore.getState().routines).toHaveLength(0)
  })

  it('seansı başlatır, set işaretler ve bitirince geçmişe yazar', () => {
    const s = useStore.getState()
    s.saveRoutine(routine)
    s.startWorkout('r1')
    expect(useStore.getState().active?.entries[0].sets).toHaveLength(2)
    useStore.getState().updateSet(0, 0, { done: true, r: 5 })
    const finished = useStore.getState().finishWorkout()
    expect(finished?.entries[0].sets).toHaveLength(1)
    expect(useStore.getState().active).toBeNull()
    expect(useStore.getState().workouts).toHaveLength(1)
  })

  it('hiç set tamamlanmadıysa kayıt oluşturmaz', () => {
    const s = useStore.getState()
    s.saveRoutine(routine)
    s.startWorkout('r1')
    expect(useStore.getState().finishWorkout()).toBeNull()
    expect(useStore.getState().workouts).toHaveLength(0)
  })

  it('aktif seans varken ikinci seans başlatmaz', () => {
    const s = useStore.getState()
    s.saveRoutine(routine)
    s.startWorkout('r1')
    const id = useStore.getState().active?.id
    useStore.getState().startWorkout('r1')
    expect(useStore.getState().active?.id).toBe(id)
  })

  it('aynı güne ikinci tartıyı eskinin yerine yazar', () => {
    const s = useStore.getState()
    s.logBodyweight({ d: '2026-10-08', w: 80 })
    useStore.getState().logBodyweight({ d: '2026-10-08', w: 79.5 })
    expect(useStore.getState().bodyweight).toEqual([{ d: '2026-10-08', w: 79.5 }])
  })

  it('tek taraflı setin tarafları ayrı işaretlenir; ikisi bitince set tamamlanır', () => {
    const s = useStore.getState()
    s.saveRoutine({ ...routine, ex: [{ ...routine.ex[0], side: true }] })
    s.startWorkout('r1')
    expect(useStore.getState().active?.entries[0].unilateral).toBe(true)

    useStore.getState().updateSide(0, 0, 'L', { done: true, r: 6 })
    let set0 = useStore.getState().active!.entries[0].sets[0]
    expect(set0.done).toBe(false)
    expect(set0.r).toBe(5) // R hâlâ hedef 5, zayıf taraf

    useStore.getState().updateSide(0, 0, 'R', { done: true, r: 4 })
    set0 = useStore.getState().active!.entries[0].sets[0]
    expect(set0.done).toBe(true)
    expect(set0.r).toBe(4)
    expect(set0.sides).toEqual({ L: { r: 6, done: true }, R: { r: 4, done: true } })
  })

  it('yalnız bir tarafı biten set tamamlanmış sayılmaz, yarım set olarak kaydedilir', () => {
    const s = useStore.getState()
    s.saveRoutine({ ...routine, ex: [{ ...routine.ex[0], side: true }] })
    s.startWorkout('r1')
    useStore.getState().updateSide(0, 0, 'L', { done: true })
    const finished = useStore.getState().finishWorkout()
    expect(finished?.entries[0].sets[0]).toMatchObject({ partial: true, done: false })
    expect(doneSetCount(finished!).done).toBe(0)
  })

  it('egzersizi tek taraflıya çevirip geri alır, durumu korur', () => {
    const s = useStore.getState()
    s.saveRoutine(routine)
    s.startWorkout('r1')
    useStore.getState().updateSet(0, 0, { done: true, r: 7 })
    useStore.getState().toggleUnilateral(0)
    let e = useStore.getState().active!.entries[0]
    expect(e.unilateral).toBe(true)
    expect(e.sets[0].sides).toEqual({ L: { r: 7, done: true }, R: { r: 7, done: true } })

    useStore.getState().toggleUnilateral(0)
    e = useStore.getState().active!.entries[0]
    expect(e.unilateral).toBe(false)
    expect(e.sets[0].sides).toBeUndefined()
    expect(e.sets[0]).toMatchObject({ r: 7, done: true })
  })

  it('yeni set, son setin sol/sağ hedeflerini taşır ve tamamlanmamış başlar', () => {
    const s = useStore.getState()
    s.saveRoutine({ ...routine, ex: [{ ...routine.ex[0], side: true }] })
    s.startWorkout('r1')
    useStore.getState().updateSide(0, 1, 'L', { r: 9, done: true })
    useStore.getState().updateSide(0, 1, 'R', { r: 7, done: true })
    useStore.getState().addSet(0)
    const added = useStore.getState().active!.entries[0].sets[2]
    expect(added.sides).toEqual({ L: { r: 9, done: false }, R: { r: 7, done: false } })
    expect(added.done).toBe(false)
  })

  it('seansa sonradan eklenen egzersiz tek taraflı olabilir', () => {
    const s = useStore.getState()
    s.saveRoutine(routine)
    s.startWorkout('r1')
    useStore.getState().addExerciseToActive('lunge', { side: true, sets: 2, reps: 10 })
    const e = useStore.getState().active!.entries[1]
    expect(e.unilateral).toBe(true)
    expect(e.sets).toHaveLength(2)
    expect(e.sets[0].sides?.L.r).toBe(10)
  })

  it('ısınma seti çalışma ağırlığından hesaplanır ve ısınma bloğunun sonuna girer', () => {
    const s = useStore.getState()
    s.saveRoutine({ ...routine, ex: [{ ...routine.ex[0], weight: 100 }] })
    s.startWorkout('r1')
    useStore.getState().addWarmup(0)
    useStore.getState().addWarmup(0)
    const sets = useStore.getState().active!.entries[0].sets
    expect(sets.map((x) => [x.warmup ?? false, x.w])).toEqual([[true, 40], [true, 60], [false, 100], [false, 100]])
  })

  it('ısınma sayısını sınırlar', () => {
    const s = useStore.getState()
    s.saveRoutine({ ...routine, ex: [{ ...routine.ex[0], weight: 100 }] })
    s.startWorkout('r1')
    for (let i = 0; i < 8; i++) useStore.getState().addWarmup(0)
    expect(useStore.getState().active!.entries[0].sets.filter((x) => x.warmup)).toHaveLength(4)
  })

  it('dropset ilgili setin hemen ardına girer ve zincirlenir', () => {
    const s = useStore.getState()
    s.saveRoutine({ ...routine, ex: [{ ...routine.ex[0], weight: 100 }] })
    s.startWorkout('r1')
    useStore.getState().addDrop(0, 0)
    useStore.getState().addDrop(0, 0)
    const sets = useStore.getState().active!.entries[0].sets
    expect(sets.map((x) => [x.drop ?? false, x.w])).toEqual([[false, 100], [true, 80], [true, 65], [false, 100]])
  })

  it('dropset zincirini 3 ile sınırlar ve ısınmaya drop eklemez', () => {
    const s = useStore.getState()
    s.saveRoutine({ ...routine, ex: [{ ...routine.ex[0], weight: 100, warmups: 1 }] })
    s.startWorkout('r1')
    useStore.getState().addDrop(0, 0) // ısınma seti: yok sayılır
    expect(useStore.getState().active!.entries[0].sets.some((x) => x.drop)).toBe(false)
    for (let i = 0; i < 6; i++) useStore.getState().addDrop(0, 1)
    expect(useStore.getState().active!.entries[0].sets.filter((x) => x.drop)).toHaveLength(3)
  })

  it('yeni set son dropun değil son çalışma setinin ağırlığını alır', () => {
    const s = useStore.getState()
    s.saveRoutine({ ...routine, ex: [{ ...routine.ex[0], weight: 100, drops: 1 }] })
    s.startWorkout('r1')
    useStore.getState().addSet(0)
    const sets = useStore.getState().active!.entries[0].sets
    expect(sets[sets.length - 1]).toMatchObject({ w: 100, done: false })
    expect(sets[sets.length - 1].drop).toBeUndefined()
  })

  it('yalnız ısınması yapılmış egzersiz kayda girmez; tamamlanmamış ısınma kaydedilmez', () => {
    const s = useStore.getState()
    s.saveRoutine({ ...routine, ex: [{ ...routine.ex[0], weight: 100, warmups: 2 }] })
    s.startWorkout('r1')
    useStore.getState().updateSet(0, 0, { done: true })
    expect(useStore.getState().finishWorkout()).toBeNull()

    useStore.getState().startWorkout('r1')
    useStore.getState().updateSet(0, 0, { done: true })
    useStore.getState().updateSet(0, 2, { done: true }) // ilk çalışma seti
    const finished = useStore.getState().finishWorkout()
    expect(finished?.entries[0].sets.map((x) => !!x.warmup)).toEqual([true, false])
  })

  it('snapshot eylemleri içermez', () => {
    expect(Object.keys(snapshot(useStore.getState())).sort()).toEqual(Object.keys(defaultState()).sort())
  })
})

describe('serbest antrenman', () => {
  it('rutinsiz başlar, egzersiz eklenip bitirilince geçmişe yazılır', () => {
    useStore.getState().startFreeWorkout()
    const active = useStore.getState().active
    expect(active?.routineId).toBeUndefined()
    expect(active?.entries).toHaveLength(0)

    useStore.getState().addExerciseToActive('squat')
    expect(useStore.getState().active?.entries[0].sets).toEqual([
      { w: 0, r: 8, done: false },
      { w: 0, r: 8, done: false },
      { w: 0, r: 8, done: false },
    ])
    useStore.getState().updateSet(0, 0, { w: 100, r: 5, done: true })
    const finished = useStore.getState().finishWorkout()
    expect(finished?.routineId).toBeUndefined()
    expect(finished?.entries[0].sets).toEqual([{ w: 100, r: 5, done: true }])
    expect(useStore.getState().workouts).toHaveLength(1)
  })

  it('aktif seans varken ikinci seans başlatmaz', () => {
    const s = useStore.getState()
    s.saveRoutine(routine)
    s.startWorkout('r1')
    const id = useStore.getState().active?.id
    useStore.getState().startFreeWorkout()
    expect(useStore.getState().active?.id).toBe(id)
  })

  it('egzersizi hiç yapılmadıysa kaydetmez', () => {
    useStore.getState().startFreeWorkout()
    useStore.getState().addExerciseToActive('squat')
    expect(useStore.getState().finishWorkout()).toBeNull()
    expect(useStore.getState().workouts).toHaveLength(0)
    expect(useStore.getState().active).toBeNull()
  })
})

describe('sonradan eklenen egzersizin başlangıç değeri', () => {
  const historyWorkout = {
    id: 'h1',
    d: '2026-10-01',
    start: 1,
    name: 'Eski',
    entries: [
      {
        exId: 'bench',
        sets: [
          { w: 20, r: 8, done: true, warmup: true },
          { w: 70, r: 6, done: true },
          { w: 70, r: 5, done: true },
        ],
      },
    ],
  }

  it('son seansın set sayısı, ağırlığı ve tekrarıyla gelir', () => {
    useStore.getState().importWorkouts([historyWorkout], [])
    useStore.getState().startFreeWorkout()
    useStore.getState().addExerciseToActive('bench')
    expect(useStore.getState().active?.entries[0].sets).toEqual([
      { w: 70, r: 5, done: false },
      { w: 70, r: 5, done: false },
    ])
  })

  it('açıkça verilen plan geçmişin önüne geçer', () => {
    useStore.getState().importWorkouts([historyWorkout], [])
    useStore.getState().startFreeWorkout()
    useStore.getState().addExerciseToActive('bench', { sets: 4, weight: 40, reps: 10 })
    expect(useStore.getState().active?.entries[0].sets).toEqual(
      Array.from({ length: 4 }, () => ({ w: 40, r: 10, done: false })),
    )
  })

  it('geçmişi olmayan egzersiz eski varsayılanla (3×8, 0 kg) başlar', () => {
    useStore.getState().importWorkouts([historyWorkout], [])
    useStore.getState().startFreeWorkout()
    useStore.getState().addExerciseToActive('curl')
    expect(useStore.getState().active?.entries[0].sets).toHaveLength(3)
    expect(useStore.getState().active?.entries[0].sets[0]).toEqual({ w: 0, r: 8, done: false })
  })
})

describe('set sınırı', () => {
  it('bir egzersize yükleyicinin kabul ettiğinden fazla set eklenmez', () => {
    useStore.getState().startFreeWorkout()
    useStore.getState().addExerciseToActive('squat', { sets: 98 })
    for (let i = 0; i < 10; i++) useStore.getState().addSet(0)
    expect(useStore.getState().active?.entries[0].sets).toHaveLength(100)
  })
})

describe('süperset', () => {
  const two = {
    ...routine,
    ex: [routine.ex[0], { ...routine.ex[0], exId: 'row' }],
  }

  it('seansta ikinci egzersizi öncekiyle bağlar ve çözer', () => {
    const s = useStore.getState()
    s.saveRoutine(two)
    s.startWorkout('r1')
    useStore.getState().toggleSuperset(1)
    expect(useStore.getState().active!.entries[1].linked).toBe(true)
    useStore.getState().toggleSuperset(1)
    expect(useStore.getState().active!.entries[1].linked).toBe(false)
  })

  it('ilk egzersizi bağlamaz', () => {
    const s = useStore.getState()
    s.saveRoutine(two)
    s.startWorkout('r1')
    useStore.getState().toggleSuperset(0)
    expect(useStore.getState().active!.entries[0].linked).toBeUndefined()
  })

  it('bağ, kaydedilen antrenmanda korunur', () => {
    const s = useStore.getState()
    s.saveRoutine({ ...two, ex: [two.ex[0], { ...two.ex[1], superset: true }] })
    s.startWorkout('r1')
    useStore.getState().updateSet(0, 0, { done: true })
    useStore.getState().updateSet(1, 0, { done: true })
    const finished = useStore.getState().finishWorkout()
    expect(finished?.entries.map((e) => !!e.linked)).toEqual([false, true])
  })
})

describe('içe aktarma', () => {
  const wk = (id: string, d: string, start: number) => ({
    id,
    d,
    start,
    name: 'Üst',
    entries: [{ exId: 'bench', sets: [{ w: 60, r: 5, done: true }] }],
  })

  it('antrenmanları tarih sırasıyla birleştirir ve özel egzersizi ekler', () => {
    const s = useStore.getState()
    s.importWorkouts([wk('b', '2026-10-05', 5)], [])
    useStore.getState().importWorkouts(
      [wk('a', '2026-10-01', 1), wk('c', '2026-10-09', 9)],
      [{ id: 'custom-x', name: 'X', primaryMuscles: [], equipment: '' }],
    )
    expect(useStore.getState().workouts.map((w) => w.id)).toEqual(['a', 'b', 'c'])
    expect(useStore.getState().customEx.map((c) => c.id)).toEqual(['custom-x'])
  })

  it('aynı başlangıç ve adlı antrenmanı ikinci kez eklemez', () => {
    const s = useStore.getState()
    s.importWorkouts([wk('a', '2026-10-01', 1)], [])
    useStore.getState().importWorkouts([wk('a2', '2026-10-01', 1)], [])
    expect(useStore.getState().workouts).toHaveLength(1)
  })

  it('aynı kimlikli özel egzersizi çoğaltmaz', () => {
    const custom = { id: 'custom-x', name: 'X', primaryMuscles: [], equipment: '' }
    useStore.getState().importWorkouts([], [custom])
    useStore.getState().importWorkouts([], [custom])
    expect(useStore.getState().customEx).toHaveLength(1)
  })
})

describe('ısınmayı çalışma ağırlığına bağlama', () => {
  const start = (weight: number) => {
    const s = useStore.getState()
    s.saveRoutine({ ...routine, ex: [{ ...routine.ex[0], weight, warmups: 2 }] })
    s.startWorkout('r1')
    return () => useStore.getState().active!.entries[0].sets
  }

  it('ilk çalışma setinin ağırlığı değişince yapılmamış otomatik ısınmalar güncellenir', () => {
    const sets = start(100)
    expect(sets().slice(0, 2).map((x) => x.w)).toEqual([40, 60])
    useStore.getState().updateSet(0, 2, { w: 60 })
    expect(sets().slice(0, 2).map((x) => x.w)).toEqual([25, 35])
  })

  it('ikinci çalışma setinin ağırlığı değişince ısınmaya dokunmaz', () => {
    const sets = start(100)
    useStore.getState().updateSet(0, 3, { w: 60 })
    expect(sets().slice(0, 2).map((x) => x.w)).toEqual([40, 60])
  })

  it('elle değiştirilmiş ısınmayı korur', () => {
    const sets = start(100)
    useStore.getState().updateSet(0, 1, { w: 55 })
    useStore.getState().updateSet(0, 2, { w: 60 })
    expect(sets().slice(0, 2).map((x) => x.w)).toEqual([25, 55])
  })
})

describe('antrenman ve egzersiz notları', () => {
  const start = () => {
    const s = useStore.getState()
    s.saveRoutine({ ...routine, ex: [routine.ex[0], { ...routine.ex[0], exId: 'row' }] })
    s.startWorkout('r1')
  }

  it('yazarken ham metni saklar, kayıtta kırpar ve boş notu atar', () => {
    start()
    useStore.getState().setEntryNote(0, '  sol omuz ')
    expect(useStore.getState().active!.entries[0].note).toBe('  sol omuz ')
    useStore.getState().setEntryNote(1, '   ')
    useStore.getState().setWorkoutNote(' enerji düşüktü ')
    useStore.getState().updateSet(0, 0, { done: true })
    const f = useStore.getState().finishWorkout()!
    expect(f.entries[0].note).toBe('sol omuz')
    expect(f.note).toBe('enerji düşüktü')
    expect(Object.keys(f.entries[1] ?? {})).not.toContain('note')
  })

  it('seti yapılmayan ama notu olan egzersizi, antrenman kaydediliyorsa tutar', () => {
    start()
    useStore.getState().updateSet(0, 0, { done: true })
    useStore.getState().setEntryNote(1, 'omzum ağrıdığı için yapmadım')
    const f = useStore.getState().finishWorkout()!
    expect(f.entries.map((e) => e.exId)).toEqual(['bench', 'row'])
    expect(f.entries[1]).toMatchObject({ sets: [], note: 'omzum ağrıdığı için yapmadım' })
  })

  it('hiç set yapılmadıysa yalnız notla antrenman kaydetmez', () => {
    start()
    useStore.getState().setEntryNote(0, 'not')
    useStore.getState().setWorkoutNote('not')
    expect(useStore.getState().finishWorkout()).toBeNull()
    expect(useStore.getState().workouts).toHaveLength(0)
  })

  it('notu uzunluk sınırında keser', () => {
    start()
    useStore.getState().setWorkoutNote('a'.repeat(900))
    expect(useStore.getState().active!.note).toHaveLength(500)
  })
})

describe('geçmiş güne antrenman ekleme', () => {
  const mk = (id: string, d: string) => ({
    id,
    d,
    start: Date.parse(d),
    name: 't',
    entries: [{ exId: 'bench', sets: [{ w: 60, r: 5, done: true }] }],
  })

  it('antrenmanı tarih sırasında araya ekler', () => {
    useStore.getState().importWorkouts([mk('a', '2026-10-01'), mk('c', '2026-10-09')], [])
    useStore.getState().addWorkout(mk('b', '2026-10-05'))
    expect(useStore.getState().workouts.map((w) => w.id)).toEqual(['a', 'b', 'c'])
  })

  it('aynı kimliği ikinci kez eklemez', () => {
    useStore.getState().addWorkout(mk('a', '2026-10-01'))
    useStore.getState().addWorkout(mk('a', '2026-10-02'))
    expect(useStore.getState().workouts).toHaveLength(1)
  })
})

describe('kaydedilmiş antrenmanı güncelleme', () => {
  const mk = (id: string, d: string, w: number) => ({
    id,
    d,
    start: Date.parse(d),
    name: 't',
    entries: [{ exId: 'bench', sets: [{ w, r: 5, done: true }] }],
  })

  it('kimliği eşleşen antrenmanı değiştirir; sırayı ve diğerlerini korur', () => {
    useStore.getState().importWorkouts([mk('a', '2026-10-01', 60), mk('b', '2026-10-02', 70), mk('c', '2026-10-03', 80)], [])
    useStore.getState().updateWorkout(mk('b', '2026-10-02', 72.5))
    const ws = useStore.getState().workouts
    expect(ws.map((w) => w.id)).toEqual(['a', 'b', 'c'])
    expect(ws[1].entries[0].sets[0].w).toBe(72.5)
    expect(ws[0].entries[0].sets[0].w).toBe(60)
  })

  it('olmayan kimlikte hiçbir şey eklemez', () => {
    useStore.getState().importWorkouts([mk('a', '2026-10-01', 60)], [])
    useStore.getState().updateWorkout(mk('zzz', '2026-10-09', 1))
    expect(useStore.getState().workouts).toHaveLength(1)
  })

  it('düzeltme sonraki seansın ilerleme önerisini değiştirir (türetilmiş veri)', () => {
    // Yakın tarih: uzun ara kuralı (bkz. lib/progression.ts) devreye girmesin.
    const day = dayString(new Date(Date.now() - 3 * 86_400_000))
    const s = useStore.getState()
    s.setSettings({ progressionRule: 'fast' })
    s.saveRoutine({ ...routine, ex: [{ ...routine.ex[0], reps: 5, prog: 'linear' as const, inc: 2.5 }] })
    s.importWorkouts([{ ...mk('a', day, 60), routineId: 'r1', entries: [{ exId: 'bench', sets: [{ w: 60, r: 5, done: true }, { w: 60, r: 5, done: true }] }] }], [])
    useStore.getState().startWorkout('r1')
    expect(useStore.getState().active!.entries[0].sets[0].w).toBe(62.5)
    useStore.getState().discardWorkout()
    // Yanlış girilmiş 60 kg gerçekte 40 kg'mış: düzeltince öneri de değişir.
    useStore.getState().updateWorkout({ ...mk('a', day, 40), routineId: 'r1', entries: [{ exId: 'bench', sets: [{ w: 40, r: 5, done: true }, { w: 40, r: 5, done: true }] }] })
    useStore.getState().startWorkout('r1')
    expect(useStore.getState().active!.entries[0].sets[0].w).toBe(42.5)
  })
})

describe('yedekten rutin ekleme', () => {
  const incoming = {
    routines: [{ id: 'a', name: 'A Günü', ex: [{ exId: 'bench', sets: 3, reps: 8, weight: 20, prog: 'double', inc: 2.5, repsMax: 12 }] }],
    customEx: [],
  }

  it('rutini ekler; antrenmanlara, ayarlara ve programa dokunmaz', () => {
    useStore.getState().saveRoutine(routine)
    useStore.getState().assignDay(1, 'r1')
    useStore.getState().importWorkouts([{ id: 'w', d: '2026-10-01', start: 1, name: 't', entries: [] }], [])
    useStore.getState().setSettings({ unit: 'lb' })
    const m = useStore.getState().addRoutinesFrom(incoming)
    const s = useStore.getState()
    expect(m.added).toBe(1)
    expect(s.routines.map((r) => r.id)).toEqual(['r1', 'a'])
    expect(s.workouts).toHaveLength(1)
    expect(s.week[1]).toBe('r1')
    expect(s.settings.unit).toBe('lb')
  })

  it('aynı dosyayı ikinci kez eklemek çoğaltmaz', () => {
    useStore.getState().addRoutinesFrom(incoming)
    const again = useStore.getState().addRoutinesFrom(incoming)
    expect(again).toMatchObject({ added: 0, skipped: 1 })
    expect(useStore.getState().routines).toHaveLength(1)
  })
})

describe('yedek işaretleme', () => {
  const wk = { id: 'w', d: '2026-10-01', start: 1, name: 't', entries: [] }

  it('yedeklendi işareti zamanı ve veri parmak izini kaydeder, ertelemeyi siler', () => {
    useStore.getState().importWorkouts([wk], [])
    useStore.getState().snoozeBackup(1000)
    expect(useStore.getState().settings.backupSnoozedUntil).toBe(1000 + 3 * 24 * 60 * 60 * 1000)
    useStore.getState().markBackedUp(5000)
    const s = useStore.getState().settings
    expect(s.lastBackupAt).toBe(5000)
    expect(s.lastBackupHash).toBe(fingerprint(useStore.getState()))
    expect(s.backupSnoozedUntil).toBeUndefined()
  })

  it('yedekten sonra veri değişince parmak izi uyuşmaz', () => {
    useStore.getState().importWorkouts([wk], [])
    useStore.getState().markBackedUp(5000)
    useStore.getState().logBodyweight({ d: '2026-10-02', w: 80 })
    expect(useStore.getState().settings.lastBackupHash).not.toBe(fingerprint(useStore.getState()))
  })
})

describe('yarım tek taraflı set', () => {
  it('antrenman bitince bir tarafı yapılmış seti yarım set olarak kaydeder', () => {
    const s = useStore.getState()
    s.saveRoutine({ ...routine, ex: [{ ...routine.ex[0], sets: 2, weight: 20, side: true }] })
    s.startWorkout('r1')
    useStore.getState().updateSide(0, 0, 'L', { done: true })
    useStore.getState().updateSide(0, 1, 'L', { done: true })
    useStore.getState().updateSide(0, 1, 'R', { done: true })
    const finished = useStore.getState().finishWorkout()
    expect(finished?.entries[0].sets).toHaveLength(2)
    expect(finished?.entries[0].sets[0]).toMatchObject({ partial: true, done: false })
    expect(finished?.entries[0].sets[1]).toMatchObject({ done: true })
    expect(finished?.entries[0].sets[1].partial).toBeUndefined()
  })

  it('yalnız yarım seti olan egzersiz kayda girer, hiçbir şey yapılmadıysa girmez', () => {
    const s = useStore.getState()
    s.saveRoutine({ ...routine, ex: [{ ...routine.ex[0], sets: 1, weight: 20, side: true }] })
    s.startWorkout('r1')
    expect(useStore.getState().finishWorkout()).toBeNull()
    useStore.getState().startWorkout('r1')
    useStore.getState().updateSide(0, 0, 'R', { done: true })
    expect(useStore.getState().finishWorkout()?.entries).toHaveLength(1)
  })
})

describe('egzersiz değiştirme', () => {
  const rt = {
    id: 'r1',
    name: 'Push',
    ex: [
      { exId: 'bench', sets: 3, reps: 5, weight: 60, prog: 'linear' as const, inc: 2.5, repsMax: 8, warmups: 1 },
      { exId: 'row', sets: 2, reps: 8, weight: 40, prog: 'linear' as const, inc: 2.5, repsMax: 8, superset: true },
    ],
  }

  it('hiç set tamamlanmamış egzersizi değiştirir; rutin, not ve süperset bağı korunur', () => {
    const s = useStore.getState()
    s.saveRoutine(rt)
    s.startWorkout('r1')
    useStore.getState().setEntryNote(1, 'diz ağrısı')
    useStore.getState().swapExercise(1, 'cable-row')
    const e = useStore.getState().active!.entries[1]
    expect(e.exId).toBe('cable-row')
    expect(e.note).toBeUndefined()
    expect(e.linked).toBe(true)
    expect(e.sets).toHaveLength(2)
    expect(e.sets.every((x) => x.w === 40 && x.r === 8 && !x.done)).toBe(true)
    expect(useStore.getState().routines[0].ex[1].exId).toBe('row')
    expect(useStore.getState().active!.entries[0].exId).toBe('bench')
  })

  it('ısınmayı yeni çalışma ağırlığından yeniden kurar; sayıyı korur', () => {
    const s = useStore.getState()
    s.saveRoutine(rt)
    s.startWorkout('r1')
    s.addExerciseToActive('x')
    useStore.getState().swapExercise(0, 'db-press')
    const sets = useStore.getState().active!.entries[0].sets
    expect(sets.filter((x) => x.warmup)).toHaveLength(1)
    expect(sets.filter((x) => !x.warmup)).toHaveLength(3)
    // Geçmişi olmayan egzersizde mevcut çalışma ağırlığı (60) korunur; ısınma ondan türetilir, daha hafiftir.
    expect(sets.filter((x) => !x.warmup).every((x) => x.w === 60)).toBe(true)
    const warm = sets.find((x) => x.warmup)!
    expect(warm.w).toBeGreaterThan(0)
    expect(warm.w).toBeLessThan(60)
  })

  it('yeni egzersizin geçmişinden hedef alır', () => {
    const s = useStore.getState()
    s.saveRoutine(rt)
    s.startWorkout('r1')
    useStore.getState().updateSet(1, 0, { w: 50, r: 8, done: true })
    useStore.getState().updateSet(1, 1, { w: 50, r: 8, done: true })
    useStore.getState().finishWorkout()
    useStore.getState().startWorkout('r1')
    useStore.getState().swapExercise(0, 'row')
    const work = useStore.getState().active!.entries[0].sets.filter((x) => !x.warmup)
    expect(work).toHaveLength(3)
    expect(work.every((x) => x.w === 50 && x.r === 8)).toBe(true)
  })

  it('tek taraflı adı için sol/sağ setler kurar, geri dönüşte bilateral yapar', () => {
    const s = useStore.getState()
    s.saveRoutine(rt)
    s.startWorkout('r1')
    useStore.getState().swapExercise(1, 'lunge', true)
    let e = useStore.getState().active!.entries[1]
    expect(e.unilateral).toBe(true)
    expect(e.sets.every((x) => !!x.sides)).toBe(true)
    useStore.getState().swapExercise(1, 'row', false)
    e = useStore.getState().active!.entries[1]
    expect(e.unilateral).toBeUndefined()
    expect(e.sets.every((x) => !x.sides)).toBe(true)
  })

  it('tamamlanmış ya da yarım set varsa hiçbir şey yapmaz', () => {
    const s = useStore.getState()
    s.saveRoutine(rt)
    s.startWorkout('r1')
    useStore.getState().updateSet(1, 0, { done: true })
    const before = useStore.getState().active
    useStore.getState().swapExercise(1, 'cable-row')
    expect(useStore.getState().active).toBe(before)

    useStore.getState().discardWorkout()
    useStore.getState().startWorkout('r1')
    useStore.getState().toggleUnilateral(1)
    useStore.getState().updateSide(1, 0, 'L', { done: true, r: 5 })
    const mid = useStore.getState().active
    useStore.getState().swapExercise(1, 'db-press')
    expect(useStore.getState().active).toBe(mid)
  })

  it('antrenman yoksa, geçersiz sıra ya da aynı egzersizde dokunmaz', () => {
    useStore.getState().swapExercise(0, 'x')
    expect(useStore.getState().active).toBeNull()
    const s = useStore.getState()
    s.saveRoutine(rt)
    s.startWorkout('r1')
    const before = useStore.getState().active
    useStore.getState().swapExercise(5, 'x')
    useStore.getState().swapExercise(0, 'bench')
    expect(useStore.getState().active).toBe(before)
  })
})

describe('yedekle birleştirme', () => {
  const w = (id: string, d: string, start: number) => ({
    id,
    d,
    start,
    name: 'Push',
    entries: [{ exId: 'bench', sets: [{ w: 60, r: 5, done: true }] }],
  })

  it('yeni kayıtları tek güncellemede ekler; ayar, program ve aktif antrenmana dokunmaz', () => {
    useStore.getState().setSettings({ unit: 'lb' })
    useStore.getState().addWorkout(w('a', '2026-10-02', 2))
    const incoming = {
      ...defaultState(),
      settings: { ...defaultState().settings, unit: 'kg' as const },
      workouts: [w('b', '2026-10-01', 1), w('a', '2026-10-02', 2)],
      bodyweight: [{ d: '2026-10-01', w: 80 }],
    }
    let updates = 0
    const unsub = useStore.subscribe(() => updates++)
    const report = useStore.getState().mergeFrom(incoming)
    unsub()
    const s = useStore.getState()
    expect(updates).toBe(1)
    expect(report.workouts).toEqual({ added: 1, identical: 1, conflicting: 0 })
    expect(s.workouts.map((x) => x.id)).toEqual(['b', 'a'])
    expect(s.bodyweight).toEqual([{ d: '2026-10-01', w: 80 }])
    expect(s.settings.unit).toBe('lb')
  })

  it('aynı yedeği ikinci kez birleştirmek state\'i değiştirmez', () => {
    const incoming = { ...defaultState(), workouts: [w('b', '2026-10-01', 1)] }
    useStore.getState().mergeFrom(incoming)
    const before = snapshot(useStore.getState())
    let updates = 0
    const unsub = useStore.subscribe(() => updates++)
    const again = useStore.getState().mergeFrom(incoming)
    unsub()
    expect(updates).toBe(0)
    expect(again.workouts.added).toBe(0)
    expect(snapshot(useStore.getState())).toEqual(before)
  })
})

describe('seansta egzersiz taşıma', () => {
  const cfg = (exId: string, superset?: boolean) => ({
    exId, sets: 2, reps: 5, weight: 60, prog: 'off' as const, inc: 2.5, repsMax: 8, ...(superset ? { superset } : {}),
  })
  const start = () => {
    const s = useStore.getState()
    s.saveRoutine({ id: 'r1', name: 'Push', ex: [cfg('a'), cfg('b', true), cfg('c')] })
    s.startWorkout('r1')
  }

  it('aktif seanstaki sırayı değiştirir; rutin ve tamamlanan setler korunur', () => {
    start()
    useStore.getState().updateSet(0, 0, { done: true, r: 5 })
    useStore.getState().moveEntry(0, 1)
    const { active, routines } = useStore.getState()
    expect(active?.entries.map((e) => e.exId)).toEqual(['b', 'a', 'c'])
    expect(active?.entries[1].sets[0].done).toBe(true)
    expect(active?.entries.map((e) => !!e.linked)).toEqual([false, true, false])
    expect(routines[0].ex.map((e) => e.exId)).toEqual(['a', 'b', 'c'])
  })

  it('"sıradaki set" taşınan egzersize göre yeniden belirlenir', () => {
    start()
    useStore.getState().updateSet(0, 0, { done: true, r: 5 })
    useStore.getState().updateSet(0, 1, { done: true, r: 5 })
    const next = () => useStore.getState().active!.entries.findIndex((e) => e.sets.some((x) => !x.done))
    expect(next()).toBe(1)
    useStore.getState().moveEntry(1, -1)
    expect(next()).toBe(0)
    expect(useStore.getState().active?.entries[0].exId).toBe('b')
  })

  it('uçta ve aktif seans yokken bir şey yapmaz', () => {
    useStore.getState().moveEntry(0, 1)
    expect(useStore.getState().active).toBeNull()
    start()
    const before = useStore.getState().active
    useStore.getState().moveEntry(0, -1)
    expect(useStore.getState().active?.entries).toEqual(before?.entries)
  })
})

describe('antrenman bloğu', () => {
  it('başlatır, düzenler, bitirir; süren blok varken ikincisini başlatmaz', () => {
    const s = useStore.getState()
    s.startBlock('2026-10-05', 5)
    const first = useStore.getState().block
    expect(first).toMatchObject({ start: '2026-10-05', weeks: 5, deload: 5 })
    useStore.getState().startBlock('2026-11-02', 4)
    expect(useStore.getState().block).toBe(first)
    useStore.getState().editBlock({ weeks: 6 })
    expect(useStore.getState().block).toMatchObject({ weeks: 6, deload: 6 })
    useStore.getState().endBlock('done', '2026-11-15')
    expect(useStore.getState().block).toBeNull()
    expect(useStore.getState().pastBlocks).toEqual([{ ...first, weeks: 6, deload: 6, end: '2026-11-15', outcome: 'done' }])
    expect(snapshot(useStore.getState()).pastBlocks).toHaveLength(1)
  })

  it('iptal edilen blok da geçmişe "cancelled" olarak geçer', () => {
    useStore.getState().startBlock('2026-10-05', 4)
    useStore.getState().endBlock('cancelled', '2026-10-08')
    expect(useStore.getState().pastBlocks[0]).toMatchObject({ outcome: 'cancelled', end: '2026-10-08' })
  })

  it("deload'u bu haftaya planlar ve deload susturmasına dokunmaz", () => {
    useStore.getState().setSettings({ deloadSnoozedUntil: 123 })
    useStore.getState().startBlock('2026-10-05', 5)
    useStore.getState().planDeloadThisWeek(new Date(2026, 9, 21))
    expect(useStore.getState().block).toMatchObject({ deload: 3 })
    expect(useStore.getState().settings.deloadSnoozedUntil).toBe(123)
    expect(snapshot(useStore.getState()).block).toMatchObject({ deload: 3 })
  })
})
