import type { ExCfg, Routine } from '../store/schema.ts'
import { DEFAULT_DISTANCE_M, DEFAULT_DISTANCE_SEC, DEFAULT_DISTANCE_SETS } from './distance.ts'
import { isBodyOnly, isDistanceName, isTimedName, isUnilateralName, type Exercise } from './exercises.ts'
import { DEFAULT_TIMED_SEC } from './timed.ts'

/**
 * Rutine yeni eklenen egzersizin varsayılan planı: çift ilerleme, ısınma/drop/süperset yok; tek taraflılık
 * ve vücut ağırlığı egzersiz adı/ekipmanından önerilir; plank/izometrik gibi adlar süreli (hedef 30 sn) gelir.
 * Rutin düzenleyici ve "Rutine ekle" önerisi aynı
 * varsayılanı kullanır; değişirse ikisi birlikte değişir. `inc` ekipmanın ağırlık adımıdır (kg, bkz. lib/loadStep.ts).
 */
export function defaultExCfg(ex: Pick<Exercise, 'id' | 'name' | 'equipment'>, inc = 2.5): ExCfg {
  // Koşu, bisiklet, kürek gibi adlar mesafe egzersizi gelir: tek set, 5 km / 30 dk hedef, ilerleme kapalı.
  if (isDistanceName(ex.name)) {
    return {
      exId: ex.id,
      sets: DEFAULT_DISTANCE_SETS,
      reps: DEFAULT_DISTANCE_SEC,
      weight: 0,
      prog: 'off',
      inc: 0,
      repsMax: DEFAULT_DISTANCE_SEC,
      side: false,
      distance: true,
      meters: DEFAULT_DISTANCE_M,
    }
  }
  const timed = isTimedName(ex.name)
  return {
    exId: ex.id,
    sets: 3,
    reps: timed ? DEFAULT_TIMED_SEC : 8,
    weight: 0,
    prog: 'double',
    inc: timed ? 0 : inc,
    repsMax: timed ? DEFAULT_TIMED_SEC : 12,
    side: isUnilateralName(ex.name),
    ...(timed ? { timed: true } : {}),
    ...(isBodyOnly(ex) ? { bw: true } : {}),
  }
}

/** Egzersiz bu rutinde zaten var mı? */
export function routineHas(routine: Pick<Routine, 'ex'>, exId: string): boolean {
  return routine.ex.some((c) => c.exId === exId)
}

/**
 * Egzersizi rutinin sonuna ekler ve yeni rutini döndürür (girdi değişmez). Egzersiz zaten rutindeyse
 * null döner: tekrar eklemek ikinci bir satır açardı.
 */
export function addToRoutine(
  routine: Routine,
  ex: Pick<Exercise, 'id' | 'name' | 'equipment'>,
  inc?: number,
): Routine | null {
  if (routineHas(routine, ex.id)) return null
  return { ...routine, ex: [...routine.ex, defaultExCfg(ex, inc)] }
}

/** Kimliğiyle bulunan rutine ekler; rutin yoksa ya da egzersiz zaten ekliyse null (kaydedilecek bir şey yok). */
export function addToRoutineById(
  routines: Routine[],
  routineId: string,
  ex: Pick<Exercise, 'id' | 'name' | 'equipment'>,
  inc?: number,
): Routine | null {
  const routine = routines.find((r) => r.id === routineId)
  return routine ? addToRoutine(routine, ex, inc) : null
}
