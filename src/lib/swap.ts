import type { SetEntry, Workout, WorkoutEntry } from '../store/schema.ts'
import { exName, type Exercise } from './exercises.ts'
import { dropSet, warmupSet } from './intensity.ts'
import { toUnilateral } from './sets.ts'
import { DEFAULT_DISTANCE_M, DEFAULT_DISTANCE_SEC, DEFAULT_DISTANCE_SETS } from './distance.ts'
import { DEFAULT_TIMED_SEC } from './timed.ts'
import { dayString, lastSetup, planFromHistory, type PlanOptions } from './workout.ts'

/** Değiştir listesinde en fazla gösterilen alternatif sayısı. */
export const MAX_ALTERNATIVES = 30

/**
 * `current` yerine yapılabilecek egzersizler: ilk birincil kas aynı olmalı. Sıra: aynı ekipman önce,
 * sonra daha önce yapılmış olanlar (`usedIds`), sonra ada göre. Kendisi ve `excludeIds` (antrenmanda
 * zaten olanlar) listede yer almaz.
 */
export function alternativesFor(
  current: Exercise,
  all: Exercise[],
  excludeIds: Set<string>,
  usedIds: Set<string> = new Set(),
  limit: number = MAX_ALTERNATIVES,
): Exercise[] {
  const muscle = current.primaryMuscles[0]
  if (!muscle) return []
  const rank = (e: Exercise) => (e.equipment === current.equipment ? 0 : 2) + (usedIds.has(e.id) ? 0 : 1)
  return all
    .filter((e) => e.id !== current.id && !excludeIds.has(e.id) && e.primaryMuscles[0] === muscle)
    .sort((a, b) => rank(a) - rank(b) || exName(a).localeCompare(exName(b)))
    .slice(0, Math.max(0, limit))
}

/**
 * Egzersizde tamamlanmış ya da yarım kalmış herhangi bir set var mı? Varsa değiştirilemez. Tek taraflı
 * sette yalnız bir tarafın işaretlenmesi de iş sayılır (`partial` bayrağı ancak seans bitince konur).
 */
export function hasCompletedWork(entry: WorkoutEntry): boolean {
  return entry.sets.some((s) => s.done || s.partial || s.sides?.L.done || s.sides?.R.done)
}

/**
 * Henüz çalışılmamış bir egzersizi süreli ↔ tekrarlı çevirir; yapılmışsa girdi aynen döner. Hedefler yeni
 * türün son seansındaki en kısa değerden (`history`), yoksa 30 sn / 8 tekrardan başlar; süreliye geçerken
 * ısınma satırları düşer (bkz. lib/timed.ts). Ağırlıklar ve diğer bayraklar korunur.
 */
export function toggleTimedEntry(entry: WorkoutEntry, history: Workout[] = []): WorkoutEntry {
  if (hasCompletedWork(entry)) return entry
  const timed = !entry.timed
  const r = lastSetup(history, entry.exId, !!entry.bw, timed)?.r ?? (timed ? DEFAULT_TIMED_SEC : 8)
  const sets = (timed ? entry.sets.filter((s) => !s.warmup) : entry.sets).map((s): SetEntry =>
    s.sides ? { ...s, r, sides: { L: { ...s.sides.L, r }, R: { ...s.sides.R, r } } } : { ...s, r },
  )
  const { timed: _timed, ...rest } = entry
  return timed ? { ...rest, timed: true, sets } : { ...rest, sets }
}

/**
 * Mesafe egzersizinin yapılmamış setleri: `count` set, mesafe ve süre son mesafe seansından (`history`), yoksa
 * 5 km / 30 dk. Ağırlık 0'dır; ısınma, drop ve tek taraf yoktur (bkz. lib/distance.ts).
 */
export function distanceSets(history: Workout[], exId: string, count?: number): SetEntry[] {
  const prior = lastSetup(history, exId, false, false, true)
  const m = prior?.m ?? DEFAULT_DISTANCE_M
  const r = prior?.r ?? DEFAULT_DISTANCE_SEC
  return Array.from({ length: Math.max(1, count ?? prior?.sets ?? DEFAULT_DISTANCE_SETS) }, () => ({ w: 0, r, m, done: false }))
}

/**
 * Henüz çalışılmamış bir egzersizi mesafe ↔ tekrarlı çevirir; yapılmışsa girdi aynen döner. Mesafeye geçerken
 * çalışma seti sayısı korunur (en az 1), ısınma/drop ve tek taraf düşer, süreli ve vücut ağırlığı bayrakları
 * kalkar; hedefler son mesafe seansından (`history`) ya da 5 km / 30 dk'dan gelir. Geri dönüşte setler 0 kg ×
 * son tekrar (yoksa 8) olur.
 */
export function toggleDistanceEntry(entry: WorkoutEntry, history: Workout[] = []): WorkoutEntry {
  if (hasCompletedWork(entry)) return entry
  const { distance: _d, timed: _t, unilateral: _u, bw: _bw, bwKg: _bwKg, ...rest } = entry
  if (!entry.distance) {
    const work = entry.sets.filter((s) => !s.warmup && !s.drop).length
    return { ...rest, distance: true, sets: distanceSets(history, entry.exId, work) }
  }
  const prior = lastSetup(history, entry.exId, false)
  const r = prior?.r ?? 8
  return { ...rest, sets: entry.sets.map((): SetEntry => ({ w: prior?.w ?? 0, r, done: false })) }
}

/**
 * Henüz çalışılmamış bir egzersiz satırının yerine `exId` koyar; yapılmışsa null döner.
 *
 * - Çalışma seti sayısı korunur. Ağırlık/tekrar hedefi yeni egzersizin kendi geçmişinden (çift ilerleme,
 *   hedef tekrar = mevcut hedef) gelir; geçmişi yoksa mevcut ilk çalışma setinin ağırlığı ve tekrarı
 *   korunur (kullanıcı başlangıç noktası olarak eskisini görür ve düzeltir; 0 kg'dan başlatmaktan iyidir).
 * - Satırın yapısı (ısınma / çalışma / drop sırası ve sayıları) korunur; ısınmalar yeni çalışma
 *   ağırlığından, dropsetler önceki setin %80'inden yeniden hesaplanır. Tek tek elle yazılmış hedefler
 *   yenisinde ortak hedefe döner.
 * - Not silinir (eski egzersize aitti), süperset bağı (`linked`) korunur, tek taraflılık `side` ile belirlenir.
 * - Vücut ağırlığı: `opts.bw` yeni egzersizin ağırlık anlamını (ek yük / mutlak yük) belirler, `opts.bwKg`
 *   o günün vücut ağırlığıdır. Anlam değişiyorsa taşınan ağırlık 0'lanır (mutlak yük ile ek yük
 *   karışmasın); geçmiş kaydı da yalnız aynı anlamdaysa kullanılır.
 * - `opts.inc` yeni egzersizin ağırlık adımı (kg), `opts.day` seansın günüdür (uzun ara hesabı).
 * - Süreli: `opts.timed` yeni egzersizin süreli olup olmadığını belirler (bkz. lib/timed.ts). Tür
 *   değişiyorsa tekrar hedefi saniyeye (30 sn) ya da tersine (8) döner, süreli egzersizde ısınma satırları düşer.
 * - Mesafe: `opts.distance` ise satır mesafe egzersizi olur (bkz. distanceSets): çalışma seti sayısı korunur,
 *   ısınma, drop, tek taraf ve ağırlık anlamı düşer. Mesafe satırından mesafe olmayan egzersize geçişte
 *   hedef 8 tekrardan (ya da yeni egzersizin geçmişinden) başlar.
 */
export function swapEntry(
  entry: WorkoutEntry,
  exId: string,
  side: boolean,
  history: Workout[],
  opts: PlanOptions & { bw?: boolean; bwKg?: number; timed?: boolean; distance?: boolean; inc?: number; day?: string } = {},
): WorkoutEntry | null {
  if (hasCompletedWork(entry)) return null
  if (opts.distance) {
    const { note: _note, unilateral: _uni, bw: _bw, bwKg: _bwKg, timed: _timed, ...kept } = entry
    const work = entry.sets.filter((s) => !s.warmup && !s.drop).length
    return { ...kept, exId, distance: true, sets: distanceSets(history, exId, work) }
  }
  if (entry.distance) {
    const { distance: _d, ...plain } = entry
    return swapEntry({ ...plain, sets: entry.sets.map((): SetEntry => ({ w: 0, r: 8, done: false })) }, exId, side, history, opts)
  }
  const bw = !!opts.bw
  const timed = !!opts.timed
  const work = entry.sets.filter((s) => !s.warmup && !s.drop)
  const fallback = timed ? DEFAULT_TIMED_SEC : 8
  const reps = !!entry.timed === timed ? (work[0]?.r ?? fallback) : fallback
  const carried = !!entry.bw === bw ? (work[0]?.w ?? 0) : 0
  const { p } = planFromHistory(
    { exId, sets: work.length, reps, weight: carried, prog: 'double', inc: opts.inc ?? 2.5, repsMax: reps, ...(timed ? { timed } : {}), ...(bw ? { bw } : {}) },
    history,
    opts.day ?? dayString(),
    opts,
  )
  const rebuilt: SetEntry[] = []
  const bwKg = bw ? opts.bwKg : undefined
  let warm = 0
  for (const s of entry.sets) {
    if (s.warmup) {
      if (!timed) rebuilt.push(warmupSet(p.w, warm++, bwKg))
    } else if (s.drop && rebuilt.length > 0) rebuilt.push(dropSet(rebuilt[rebuilt.length - 1], bwKg))
    else rebuilt.push({ w: p.w, r: p.r, done: false })
  }
  const { note: _note, unilateral: _uni, bw: _bw, bwKg: _bwKg, timed: _timed, ...rest } = entry
  const load = {
    ...(bw ? { bw: true, ...(opts.bwKg !== undefined ? { bwKg: opts.bwKg } : {}) } : {}),
    ...(timed ? { timed: true } : {}),
  }
  return side
    ? { ...rest, ...load, exId, unilateral: true, sets: toUnilateral(rebuilt) }
    : { ...rest, ...load, exId, sets: rebuilt }
}
