import { t } from '../i18n/index.ts'
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { formatDayTitle } from '../lib/calendar.ts'
import { formatDistanceSet } from '../lib/distance.ts'
import { formatSet } from '../lib/sets.ts'
import { formatLoad, formatTimedLoad } from '../lib/load.ts'
import { exNameOf, nameLang } from '../lib/exercises.ts'
import { prExIds } from '../lib/summaryCard.ts'
import { formatWeight } from '../lib/units.ts'
import { useExercises } from '../lib/useExercises.ts'
import { zeroWeightFlags } from '../lib/zeroWeight.ts'
import { hasVolume, workoutVolume } from '../lib/workout.ts'
import type { Workout } from '../store/schema.ts'
import { deleteWorkoutWithUndo } from '../store/undoDelete.ts'
import { useStore } from '../store/useStore.ts'
import { SaveAsRoutine } from './SessionRoutine.tsx'
import { ShareCardButton } from './ShareCardButton.tsx'
import { WorkoutEditor } from './WorkoutEditor.tsx'

interface Props {
  workout: Workout
  /** Antrenman silinince çağrılır (sheet'i kapatmak ya da listeye dönmek için). */
  onClose: () => void
  /** Tarih sheet başlığında zaten görünüyorsa (takvim) satırda tekrarlanmaz. */
  hideDate?: boolean
}

/** Kaydedilmiş bir antrenmanın özeti; tekrarlama, düzenleme ve silme. Geçmiş sheet'inde ve takvimde ortak. */
export function WorkoutDetail({ workout, onClose, hideDate }: Props) {
  const { byId } = useExercises()
  const unit = useStore((s) => s.settings.unit)
  const routines = useStore((s) => s.routines)
  const workouts = useStore((s) => s.workouts)
  const hasActive = useStore((s) => s.active !== null)
  const startWorkout = useStore((s) => s.startWorkout)
  const updateWorkout = useStore((s) => s.updateWorkout)
  const navigate = useNavigate()
  const [editing, setEditing] = useState(false)
  const canRepeat = !hasActive && routines.some((r) => r.id === workout.routineId)
  const prs = useMemo(() => prExIds(workouts, workout).map((id) => ({ name: exNameOf(byId, id), lang: nameLang(byId.get(id)) })), [workouts, workout, byId])

  if (editing) {
    return (
      <WorkoutEditor
        workout={workout}
        onCancel={() => setEditing(false)}
        onSave={(updated) => {
          updateWorkout(updated)
          setEditing(false)
        }}
      />
    )
  }

  return (
    <div className="stack">
      <div className="eyebrow muted">
        {hideDate ? '' : formatDayTitle(workout.d)}
        {hasVolume(workout) && <>{hideDate ? '' : ' · '}{t('detail.volume', { volume: `${formatWeight(workoutVolume(workout), unit)} ${unit}` })}</>}
      </div>
      {workout.note && <div className="note">{workout.note}</div>}
      {workout.entries.map((e, i) => {
        const zero = zeroWeightFlags(e, byId.get(e.exId)?.equipment)
        return (
          <div key={i}>
            <div className="exname">{exNameOf(byId, e.exId)}</div>
            <div className="sub">
              {e.sets.length === 0
                ? t('card.noSets')
                : e.sets
                    .map((s, si) => ({ s, si }))
                    .filter(({ s }) => !s.warmup)
                    .map(({ s, si }, i) => (
                      <span key={si}>
                        {i > 0 && ' · '}
                        {e.distance
                          ? formatDistanceSet(s)
                          : e.timed
                          ? formatSet(s, formatTimedLoad(e.bw, s.w, unit), true)
                          : formatSet(s, formatLoad(e.bw, s.w, unit))}
                        {zero[si] && <span className="zeromark"> {formatWeight(0, unit)} {unit}?</span>}
                      </span>
                    ))}
            </div>
            {e.note && <div className="note">{e.note}</div>}
          </div>
        )
      })}
      <ShareCardButton workout={workout} prs={prs} />
      <SaveAsRoutine workout={workout} />
      <div className="row">
        {canRepeat && (
          <button
            className="btn primary grow"
            onClick={() => {
              startWorkout(workout.routineId!)
              navigate('/workout')
            }}
          >
            {t('detail.repeat')}
          </button>
        )}
        <button className="btn grow" onClick={() => setEditing(true)}>{t('common.edit')}</button>
        <button
          className="btn danger grow"
          onClick={() => {
            if (confirm(t('detail.deleteConfirm'))) {
              deleteWorkoutWithUndo(workout.id)
              onClose()
            }
          }}
        >
          {t('set.delete')}
        </button>
      </div>
    </div>
  )
}
