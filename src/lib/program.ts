import type { Routine, State, Workout } from '../store/schema.ts'
import { parseDay } from './block.ts'
import { suggestNextRoutine } from './nextWorkout.ts'
import { dayString } from './workout.ts'

/**
 * Program: antrenman günleri + sırayla yapılan rutinler. `State.week`te bir gün ya sabit bir rutine ya da
 * bu değere bağlıdır; bu değer "o gün sırada hangisi varsa o" demektir. Böylece A-B-A / B-A-B gibi haftadan
 * haftaya kayan programlar aynı günlerle yürür, kaçırılan gün sırayı bozmaz. Rutin kimlikleri `@` ile
 * başlamadığından karışmaz; bunu bilmeyen eski sürümler günü yalnız boş görür.
 */
export const NEXT_IN_ROTATION = '@next'

/** Sırayla dönen rutinler: programda seçilenler (kendi sırasıyla), seçim yoksa bütün rutinler. */
export function rotationRoutines(routines: Routine[], rotation: readonly string[]): Routine[] {
  const picked = rotation.flatMap((id) => routines.find((r) => r.id === id) ?? [])
  return picked.length > 0 ? picked : routines
}

export interface DayPlan {
  /** Gün sıradaki rutine bağlı. */
  rotates: boolean
  /** O gün yapılacak rutin. Geçmişteki sıra gününde yapılan rutindir; yapılmadıysa bilinmez (sıra o günden beri ilerledi). */
  routine?: Routine
}

type Program = Pick<State, 'routines' | 'week' | 'rotation'> & { workouts: Workout[] }

/**
 * Verilen günün planı; plan yoksa undefined. Sıra gününde bugün için sıradaki rutin (bugün sıradan biri
 * yapıldıysa o), gelecek günler için aradaki bütün planlı günler yapılacakmış gibi ilerletilmiş sıra döner.
 */
export function planFor({ routines, week, rotation, workouts }: Program, date: string, today: string): DayPlan | undefined {
  const assigned = week[parseDay(date).getDay()]
  if (assigned === undefined) return undefined
  if (assigned !== NEXT_IN_ROTATION) {
    const routine = routines.find((r) => r.id === assigned)
    return routine && { rotates: false, routine }
  }
  const members = rotationRoutines(routines, rotation)
  if (members.length === 0) return undefined
  const at = (id: string | undefined) => members.findIndex((r) => r.id === id)
  const doneOn = (d: string) => members[at(workouts.filter((w) => w.d === d && at(w.routineId) >= 0).pop()?.routineId)]
  if (date < today) return { rotates: true, routine: doneOn(date) }

  const doneToday = doneOn(today)
  let next = at(suggestNextRoutine(members, workouts)?.routine.id)
  if (date === today) return { rotates: true, routine: doneToday ?? members[next] }

  const day = parseDay(today)
  for (let d = today; d < date; day.setDate(day.getDate() + 1), d = dayString(day)) {
    const id = week[day.getDay()]
    if (id === undefined || (d === today && doneToday)) continue
    // Sabit gündeki rutin de sıradaysa sıra ondan devam eder (gerçekte de öyle olur).
    const did = id === NEXT_IN_ROTATION ? next : at(id)
    if (did >= 0) next = (did + 1) % members.length
  }
  return { rotates: true, routine: members[next] }
}
