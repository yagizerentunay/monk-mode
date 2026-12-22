import type { Workout, WorkoutEntry } from '../store/schema.ts'
import { parseDay } from './calendar.ts'
import { distanceTotals } from './distance.ts'
import { sessionMinutes } from './duration.ts'
import { muscleRank, MUSCLES, muscleSets, type MuscleId } from './muscles.ts'
import { weekStartOf } from './streak.ts'
import { dayString, doneSetCount, exerciseHistory, isPR, workoutVolume, workSets } from './workout.ts'

/**
 * Geriye bakış: bir takvim haftasının ya da ayının özeti ve bir önceki dönemle karşılaştırması. Her şey
 * kayıtlı antrenmanlardan türetilir, ayrıca bir şey saklanmaz.
 */
export type RecapPeriod = 'week' | 'month'

/** Yerel günler (YYYY-MM-DD), iki uç da dahil. */
export interface DayRange {
  from: string
  to: string
}

const addDays = (d: Date, n: number): Date => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n)

/** `offset` dönem önceki/sonraki tam takvim dönemi (0 = içinde bulunulan, -1 = önceki). */
export function periodRange(period: RecapPeriod, offset: number, today: Date, weekStart: number): DayRange {
  if (period === 'month') {
    const y = today.getFullYear()
    const m = today.getMonth() + offset
    return { from: dayString(new Date(y, m, 1)), to: dayString(new Date(y, m + 1, 0)) }
  }
  const start = addDays(weekStartOf(today, weekStart), offset * 7)
  return { from: dayString(start), to: dayString(addDays(start, 6)) }
}

/**
 * Karşılaştırılacak aralık: bir önceki dönem. Dönem henüz bitmediyse önceki dönemin yalnız aynı gününe
 * kadarki kısmı alınır; yarım hafta tam haftayla karşılaştırılıp "geride" görünmesin. Önceki ay daha
 * kısaysa (31 Mart → Şubat) ayın son gününde biter.
 */
export function comparisonRange(period: RecapPeriod, offset: number, today: Date, weekStart: number): DayRange {
  const current = periodRange(period, offset, today, weekStart)
  const previous = periodRange(period, offset - 1, today, weekStart)
  const todayKey = dayString(today)
  if (todayKey < current.from || todayKey >= current.to) return previous
  // Gün farkı 24 saatten değil takvimden: yaz saati geçişi kaydırmaz.
  let elapsed = 0
  for (let d = parseDay(current.from); dayString(d) < todayKey; d = addDays(d, 1)) elapsed++
  const cut = dayString(addDays(parseDay(previous.from), elapsed))
  return { from: previous.from, to: cut < previous.to ? cut : previous.to }
}

export interface RecapTotals {
  workouts: number
  /** Antrenman yapılan farklı gün. */
  days: number
  /** Tamamlanan çalışma setleri (bkz. doneSetCount). */
  sets: number
  /** Hacim, kg (bkz. workoutVolume). */
  volume: number
  /** Süresi güvenilir seansların toplam dakikası (bkz. sessionMinutes) ve bu seansların sayısı. */
  minutes: number
  timedSessions: number
  /** Mesafe egzersizlerinin toplamı, m. */
  meters: number
}

const inRange = (w: Workout, r: DayRange): boolean => w.d >= r.from && w.d <= r.to

export function recapTotals(workouts: readonly Workout[], range: DayRange): RecapTotals {
  const out: RecapTotals = { workouts: 0, days: 0, sets: 0, volume: 0, minutes: 0, timedSessions: 0, meters: 0 }
  const days = new Set<string>()
  for (const w of workouts) {
    if (!inRange(w, range)) continue
    out.workouts++
    days.add(w.d)
    out.sets += doneSetCount(w).done
    out.volume += workoutVolume(w)
    const min = sessionMinutes(w)
    if (min !== undefined) {
      out.minutes += min
      out.timedSessions++
    }
    for (const e of w.entries) if (e.distance) out.meters += distanceTotals(workSets(e.sets)).m
  }
  out.days = days.size
  return out
}

export interface RecapRecord {
  workout: Workout
  entry: WorkoutEntry
}

/**
 * Dönemde kırılan rekorlar, egzersiz başına en yenisi, yeniden eskiye. Ölçüt antrenman özetiyle aynıdır
 * (`isPR`), ama egzersizin ilk seansı sayılmaz: karşılaştıracak kayıt yokken her hareket "rekor" olurdu.
 */
export function recapRecords(workouts: readonly Workout[], range: DayRange): RecapRecord[] {
  const byEx = new Map<string, RecapRecord>()
  const sorted = [...workouts].sort((a, b) => a.start - b.start)
  for (const w of sorted) {
    if (!inRange(w, range)) continue
    const previous = sorted.filter((p) => p.start < w.start)
    for (const e of w.entries) {
      const entry = { ...e, sets: e.sets.filter((s) => s.done) }
      const comparable = exerciseHistory(previous, e.exId).some((p) => !!p.distance === !!e.distance && !!p.timed === !!e.timed)
      if (!comparable || !isPR(previous, entry)) continue
      // Yeniden eklenir ki sıra en yeni rekora göre olsun.
      byEx.delete(e.exId)
      byEx.set(e.exId, { workout: w, entry })
    }
  }
  return [...byEx.values()].reverse()
}

/** Dönemde en çok çalışan kaslar (yardımcı kas yarım set), çoktan aza; hiç çalışmayan kas girmez. */
export function topMuscles(
  workouts: Workout[],
  byId: Parameters<typeof muscleSets>[1],
  range: DayRange,
  limit = 3,
): { muscle: MuscleId; sets: number }[] {
  const sets = muscleSets(workouts, byId, range)
  return MUSCLES.filter((m) => sets[m] > 0)
    .sort((a, b) => sets[b] - sets[a] || muscleRank(a) - muscleRank(b))
    .slice(0, limit)
    .map((muscle) => ({ muscle, sets: sets[muscle] }))
}

/** En eski antrenmanın günü; geriye gezinme burada durur. */
export function firstWorkoutDay(workouts: readonly Workout[]): string | undefined {
  return workouts.reduce<string | undefined>((min, w) => (min === undefined || w.d < min ? w.d : min), undefined)
}

/**
 * Açılışta gösterilecek dönem: içinde bulunulan. Onda henüz antrenman yoksa ama bir öncekinde varsa önceki
 * (Pazartesi sabahı boş bir hafta yerine biten hafta görünür).
 */
export function initialOffset(workouts: readonly Workout[], period: RecapPeriod, today: Date, weekStart: number): number {
  const has = (offset: number) => {
    const r = periodRange(period, offset, today, weekStart)
    return workouts.some((w) => inRange(w, r))
  }
  return !has(0) && has(-1) ? -1 : 0
}
