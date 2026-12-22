import { t } from '../i18n/index.ts'
import { formatShortDay } from '../lib/calendar.ts'
import { exNameOf, nameLang, type Exercise } from '../lib/exercises.ts'
import { entryDetail } from '../lib/summaryCard.ts'
import { formatWeight } from '../lib/units.ts'
import { doneSetCount, hasVolume, workoutVolume } from '../lib/workout.ts'
import type { Workout, WorkoutEntry } from '../store/schema.ts'
import { useStore } from '../store/useStore.ts'

interface Props {
  workout: Workout
  onOpen: (id: string) => void
  /** Aramada uyan hareketler: satırda en iyi setleriyle yazılır. */
  matches?: { entries: WorkoutEntry[]; byId: ReadonlyMap<string, Exercise> }
}

/** Geçmiş listesindeki tek antrenman satırı; Analiz'de ve Geriye bakış'ta ortak. */
export function WorkoutRow({ workout, onOpen, matches }: Props) {
  const unit = useStore((s) => s.settings.unit)
  return (
    <button className="exrow" onClick={() => onOpen(workout.id)}>
      <div className="grow">
        <div className="exname">{workout.name}</div>
        <div className="sub">{formatShortDay(workout.d)} · {t('count.sets', { n: doneSetCount(workout).done })}</div>
        {matches?.entries.map((e, i) => (
          <div key={i} className="sub histmatch">
            <span lang={nameLang(matches.byId.get(e.exId))}>{exNameOf(matches.byId, e.exId)}</span> · {entryDetail(e, unit)}
          </div>
        ))}
      </div>
      {hasVolume(workout) && <span className="sub">{formatWeight(workoutVolume(workout), unit)} {unit}</span>}
    </button>
  )
}
