import { create } from 'zustand'
import { setExerciseNames, setLanguageSetting } from '../i18n/index.ts'
import { insertWorkout } from '../lib/backdate.ts'
import { addPastBlock, closeBlock, deloadDays, editBlock, newBlock, planDeloadThisWeek } from '../lib/block.ts'
import { fingerprint, SNOOZE_DAYS } from '../lib/backupReminder.ts'
import { bodyweightOn } from '../lib/load.ts'
import { dropSet, MAX_DROPS, MAX_WARMUPS, retargetWarmups, warmupSet } from '../lib/intensity.ts'
import { MAX_SETS } from './sanitize.ts'
import { cleanMeasurement } from '../lib/measurements.ts'
import { newlyReached } from '../lib/goals.ts'
import { mergeState, totalAdded, type MergeReport } from '../lib/mergeBackup.ts'
import { mergeRoutines, type RoutineMerge } from '../lib/mergeRoutines.ts'
import { normalizeMuscleFix, type MuscleFix } from '../lib/muscleFix.ts'
import { cleanNote, NOTE_MAX } from '../lib/notes.ts'
import { moveEntryAt } from '../lib/editWorkout.ts'
import { deriveSet, toBilateral, toUnilateral, type Side } from '../lib/sets.ts'
import { distanceSets, swapEntry, toggleDistanceEntry, toggleTimedEntry } from '../lib/swap.ts'
import { NEXT_IN_ROTATION } from '../lib/program.ts'
import { DEFAULT_TIMED_SEC } from '../lib/timed.ts'
import { buildFreeWorkout, buildWorkout, dayString, finalizeSet, lastEntryFor, lastSetup, newId } from '../lib/workout.ts'
import { loadState, saveState, STORAGE_KEY, useStorageStatus } from './persist.ts'
import { createSaveScheduler } from './saveScheduler.ts'
import {
  defaultState,
  type BodyweightEntry,
  type CustomExercise,
  type ExCfg,
  type MeasurementEntry,
  type PastBlock,
  type Routine,
  type SetEntry,
  type Settings,
  type SideSet,
  type State,
  type StrengthGoal,
  type TrainingBlock,
  type Workout,
} from './schema.ts'

export { STORAGE_KEY }

function load(): State {
  try {
    return loadState(localStorage)
  } catch {
    return defaultState()
  }
}

function save(state: State): void {
  try {
    saveState(localStorage, state)
  } catch {
    // localStorage'a erişim bile yok (gizli mod, kapalı depolama): uyarı gösterilir.
    useStorageStatus.setState({ saveFailed: true })
  }
}

export interface Actions {
  setSettings(patch: Partial<Settings>): void
  saveRoutine(routine: Routine): void
  deleteRoutine(id: string): void
  /**
   * Silinen rutini eski sırasına koyar (silme geri alma, bkz. undoDelete.ts) ve silmenin temizlediği
   * hafta günlerini (gün -> rutin kimliği) geri verir; o arada başka rutine atanmış günlere dokunmaz.
   * Aynı kimlikli rutin varsa hiçbir şey yapmaz.
   */
  restoreRoutine(routine: Routine, index: number, days: number[], rotationIndex?: number): void
  /** Günü bir rutine, sıraya (`NEXT_IN_ROTATION`) ya da dinlenmeye (null) bağlar. */
  assignDay(day: number, routineId: string | null): void
  /**
   * Programı kurar: `days` günlerinde `rotation` sırasındaki rutinler dönüşümlü yapılır. Seçilmeyen günlerin
   * sabit rutinleri yerinde kalır; daha önce sıraya bağlı olup artık seçilmeyen günler dinlenme olur.
   */
  setProgram(days: readonly number[], rotation: readonly string[]): void
  /** Programın önceki hâlini geri koyar (geri alma). */
  restoreProgram(program: Pick<State, 'week' | 'rotation'>): void
  startWorkout(routineId: string): void
  /** Rutinsiz boş bir antrenman başlatır; egzersizler `addExerciseToActive` ile eklenir. Aktif seans varsa dokunmaz. */
  startFreeWorkout(): void
  updateSet(entry: number, set: number, patch: Partial<SetEntry>): void
  updateSide(entry: number, set: number, side: Side, patch: Partial<SideSet>): void
  toggleUnilateral(entry: number): void
  /** Henüz set tamamlanmamış egzersizi süreli ↔ tekrarlı çevirir (bkz. lib/swap.ts toggleTimedEntry). */
  toggleTimed(entry: number): void
  /** Henüz set tamamlanmamış egzersizi mesafe (mesafe + süre) ↔ tekrarlı çevirir (bkz. lib/swap.ts toggleDistanceEntry). */
  toggleDistance(entry: number): void
  toggleSuperset(entry: number): void
  /** Egzersiz / antrenman notu; yazarken ham metin saklanır, kayıtta kırpılır (finishWorkout). */
  setEntryNote(entry: number, text: string): void
  setWorkoutNote(text: string): void
  addSet(entry: number): void
  addWarmup(entry: number): void
  addDrop(entry: number, set: number): void
  removeSet(entry: number, set: number): void
  /**
   * Seansa egzersiz ekler. `cfg.timed` verilmezse egzersizin son seansı süreliyse süreli başlar (set sayısı,
   * süre ve ek yük o seanstan gelir); hiç yapılmadıysa tekrarlı başlar, "Süreli" düğmesiyle çevrilir. Mesafe
   * için de aynı kural geçerlidir (`cfg.distance`; son seans mesafeyse mesafe, mesafe ve süre oradan gelir).
   */
  addExerciseToActive(exId: string, cfg?: Partial<ExCfg>): void
  /**
   * Aktif antrenmanda henüz hiç set tamamlanmamış (done/partial yok) bir egzersizi `exId` ile değiştirir;
   * aksi hâlde hiçbir şey yapmaz. Yalnız bu seansı etkiler (rutin değişmez). `side`: yeni egzersiz tek
   * taraflı mı (arayüz adından belirler, bkz. isUnilateralName); verilmezse bilateral. `bw`: yeni egzersiz
   * vücut ağırlığı egzersizi mi (arayüz ekipmandan belirler, bkz. isBodyOnly); verilmezse mutlak yük.
   * `timed`: yeni egzersiz süreli mi; verilmezse egzersizin son seansına bakılır (süreliyse süreli).
   * `distance`: yeni egzersiz mesafe egzersizi mi; verilmezse yine son seansına bakılır.
   */
  swapExercise(entry: number, exId: string, side?: boolean, bw?: boolean, timed?: boolean, distance?: boolean, inc?: number): void
  /** Aktif antrenmandaki egzersizi bir adım yukarı/aşağı taşır (bkz. moveEntryAt); rutin değişmez. */
  moveEntry(entry: number, dir: -1 | 1): void
  finishWorkout(): Workout | null
  discardWorkout(): void
  /** Atılan aktif antrenmanı geri koyar; o arada başka bir antrenman başladıysa dokunmaz. */
  restoreActive(workout: Workout): void
  deleteWorkout(id: string): void
  /** Kaydedilmiş bir antrenmanı (kimliğiyle) düzeltilmiş hâliyle değiştirir; sıra ve tarih korunur. */
  updateWorkout(updated: Workout): void
  /** Geçmiş bir güne girilen antrenmanı (d, start) sırasında ekler; aynı kimlik varsa dokunmaz. */
  addWorkout(workout: Workout): void
  importWorkouts(workouts: Workout[], customEx: CustomExercise[]): void
  /** Yedek dosyasındaki rutinleri mevcut verinin üstüne ekler (bkz. lib/mergeRoutines.ts). */
  addRoutinesFrom(incoming: { routines: unknown; customEx: unknown }): RoutineMerge
  /** Başka cihazın yedeğini hiçbir şey silmeden birleştirir (bkz. lib/mergeBackup.ts); yeni bir şey yoksa state değişmez. */
  mergeFrom(incoming: State): MergeReport
  logBodyweight(entry: BodyweightEntry): void
  /** Günün ölçülerini kaydeder; aynı gündeki kaydın yerine geçer. Geçerli ölçüsü yoksa yok sayılır (bkz. lib/measurements.ts). */
  logMeasurement(entry: MeasurementEntry): void
  addCustomExercise(ex: Omit<CustomExercise, 'id'>): string
  /** Egzersizin kaslarını düzeltir (en az bir geçerli birincil kas yoksa yok sayılır, bkz. lib/muscleFix.ts). */
  setMuscleFix(exId: string, fix: MuscleFix): void
  /** Düzeltmeyi kaldırır; egzersiz kütüphanedeki kaslarına döner. */
  clearMuscleFix(exId: string): void
  /** Hedefi ekler ya da aynı kimlikliyi değiştirir (sıra korunur). */
  saveGoal(goal: StrengthGoal): void
  deleteGoal(id: string): void
  /** Silinen hedefi eski sırasına koyar (silme geri alma); aynı kimlik varsa dokunmaz. */
  restoreGoal(goal: StrengthGoal, index: number): void
  /**
   * Geçmişe göre ulaşılmış ama henüz işaretlenmemiş hedeflere ulaşma gününü yazar ve yalnız bu çağrıda
   * işaretlenenleri döner: kutlama bir kez gösterilsin diye.
   */
  settleGoals(): StrengthGoal[]
  /** Yeni antrenman bloğu başlatır (bkz. lib/block.ts); süren blok varsa dokunmaz. */
  startBlock(start: string, weeks: number, deload?: number): void
  /** Süren bloğun başlangıcını, hafta sayısını ya da deload haftasını değiştirir. */
  editBlock(patch: Partial<Pick<TrainingBlock, 'start' | 'weeks' | 'deload'>>): void
  /** Süren bloğu bitirir ya da iptal eder ve kısa geçmişe taşır; `end` bitiş günüdür (YYYY-MM-DD). */
  endBlock(outcome: PastBlock['outcome'], end: string): void
  /**
   * Deload'u bu haftaya planlar (bkz. lib/block.ts planDeloadThisWeek); henüz başlamamış blok varsa
   * hiçbir şey yapmaz. Deload önerisinin susturma süresine (`deloadSnoozedUntil`) dokunmaz.
   */
  planDeloadThisWeek(today: Date): void
  replaceAll(state: State): void
  /** Şu anki verinin yedeklendiğini işaretler (yedek indirilince ya da yedekten yüklenince). */
  markBackedUp(now: number): void
  snoozeBackup(now: number): void
}

export type Store = State & Actions

type Setter = (fn: (s: Store) => Partial<Store>) => void

function withActive(set: Setter, fn: (w: Workout) => Workout): void {
  set((s) => (s.active ? { active: fn(s.active) } : {}))
}

export const useStore = create<Store>((set, get) => ({
  ...load(),

  setSettings: (patch) => set((s) => ({ settings: { ...s.settings, ...patch } })),

  saveRoutine: (routine) =>
    set((s) => {
      const exists = s.routines.some((r) => r.id === routine.id)
      return {
        routines: exists
          ? s.routines.map((r) => (r.id === routine.id ? routine : r))
          : [...s.routines, routine],
      }
    }),

  deleteRoutine: (id) =>
    set((s) => ({
      routines: s.routines.filter((r) => r.id !== id),
      week: Object.fromEntries(Object.entries(s.week).filter(([, rid]) => rid !== id)),
      rotation: s.rotation.filter((rid) => rid !== id),
    })),

  restoreRoutine: (routine, index, days, rotationIndex = -1) =>
    set((s) => {
      if (s.routines.some((r) => r.id === routine.id)) return {}
      const routines = [...s.routines]
      routines.splice(Math.min(Math.max(index, 0), routines.length), 0, routine)
      const week = { ...s.week }
      for (const day of days) if (week[day] === undefined) week[day] = routine.id
      if (rotationIndex < 0) return { routines, week }
      const rotation = [...s.rotation]
      rotation.splice(Math.min(rotationIndex, rotation.length), 0, routine.id)
      return { routines, week, rotation }
    }),

  assignDay: (day, routineId) =>
    set((s) => {
      const week = { ...s.week }
      if (routineId) week[day] = routineId
      else delete week[day]
      return { week }
    }),

  setProgram: (days, rotation) =>
    set((s) => {
      const week = Object.fromEntries(Object.entries(s.week).filter(([, id]) => id !== NEXT_IN_ROTATION)) as State['week']
      for (const day of days) week[day] = NEXT_IN_ROTATION
      return { week, rotation: [...rotation] }
    }),

  restoreProgram: ({ week, rotation }) => set(() => ({ week, rotation })),

  startWorkout: (routineId) => {
    const s = get()
    const routine = s.routines.find((r) => r.id === routineId)
    if (!routine || s.active) return
    set(() => ({ active: buildWorkout(routine, s.workouts, Date.now(), s.bodyweight, { rule: s.settings.progressionRule, isDeload: deloadDays(s) }) }))
  },

  startFreeWorkout: () => {
    if (get().active) return
    set(() => ({ active: buildFreeWorkout(Date.now()) }))
  },

  updateSet: (entry, setIdx, patch) =>
    withActive(set, (w) => ({
      ...w,
      entries: w.entries.map((e, i) => {
        if (i !== entry) return e
        let sets = e.sets.map((x, j) => (j === setIdx ? deriveSet({ ...x, ...patch }) : x))
        // İlk çalışma setinin ağırlığı değişince otomatik ısınmalar yeni rampaya çekilir.
        const first = e.sets.findIndex((s) => !s.warmup && !s.drop)
        if (patch.w !== undefined && setIdx === first) sets = retargetWarmups(sets, e.sets[first].w, patch.w, e.bw ? e.bwKg : undefined)
        return { ...e, sets }
      }),
    })),

  updateSide: (entry, setIdx, side, patch) =>
    withActive(set, (w) => ({
      ...w,
      entries: w.entries.map((e, i) =>
        i !== entry
          ? e
          : {
              ...e,
              sets: e.sets.map((x, j) =>
                j !== setIdx || !x.sides
                  ? x
                  : deriveSet({ ...x, sides: { ...x.sides, [side]: { ...x.sides[side], ...patch } } }),
              ),
            },
      ),
    })),

  toggleUnilateral: (entry) =>
    withActive(set, (w) => ({
      ...w,
      entries: w.entries.map((e, i) =>
        // Mesafe setinde sol/sağ yoktur.
        i !== entry || e.distance
          ? e
          : e.unilateral
            ? { ...e, unilateral: false, sets: toBilateral(e.sets) }
            : { ...e, unilateral: true, sets: toUnilateral(e.sets) },
      ),
    })),

  toggleTimed: (entry) =>
    withActive(set, (w) => ({
      ...w,
      entries: w.entries.map((e, i) => (i === entry && !e.distance ? toggleTimedEntry(e, get().workouts) : e)),
    })),

  toggleDistance: (entry) =>
    withActive(set, (w) => ({
      ...w,
      entries: w.entries.map((e, i) => (i === entry ? toggleDistanceEntry(e, get().workouts) : e)),
    })),

  toggleSuperset: (entry) =>
    withActive(set, (w) => ({
      ...w,
      // İlk egzersiz bağlanacak öncekine sahip değildir.
      entries: w.entries.map((e, i) => (i !== entry || i === 0 ? e : { ...e, linked: !e.linked })),
    })),

  setEntryNote: (entry, text) =>
    withActive(set, (w) => ({
      ...w,
      entries: w.entries.map((e, i) => (i === entry ? { ...e, note: text.slice(0, NOTE_MAX) } : e)),
    })),

  setWorkoutNote: (text) => withActive(set, (w) => ({ ...w, note: text.slice(0, NOTE_MAX) })),

  addSet: (entry) =>
    withActive(set, (w) => ({
      ...w,
      entries: w.entries.map((e, i) => {
        // Yükleyici bir egzersizde MAX_SETS'ten fazla seti atar; arayüz o sınırı aşırmaz.
        if (i !== entry || e.sets.length >= MAX_SETS) return e
        // Yeni set, son asıl çalışma setini örnek alır (ısınma ve dropsetlerin hafif ağırlığını değil).
        const last = [...e.sets].reverse().find((s) => !s.warmup && !s.drop)
        const base: SetEntry = { w: last?.w ?? 0, r: last?.r ?? 0, ...(last?.m !== undefined ? { m: last.m } : {}), done: false }
        // Yeni set, son setin tekrar hedeflerini her iki tarafa da taşır; tamamlanma sıfırlanır.
        const next: SetEntry = last?.sides
          ? deriveSet({ ...base, sides: { L: { r: last.sides.L.r, done: false }, R: { r: last.sides.R.r, done: false } } })
          : base
        return { ...e, sets: [...e.sets, next] }
      }),
    })),

  addWarmup: (entry) =>
    withActive(set, (w) => ({
      ...w,
      entries: w.entries.map((e, i) => {
        if (i !== entry) return e
        const k = e.sets.filter((s) => s.warmup).length
        // Süreli ve mesafe egzersizinde ısınma rampası yoktur (tekrar yok).
        if (k >= MAX_WARMUPS || e.timed || e.distance) return e
        // Rampa, ilk çalışma setinin ağırlığından hesaplanır; yeni ısınma mevcut ısınmaların ardına girer.
        const work = e.sets.find((s) => !s.warmup && !s.drop)
        const sets = [...e.sets]
        sets.splice(k, 0, warmupSet(work?.w ?? 0, k, e.bw ? e.bwKg : undefined))
        return { ...e, sets }
      }),
    })),

  addDrop: (entry, setIdx) =>
    withActive(set, (w) => ({
      ...w,
      entries: w.entries.map((e, i) => {
        if (i !== entry || e.distance || !e.sets[setIdx] || e.sets[setIdx].warmup) return e
        // Zincir: aynı setin ardındaki dropların sonuna eklenir ve sonuncusundan hesaplanır.
        let at = setIdx + 1
        while (e.sets[at]?.drop) at++
        if (at - setIdx - 1 >= MAX_DROPS) return e
        const sets = [...e.sets]
        sets.splice(at, 0, dropSet(e.sets[at - 1], e.bw ? e.bwKg : undefined))
        return { ...e, sets }
      }),
    })),

  removeSet: (entry, setIdx) =>
    withActive(set, (w) => ({
      ...w,
      entries: w.entries.map((e, i) =>
        i !== entry ? e : { ...e, sets: e.sets.filter((_, j) => j !== setIdx) },
      ),
    })),

  addExerciseToActive: (exId, cfg) =>
    withActive(set, (w) => ({
      ...w,
      entries: [
        ...w.entries,
        (() => {
          // Plan verilmediyse egzersizin son seansındaki set sayısı, ağırlık ve tekrarla başlar.
          const lastKind = lastEntryFor(get().workouts, exId)
          const distance = cfg?.distance ?? (!cfg?.timed && !!lastKind?.distance)
          if (distance) return { exId, distance: true, sets: distanceSets(get().workouts, exId, cfg?.sets) }
          const timed = cfg?.timed ?? !!lastKind?.timed
          const prior = lastSetup(get().workouts, exId, !!cfg?.bw, timed)
          const sets = Array.from({ length: cfg?.sets ?? prior?.sets ?? 3 }, () => ({
            w: cfg?.weight ?? prior?.w ?? 0,
            r: cfg?.reps ?? prior?.r ?? (timed ? DEFAULT_TIMED_SEC : 8),
            done: false,
          }))
          const bwKg = cfg?.bw ? bodyweightOn(get().bodyweight, w.d) : undefined
          const load = {
            ...(cfg?.bw ? { bw: true, ...(bwKg !== undefined ? { bwKg } : {}) } : {}),
            ...(timed ? { timed: true } : {}),
          }
          return cfg?.side ? { exId, ...load, unilateral: true, sets: toUnilateral(sets) } : { exId, ...load, sets }
        })(),
      ],
    })),

  swapExercise: (entry, exId, side = false, bw = false, timed, distance, inc) =>
    set((s) => {
      const e = s.active?.entries[entry]
      if (!s.active || !e || e.exId === exId) return {}
      const swapped = swapEntry(e, exId, side, s.workouts, {
        bw,
        timed: timed ?? !!lastEntryFor(s.workouts, exId)?.timed,
        distance: distance ?? (!timed && !!lastEntryFor(s.workouts, exId)?.distance),
        bwKg: bw ? bodyweightOn(s.bodyweight, s.active.d) : undefined,
        rule: s.settings.progressionRule,
        isDeload: deloadDays(s),
        day: s.active.d,
        inc,
      })
      if (!swapped) return {}
      return { active: { ...s.active, entries: s.active.entries.map((x, i) => (i === entry ? swapped : x)) } }
    }),

  moveEntry: (entry, dir) => withActive(set, (w) => moveEntryAt(w, entry, dir)),

  finishWorkout: () => {
    const { active } = get()
    if (!active) return null
    // Tamamlanan setler (ve tek tarafı yapılmış yarım setler) kaydedilir; yalnız ısınması yapılmış egzersiz kayda girmez.
    const mapped = active.entries.map((e) => {
      const { note: _raw, ...rest } = e
      const note = cleanNote(e.note)
      return { ...rest, sets: e.sets.flatMap((x) => finalizeSet(x) ?? []), ...(note ? { note } : {}) }
    })
    // Hiç set yapılmadıysa antrenman kaydedilmez (yalnız not da yetmez). Antrenman kaydedilirken,
    // setsiz kalan ama notu olan egzersiz de tutulur: "ağrı yüzünden yapmadım" bilgisi değerlidir.
    if (!mapped.some((e) => e.sets.some((x) => !x.warmup))) {
      set(() => ({ active: null }))
      return null
    }
    const entries = mapped.filter((e) => e.sets.some((x) => !x.warmup) || e.note)
    const { note: _rawNote, ...base } = active
    const note = cleanNote(active.note)
    const finished: Workout = { ...base, entries, end: Date.now(), d: active.d || dayString(), ...(note ? { note } : {}) }
    set((s) => ({ workouts: [...s.workouts, finished], active: null }))
    return finished
  },

  discardWorkout: () => set(() => ({ active: null })),

  restoreActive: (workout) => set((s) => (s.active ? {} : { active: workout })),

  deleteWorkout: (id) => set((s) => ({ workouts: s.workouts.filter((w) => w.id !== id) })),

  addWorkout: (workout) => set((s) => ({ workouts: insertWorkout(s.workouts, workout) })),

  updateWorkout: (updated) =>
    set((s) => ({ workouts: s.workouts.map((w) => (w.id === updated.id ? updated : w)) })),

  importWorkouts: (incoming, customEx) =>
    set((s) => {
      // Aynı başlangıç + ad zaten varsa eklenmez; liste eskiden yeniye sıralı kalır (bkz. lastEntryFor).
      const have = new Set(s.workouts.map((w) => `${w.start}|${w.name}`))
      const fresh = incoming.filter((w) => !have.has(`${w.start}|${w.name}`))
      const ids = new Set(s.customEx.map((c) => c.id))
      return {
        workouts: [...s.workouts, ...fresh].sort((a, b) => a.d.localeCompare(b.d) || a.start - b.start),
        customEx: [...s.customEx, ...customEx.filter((c) => !ids.has(c.id))],
      }
    }),

  addRoutinesFrom: (incoming) => {
    const merged = mergeRoutines(get(), incoming)
    if (merged.added > 0) set(() => ({ routines: merged.routines, customEx: merged.customEx }))
    return merged
  },

  mergeFrom: (incoming) => {
    const { state, report } = mergeState(snapshot(get()), incoming)
    if (totalAdded(report) > 0) {
      set(() => ({
        workouts: state.workouts,
        routines: state.routines,
        bodyweight: state.bodyweight,
        measurements: state.measurements,
        customEx: state.customEx,
        muscleFix: state.muscleFix,
        goals: state.goals,
      }))
    }
    return report
  },

  logBodyweight: (entry) =>
    set((s) => ({
      bodyweight: [...s.bodyweight.filter((b) => b.d !== entry.d), entry].sort((a, b) =>
        a.d.localeCompare(b.d),
      ),
    })),

  logMeasurement: (entry) => {
    const clean = cleanMeasurement(entry)
    if (!clean) return
    set((s) => ({
      measurements: [...s.measurements.filter((m) => m.d !== clean.d), clean].sort((a, b) => a.d.localeCompare(b.d)),
    }))
  },

  addCustomExercise: (ex) => {
    const id = `custom-${newId()}`
    set((s) => ({ customEx: [...s.customEx, { ...ex, id }] }))
    return id
  },

  setMuscleFix: (exId, raw) =>
    set((s) => {
      const fix = normalizeMuscleFix(raw)
      return fix ? { muscleFix: { ...s.muscleFix, [exId]: fix } } : {}
    }),

  clearMuscleFix: (exId) =>
    set((s) => {
      if (!Object.hasOwn(s.muscleFix, exId)) return {}
      return { muscleFix: Object.fromEntries(Object.entries(s.muscleFix).filter(([id]) => id !== exId)) }
    }),

  saveGoal: (goal) =>
    set((s) => ({
      goals: s.goals.some((g) => g.id === goal.id) ? s.goals.map((g) => (g.id === goal.id ? goal : g)) : [...s.goals, goal],
    })),

  deleteGoal: (id) => set((s) => ({ goals: s.goals.filter((g) => g.id !== id) })),

  restoreGoal: (goal, index) =>
    set((s) => {
      if (s.goals.some((g) => g.id === goal.id)) return {}
      const goals = [...s.goals]
      goals.splice(Math.min(Math.max(index, 0), goals.length), 0, goal)
      return { goals }
    }),

  settleGoals: () => {
    const { goals, workouts } = get()
    const reached = new Map(newlyReached(goals, workouts).map((r) => [r.id, r.d]))
    if (reached.size === 0) return []
    const next = goals.map((g) => (reached.has(g.id) ? { ...g, done: reached.get(g.id) } : g))
    set(() => ({ goals: next }))
    return next.filter((g) => reached.has(g.id))
  },

  startBlock: (start, weeks, deload) =>
    set((s) => (s.block ? {} : { block: newBlock(newId(), start, weeks, deload) })),

  editBlock: (patch) => set((s) => (s.block ? { block: editBlock(s.block, patch) } : {})),

  endBlock: (outcome, end) =>
    set((s) =>
      s.block ? { block: null, pastBlocks: addPastBlock(s.pastBlocks, closeBlock(s.block, end, outcome)) } : {},
    ),

  planDeloadThisWeek: (today) =>
    set((s) => {
      const plan = planDeloadThisWeek(s.block, today, s.settings.weekStart, newId())
      if (!plan) return {}
      return { block: plan.block, ...(plan.closed ? { pastBlocks: addPastBlock(s.pastBlocks, plan.closed) } : {}) }
    }),

  replaceAll: (state) => set(() => ({ ...state })),

  markBackedUp: (now) =>
    set((s) => ({
      settings: { ...s.settings, lastBackupAt: now, lastBackupHash: fingerprint(s), backupSnoozedUntil: undefined },
    })),

  snoozeBackup: (now) =>
    set((s) => ({ settings: { ...s.settings, backupSnoozedUntil: now + SNOOZE_DAYS * 24 * 60 * 60 * 1000 } })),
}))

/** Yalnızca veri alanlarını (eylemler hariç) seçer. */
export function snapshot(s: Store): State {
  return {
    version: s.version,
    settings: s.settings,
    routines: s.routines,
    week: s.week,
    workouts: s.workouts,
    active: s.active,
    bodyweight: s.bodyweight,
    measurements: s.measurements,
    customEx: s.customEx,
    muscleFix: s.muscleFix,
    goals: s.goals,
    block: s.block,
    pastBlocks: s.pastBlocks,
    rotation: s.rotation,
  }
}

/** Kayıt en fazla yarım saniyede bir yapılır; ayrıntı ve ölçüm: saveScheduler.ts. */
const SAVE_EVERY_MS = 500
const saver = createSaveScheduler(() => save(snapshot(useStore.getState())), SAVE_EVERY_MS)

/** Bekleyen kaydı hemen yazar (sayfa gizlenir/kapanırken ve gerektiğinde dışarıdan). */
export const flushSave = (): void => saver.flush()

useStore.subscribe(() => saver.notify())

// Arayüz dili ayardan gelir: açılışta ve ayar (ya da yedekten yükleme) değiştikçe i18n modülüne bildirilir.
setLanguageSetting(useStore.getState().settings.language)
setExerciseNames(useStore.getState().settings.exerciseNames)
useStore.subscribe((s, prev) => {
  if (s.settings.language !== prev.settings.language) setLanguageSetting(s.settings.language)
  setExerciseNames(s.settings.exerciseNames)
})

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  // Telefonda uygulama arka plana atılıp sistemce kapatılabilir: gizlenirken bekleyen kayıt yazılsın.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushSave()
  })
  window.addEventListener('pagehide', flushSave)
}
