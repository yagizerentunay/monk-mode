import { useMemo, useState } from 'react'
import { t } from '../i18n/index.ts'
import { formatShortDay, MONTH_NAMES, parseDay } from '../lib/calendar.ts'
import { formatDistance } from '../lib/distance.ts'
import { exNameOf, nameLang } from '../lib/exercises.ts'
import { MUSCLE_LABEL } from '../lib/muscles.ts'
import {
  comparisonRange,
  firstWorkoutDay,
  initialOffset,
  periodRange,
  recapRecords,
  recapTotals,
  topMuscles,
  type DayRange,
  type RecapPeriod,
} from '../lib/recap.ts'
import { entryDetail } from '../lib/summaryCard.ts'
import { formatDecimal, formatWeight } from '../lib/units.ts'
import { useExercises } from '../lib/useExercises.ts'
import { useStore } from '../store/useStore.ts'

/** Listelenen en çok rekor; fazlası "+N rekor daha" olur. */
const MAX_RECORDS = 5

function formatMinutes(min: number): string {
  const n = Math.round(min)
  const h = Math.floor(n / 60)
  if (h === 0) return t('unit.minValue', { n })
  return n % 60 === 0 ? t('unit.hourValue', { n: h }) : `${t('unit.hourValue', { n: h })} ${t('unit.minValue', { n: n % 60 })}`
}

const formatRange = (r: DayRange): string => (r.from === r.to ? formatShortDay(r.from) : `${formatShortDay(r.from)} – ${formatShortDay(r.to)}`)

/** Haftalık/aylık özet: toplamlar, önceki dönemle karşılaştırma, rekorlar ve en çok çalışan kaslar. */
export function RecapPanel({ onOpen }: { onOpen: (id: string) => void }) {
  const workouts = useStore((s) => s.workouts)
  const weekStart = useStore((s) => s.settings.weekStart)
  const unit = useStore((s) => s.settings.unit)
  const { byId } = useExercises()
  const [today] = useState(() => new Date())
  const [period, setPeriod] = useState<RecapPeriod>('week')
  const [offset, setOffset] = useState(() => initialOffset(workouts, 'week', today, weekStart))

  const { range, compared, totals, before, records, muscles } = useMemo(() => {
    const range = periodRange(period, offset, today, weekStart)
    const compared = comparisonRange(period, offset, today, weekStart)
    return {
      range,
      compared,
      totals: recapTotals(workouts, range),
      before: recapTotals(workouts, compared),
      records: recapRecords(workouts, range),
      muscles: topMuscles(workouts, byId, range),
    }
  }, [workouts, byId, period, offset, today, weekStart])

  const pick = (p: RecapPeriod) => {
    setPeriod(p)
    setOffset(initialOffset(workouts, p, today, weekStart))
  }
  const first = firstWorkoutDay(workouts)
  const canGoBack = first !== undefined && first < range.from
  const start = parseDay(range.from)
  const title = period === 'month' ? `${MONTH_NAMES[start.getMonth()]} ${start.getFullYear()}` : formatRange(range)
  const relative =
    offset === 0
      ? t(period === 'week' ? 'recap.thisWeek' : 'recap.thisMonth')
      : offset === -1
        ? t(period === 'week' ? 'recap.lastWeek' : 'recap.lastMonth')
        : t(period === 'week' ? 'recap.week' : 'recap.month')

  // Değeri iki dönemde de olmayan ölçü (süre, hacim, mesafe) hiç yazılmaz.
  const tiles = [
    { label: t('recap.workouts'), now: totals.workouts, prev: before.workouts, fmt: String, always: true },
    { label: t('recap.sets'), now: totals.sets, prev: before.sets, fmt: String, always: true },
    { label: t('workout.totalVolume'), now: totals.volume, prev: before.volume, fmt: (v: number) => `${formatWeight(v, unit)} ${unit}` },
    { label: t('workout.duration'), now: totals.minutes, prev: before.minutes, fmt: formatMinutes },
    { label: t('recap.distance'), now: totals.meters, prev: before.meters, fmt: formatDistance },
  ].filter((x) => x.always || x.now > 0 || x.prev > 0)

  return (
    <div className="stack">
      <div className="chips statseg" role="group" aria-label={t('recap.periodAria')}>
        <button className={`chip${period === 'week' ? ' on' : ''}`} aria-pressed={period === 'week'} onClick={() => pick('week')}>{t('recap.weekChip')}</button>
        <button className={`chip${period === 'month' ? ' on' : ''}`} aria-pressed={period === 'month'} onClick={() => pick('month')}>{t('recap.monthChip')}</button>
      </div>

      <div className="card stack">
        <div className="row between">
          <button className="btn small" disabled={!canGoBack} aria-label={t('recap.prev')} onClick={() => setOffset(offset - 1)}>‹</button>
          <div className="recaptitle" aria-live="polite">
            <div className="eyebrow">{relative}</div>
            <h2>{title}</h2>
          </div>
          <button className="btn small" disabled={offset >= 0} aria-label={t('recap.next')} onClick={() => setOffset(offset + 1)}>›</button>
        </div>

        {totals.workouts === 0 ? (
          <p className="sub" style={{ margin: 0 }}>{t('recap.empty')}</p>
        ) : (
          <>
            <dl className="recapgrid">
              {tiles.map((x) => (
                <div key={x.label}>
                  <dt className="sub">{x.label}</dt>
                  <dd>
                    <span className="bignum">{x.fmt(x.now)}</span>
                    {before.workouts > 0 && <span className="sub">{t('recap.before', { value: x.fmt(x.prev) })}</span>}
                  </dd>
                </div>
              ))}
            </dl>
            <p className="sub" style={{ margin: 0 }}>
              {before.workouts > 0 ? t('recap.comparedWith', { range: formatRange(compared) }) : t('recap.noComparison', { range: formatRange(compared) })}
              {totals.minutes > 0 && totals.timedSessions < totals.workouts && ` ${t('recap.durationFrom', { sessions: t('count.sessions', { n: totals.timedSessions }) })}`}
            </p>
          </>
        )}
      </div>

      {totals.workouts > 0 && (
        <div className="card stack">
          <h2 style={{ margin: 0 }}>{t('recap.records')}</h2>
          {records.length === 0 && <p className="sub" style={{ margin: 0 }}>{t('recap.noRecords')}</p>}
          {records.slice(0, MAX_RECORDS).map(({ workout, entry }) => (
            <button key={entry.exId} className="exrow" onClick={() => onOpen(workout.id)}>
              <div className="grow">
                <div className="exname" lang={nameLang(byId.get(entry.exId))}>{exNameOf(byId, entry.exId)}</div>
                <div className="sub">{formatShortDay(workout.d)} · {entryDetail(entry, unit)}</div>
              </div>
            </button>
          ))}
          {records.length > MAX_RECORDS && <p className="sub" style={{ margin: 0 }}>{t('recap.moreRecords', { n: records.length - MAX_RECORDS })}</p>}
        </div>
      )}

      {muscles.length > 0 && (
        <div className="card stack">
          <h2 style={{ margin: 0 }}>{t('recap.muscles')}</h2>
          {muscles.map(({ muscle, sets }) => (
            <div key={muscle} className="row between">
              <span>{MUSCLE_LABEL[muscle]}</span>
              <span className="sub">{t('recap.muscleSets', { n: formatDecimal(sets) })}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
