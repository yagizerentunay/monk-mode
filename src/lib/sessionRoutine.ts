import { MAX_SETS } from '../store/sanitize.ts'
import type { ExCfg, Routine, SetEntry, Workout, WorkoutEntry } from '../store/schema.ts'
import { setMeters } from './distance.ts'
import { MAX_DROPS, MAX_WARMUPS } from './intensity.ts'
import { hasCompletedWork } from './swap.ts'

/**
 * Seanstan rutine: serbest antrenmanı rutin yapmak (`routineFromWorkout`) ve seansta yapılan yapı
 * değişikliklerini rutine geri yazmak (`diffRoutine`). İkisi de yalnız öneri üretir; kaydetmek kullanıcınındır.
 */

const workOf = (e: WorkoutEntry): SetEntry[] => e.sets.filter((s) => !s.warmup && !s.drop)

/** Tekrar aralığının alt sınırıyla üst sınırı arasındaki varsayılan fark (8–12 gibi). */
const REP_SPAN = 4

/** Egzersizin ekipmanına göre ağırlık adımı (kg, bkz. lib/loadStep.ts). */
export type IncFor = (exId: string) => number

/**
 * Seanstaki egzersizden rutin planı. Hedefler tamamlanan çalışma setlerinden gelir (en ağır ağırlık, en düşük
 * tekrar). `base`, yerine geçtiği egzersizin planıdır: tür aynıysa tekrar aralığı ve ilerleme ayarı ondan kalır;
 * artış adımı yeni egzersizin ekipmanına göre değişir.
 */
function cfgFromEntry(e: WorkoutEntry, base?: ExCfg, incFor?: IncFor): ExCfg {
  const done = workOf(e).filter((s) => s.done)
  const work = done.length > 0 ? done : workOf(e)
  const sets = Math.min(MAX_SETS, Math.max(1, work.length))
  const restSec = e.restSec ?? base?.restSec
  const rest = restSec ? { restSec } : {}
  const linked = e.linked ? { superset: true } : {}
  if (e.distance) {
    const reps = work[0]?.r ?? 0
    const meters = work[0] ? setMeters(work[0]) : 0
    return { exId: e.exId, sets, reps, weight: 0, prog: 'off', inc: 0, repsMax: reps, side: false, distance: true, meters, ...rest, ...linked }
  }
  const low = work.length > 0 ? Math.max(1, Math.min(...work.map((s) => s.r))) : 8
  const high = Math.max(low, ...work.map((s) => s.r))
  const plan =
    base && !base.distance && !!base.timed === !!e.timed
      ? { reps: base.reps, repsMax: base.repsMax, prog: base.prog, inc: incFor && base.inc > 0 && base.exId !== e.exId ? incFor(e.exId) : base.inc }
      : e.timed
        ? { reps: low, repsMax: high, prog: 'double' as const, inc: 0 }
        : { reps: low, repsMax: Math.max(high, low + REP_SPAN), prog: 'double' as const, inc: incFor?.(e.exId) ?? 2.5 }
  const warmups = Math.min(MAX_WARMUPS, e.sets.filter((s) => s.warmup).length)
  // Rutinde dropset yalnız son setin ardındadır; aradaki setlere eklenenler sayılmaz.
  let drops = 0
  while (drops < MAX_DROPS && e.sets[e.sets.length - 1 - drops]?.drop) drops++
  return {
    exId: e.exId,
    sets,
    ...plan,
    weight: work.length > 0 ? Math.max(...work.map((s) => s.w)) : 0,
    side: !!e.unilateral,
    ...(e.timed ? { timed: true } : {}),
    ...(e.bw ? { bw: true } : {}),
    ...(warmups > 0 && !e.timed ? { warmups } : {}),
    ...(drops > 0 ? { drops } : {}),
    ...rest,
    ...linked,
  }
}

/** Listenin ilk egzersizinin bağlanacak öncekisi yoktur. */
function withoutLeadingLink(ex: ExCfg[]): ExCfg[] {
  if (!ex[0]?.superset) return ex
  const { superset: _s, ...first } = ex[0]
  return [first, ...ex.slice(1)]
}

/** Kaydedilmiş antrenmandan yeni rutin. Setsiz (yalnız notlu) egzersizler girmez; hiç egzersiz kalmıyorsa null. */
export function routineFromWorkout(workout: Workout, id: string, name: string, incFor?: IncFor): Routine | null {
  const ex = workout.entries.filter(hasCompletedWork).map((e) => cfgFromEntry(e, undefined, incFor))
  return ex.length > 0 ? { id, name, ex: withoutLeadingLink(ex) } : null
}

export type RoutineChange =
  | { kind: 'swap'; from: string; to: string }
  | { kind: 'add'; exId: string }
  | { kind: 'sets'; exId: string; from: number; to: number }
  | { kind: 'mode'; exId: string }
  | { kind: 'superset'; exId: string; on: boolean }
  | { kind: 'order' }

/**
 * Seansın yapısını rutinle karşılaştırır; fark yoksa null, varsa değişiklikler ve yeni rutin. `session`, seansın
 * bitirilmeden hemen önceki hâlidir (yapılmayan setler ve egzersizler dahil), bu yüzden:
 *
 * - Yetişmeyen egzersiz ya da set rutinden silinmez; set sayısı yalnız satır eklenip silindiyse değişir.
 * - Eklenen ya da yerine konan egzersiz en az bir seti yapıldıysa önerilir; yapılmadıysa eskisi kalır.
 * - Ağırlık ve tekrarlar karşılaştırılmaz: onları geçmişten ilerleme kuralı belirler (bkz. lib/progression.ts).
 *
 * Rutinde olup seansta hiç bulunmayan egzersiz "Değiştir" ile gitmiştir; seansa yabancı egzersizlerle sırayla
 * eşlenir. `keepSets`: planlı deload haftasında set azaltmak beklenir, set sayısı farkı sayılmaz.
 */
export function diffRoutine(routine: Routine, session: Workout, keepSets = false, incFor?: IncFor): { routine: Routine; changes: RoutineChange[] } | null {
  const left = routine.ex.map((cfg, at) => ({ cfg, at }))
  const matched = session.entries.map((e) => {
    const i = left.findIndex((x) => x.cfg.exId === e.exId)
    return i < 0 ? undefined : left.splice(i, 1)[0]
  })
  const changes: RoutineChange[] = []
  /** Yeni liste; `at` egzersizin (ya da yerine geçtiğinin) rutindeki eski sırası. */
  const rows: { cfg: ExCfg; at?: number }[] = []

  session.entries.forEach((e, i) => {
    const origin = matched[i]
    if (!origin) {
      const replaced = left.shift()
      if (hasCompletedWork(e)) {
        changes.push(replaced ? { kind: 'swap', from: replaced.cfg.exId, to: e.exId } : { kind: 'add', exId: e.exId })
        rows.push({ cfg: cfgFromEntry(e, replaced?.cfg, incFor), at: replaced?.at })
      } else if (replaced) rows.push(replaced)
      return
    }
    const { cfg, at } = origin
    if (hasCompletedWork(e) && (!!cfg.distance !== !!e.distance || (!cfg.distance && !!cfg.timed !== !!e.timed))) {
      changes.push({ kind: 'mode', exId: e.exId })
      rows.push({ cfg: cfgFromEntry(e, undefined, incFor), at })
      return
    }
    let next = cfg
    if (!cfg.distance && !e.distance && !!cfg.side !== !!e.unilateral && hasCompletedWork(e)) {
      changes.push({ kind: 'mode', exId: e.exId })
      next = { ...next, side: !!e.unilateral }
    }
    const sets = workOf(e).length
    if (!keepSets && sets > 0 && sets !== cfg.sets) {
      changes.push({ kind: 'sets', exId: e.exId, from: cfg.sets, to: sets })
      next = { ...next, sets }
    }
    // İlk sıradaki egzersizde süperset bağı etkisizdir; oraya giden ya da oradan gelen bağ ayrıca bildirilmez.
    if (i > 0 && !!cfg.superset !== !!e.linked) {
      if (at > 0) changes.push({ kind: 'superset', exId: e.exId, on: !!e.linked })
      next = { ...next, superset: !!e.linked }
    }
    rows.push({ cfg: next, at })
  })

  // Seans sürerken rutine eklenmiş olabilecek egzersizler silinmez: eski komşusunun ardına döner.
  for (const x of left) {
    const prev = rows.findIndex((r) => r.at === x.at - 1)
    rows.splice(prev < 0 ? rows.length : prev + 1, 0, x)
  }

  const order = rows.flatMap((r) => (r.at === undefined ? [] : [r.at]))
  if (order.some((at, i) => i > 0 && at < order[i - 1])) changes.push({ kind: 'order' })
  return changes.length > 0 ? { routine: { ...routine, ex: withoutLeadingLink(rows.map((r) => r.cfg)) }, changes } : null
}
