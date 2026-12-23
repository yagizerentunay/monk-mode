import { useState } from 'react'
import { t } from '../i18n/index.ts'
import { exNameOf } from '../lib/exercises.ts'
import { stepFor } from '../lib/loadStep.ts'
import { routineFromWorkout, type RoutineChange } from '../lib/sessionRoutine.ts'
import { uniqueName } from '../lib/starterTemplates.ts'
import { useExercises } from '../lib/useExercises.ts'
import { freeWorkoutName, newId } from '../lib/workout.ts'
import type { Routine, Workout } from '../store/schema.ts'
import { useToast } from '../store/toast.ts'
import { useStore } from '../store/useStore.ts'

/**
 * Antrenman özetinde, seansta yapılan yapı değişikliklerini (bkz. lib/sessionRoutine.ts diffRoutine) rutine
 * yazma önerisi. Hiçbir şey kendiliğinden yazılmaz.
 */
export function RoutineDiffCard({ routine, changes }: { routine: Routine; changes: RoutineChange[] }) {
  const { byId } = useExercises()
  const current = useStore((s) => s.routines.find((r) => r.id === routine.id))
  const [hidden, setHidden] = useState(false)
  if (hidden || !current) return null
  // Kaydedilen nesne mağazadakiyle aynıysa yazılmıştır; "Geri al" sonrası kart kendiliğinden geri gelir.
  if (current === routine) return <div className="card banner ok" role="status">✓ {t('sessionRoutine.updated', { name: routine.name })}</div>

  const name = (id: string) => exNameOf(byId, id)
  const describe = (c: RoutineChange): string => {
    switch (c.kind) {
      case 'swap': return t('sessionRoutine.swap', { from: name(c.from), to: name(c.to) })
      case 'add': return t('sessionRoutine.add', { name: name(c.exId) })
      case 'sets': return t('sessionRoutine.sets', { name: name(c.exId), from: c.from, to: c.to })
      case 'mode': return t('sessionRoutine.mode', { name: name(c.exId) })
      case 'superset': return t(c.on ? 'sessionRoutine.supersetOn' : 'sessionRoutine.supersetOff', { name: name(c.exId) })
      case 'order': return t('sessionRoutine.order')
    }
  }
  return (
    <div className="card stack">
      <div>
        <div className="eyebrow">{t('sessionRoutine.diffTitle')}</div>
        <div className="sub">{t('sessionRoutine.diffHint', { name: routine.name })}</div>
      </div>
      <ul className="session-changes">
        {changes.map((c, i) => <li key={i}>{describe(c)}</li>)}
      </ul>
      <div className="row">
        <button
          className="btn primary small grow"
          onClick={() => {
            const { saveRoutine } = useStore.getState()
            saveRoutine(routine)
            useToast.getState().show(t('sessionRoutine.updated', { name: routine.name }), () => saveRoutine(current))
          }}
        >
          {t('sessionRoutine.apply')}
        </button>
        <button className="btn small grow" onClick={() => setHidden(true)}>{t('sessionRoutine.keep')}</button>
      </div>
    </div>
  )
}

/**
 * Rutini olmayan (serbest ya da rutini silinmiş) antrenmanı rutin olarak kaydeder. Antrenman yeni rutine
 * bağlanır; böylece sıradaki rutin ve süre tahmini onu ilk seans sayar.
 */
export function SaveAsRoutine({ workout }: { workout: Workout }) {
  const linked = useStore((s) => s.routines.some((r) => r.id === s.workouts.find((w) => w.id === workout.id)?.routineId))
  const [name, setName] = useState(workout.routineId || workout.name !== freeWorkoutName() ? workout.name : '')
  const [open, setOpen] = useState(false)
  const { byId } = useExercises()
  if (linked || !routineFromWorkout(workout, '', '')) return null
  if (!open) return <button className="btn block" onClick={() => setOpen(true)}>{t('sessionRoutine.saveAs')}</button>

  const save = () => {
    const { routines, saveRoutine, settings } = useStore.getState()
    const wanted = name.trim() || t('routine.fallbackName')
    const routine = routineFromWorkout(workout, newId(), uniqueName(wanted, new Set(routines.map((r) => r.name))), (id) => stepFor(byId.get(id)?.equipment, settings))
    if (!routine) return
    const link = (routineId: string | undefined) => {
      const { workouts, updateWorkout } = useStore.getState()
      const w = workouts.find((x) => x.id === workout.id)
      if (w) updateWorkout({ ...w, routineId })
    }
    saveRoutine(routine)
    link(routine.id)
    setOpen(false)
    useToast.getState().show(t('sessionRoutine.created', { name: routine.name }), () => {
      useStore.getState().deleteRoutine(routine.id)
      link(workout.routineId)
    })
  }
  return (
    <form
      className="card stack"
      onSubmit={(e) => {
        e.preventDefault()
        save()
      }}
    >
      <label className="field">
        <span className="sub">{t('routine.name')}</span>
        <input className="input" autoFocus maxLength={60} value={name} placeholder={t('routine.namePlaceholder')} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="sub">{t('sessionRoutine.saveAsHint')}</div>
      <button type="submit" className="btn primary block">{t('sessionRoutine.saveAs')}</button>
    </form>
  )
}
