import { useMemo, useState } from 'react'
import { t } from '../i18n/index.ts'
import { groupByMonth, searchHistory } from '../lib/historySearch.ts'
import { useExercises } from '../lib/useExercises.ts'
import { useStore } from '../store/useStore.ts'
import { WorkoutRow } from './WorkoutRow.tsx'

/** Bir seferde çizilen satır; yılların geçmişi listeyi ağırlaştırmasın. */
const PAGE = 30

/** Tüm antrenmanlar, ay ay ve aranabilir. */
export function HistorySearch({ onOpen }: { onOpen: (id: string) => void }) {
  const workouts = useStore((s) => s.workouts)
  const { byId } = useExercises()
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE)
  const hits = useMemo(() => searchHistory(workouts, byId, query), [workouts, byId, query])

  if (workouts.length === 0) return <p className="sub">{t('stats.noWorkouts')}</p>
  return (
    <div className="stack">
      <input
        className="input"
        type="search"
        placeholder={t('history.placeholder')}
        aria-label={t('history.searchAria')}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setShown(PAGE)
        }}
      />
      <div className="sub" role="status">{hits.length === 0 ? t('history.noMatch') : t('count.workouts', { n: hits.length })}</div>
      {groupByMonth(hits.slice(0, shown)).map((g) => (
        <section key={g.key} className="card" aria-label={g.label}>
          <h2 className="eyebrow">{g.label}</h2>
          {g.hits.map((h) => (
            <WorkoutRow key={h.workout.id} workout={h.workout} onOpen={onOpen} matches={{ entries: h.entries, byId }} />
          ))}
        </section>
      ))}
      {hits.length > shown && <button className="btn block" onClick={() => setShown(shown + PAGE)}>{t('history.more')}</button>}
    </div>
  )
}
