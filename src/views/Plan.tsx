import { locale, t } from '../i18n/index.ts'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { BlockCard } from '../components/BlockCard.tsx'
import { BottomSheet } from '../components/BottomSheet.tsx'
import { ProgramCard } from '../components/ProgramCard.tsx'
import { ProgramSheet, type ProgramDraft } from '../components/ProgramSheet.tsx'
import { StarterTemplates } from '../components/StarterTemplates.tsx'
import { DAY_NAMES, DAY_SHORT } from '../lib/dates.ts'
import { NEXT_IN_ROTATION, planFor } from '../lib/program.ts'
import { weekStartOf } from '../lib/streak.ts'
import { dayString, newId } from '../lib/workout.ts'
import { useStore } from '../store/useStore.ts'

export function Plan() {
  const navigate = useNavigate()
  const routines = useStore((s) => s.routines)
  const week = useStore((s) => s.week)
  const rotation = useStore((s) => s.rotation)
  const workouts = useStore((s) => s.workouts)
  const weekStart = useStore((s) => s.settings.weekStart)
  const assignDay = useStore((s) => s.assignDay)
  const [tab, setTab] = useState<'week' | 'routines'>('week')
  const [dayPicker, setDayPicker] = useState<number | null>(null)
  const [templatesOpen, setTemplatesOpen] = useState(false)
  /** Program sayfası: null = kapalı; `draft` yeni eklenen şablondan gelir. */
  const [program, setProgram] = useState<{ draft?: ProgramDraft } | null>(null)
  const [today] = useState(() => new Date())

  const todayKey = dayString(today)
  const monday = weekStartOf(today, weekStart)
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)
    const key = dayString(date)
    return { dow: date.getDay(), no: date.getDate(), key, plan: planFor({ routines, week, rotation, workouts }, key, todayKey) }
  })
  const trainedDays = new Set(workouts.map((w) => w.d))
  const plannedCount = days.filter((d) => d.plan).length
  const weekLabel = t('plan.weekOf', { date: monday.toLocaleDateString(locale(), { day: '2-digit', month: 'long' }) })

  return (
    <div className="stack">
      <div>
        <div className="eyebrow">{t('plan.eyebrow')}</div>
        <h1 className="display">{t('plan.titleA')}<span className="hl">{t('plan.titleB')}</span></h1>
      </div>
      <div className="seg" role="tablist" aria-label={t('plan.viewAria')}>
        <button role="tab" aria-selected={tab === 'week'} className={tab === 'week' ? 'on' : ''} onClick={() => setTab('week')}>{t('plan.weekTab')}</button>
        <button role="tab" aria-selected={tab === 'routines'} className={tab === 'routines' ? 'on' : ''} onClick={() => setTab('routines')}>{t('plan.routinesTab')}</button>
      </div>

      {tab === 'week' && (
        <div className="stack">
          <ProgramCard onEdit={() => setProgram({})} />
          <BlockCard />
          <div className="eyebrow muted">{weekLabel} · {t('plan.plannedDays', { n: plannedCount })}</div>
          {routines.length === 0 && (
            <p className="sub">{t('plan.noRoutines')}</p>
          )}
          {days.map((d) => {
            // Geçmişteki sıra gününde hangi rutinin sırada olduğu bilinmez.
            const name = d.plan && (d.plan.routine?.name ?? t('program.day'))
            const done = trainedDays.has(d.key)
            const isToday = d.key === todayKey
            return (
              <button
                key={d.dow}
                className={`card tap dayrow${isToday ? ' today' : ''}${name ? '' : ' dayrest'}`}
                aria-label={DAY_NAMES[d.dow]}
                onClick={() => setDayPicker(d.dow)}
              >
                <span className="daydate">
                  <span className="dow">{DAY_SHORT[d.dow]}</span>
                  <span className="dno">{String(d.no).padStart(2, '0')}</span>
                </span>
                <span className="grow">
                  <span className="dayname">{name ?? t('plan.rest')}</span>
                  <span className="daysub">{d.plan ? (d.plan.rotates ? t('program.inTurn') : t('plan.plannedWorkout')) : t('plan.recoveryDay')}{isToday ? ` · ${t('calendar.today')}` : ''}</span>
                </span>
                {done && <span className="donemark">✓ {t('home.done')}</span>}
                <span className="chev" aria-hidden="true">›</span>
              </button>
            )
          })}
        </div>
      )}

      {tab === 'routines' && (
        <div className="stack">
          <div className="eyebrow muted">{t('count.routines', { n: routines.length })}</div>
          {routines.map((r) => (
            <Link key={r.id} to={`/plan/r/${r.id}`} className="card tap row between routinecard">
              <div>
                <div className="exname">{r.name}</div>
                <div className="sub">{t('count.exercises', { n: r.ex.length })}</div>
              </div>
              <span className="sub">{t('common.edit')} ›</span>
            </Link>
          ))}
          <button
            className={`btn block${routines.length === 0 ? ' primary' : ''}`}
            onClick={() => setTemplatesOpen(true)}
          >
            {t('plan.templates')}
          </button>
          <button className={`btn block${routines.length === 0 ? "" : " primary"}`} onClick={() => navigate(`/plan/r/${newId()}`)}>+ {t('plan.newRoutine')}</button>
        </div>
      )}

      <BottomSheet open={templatesOpen} onClose={() => setTemplatesOpen(false)} title={t('plan.templates')}>
        <StarterTemplates
          onAdded={(draft) => {
            setTemplatesOpen(false)
            setProgram({ draft })
          }}
        />
      </BottomSheet>

      <BottomSheet open={program !== null} onClose={() => setProgram(null)} title={t(program?.draft ? 'program.pickDays' : 'program.title')}>
        {program && <ProgramSheet draft={program.draft} onClose={() => setProgram(null)} />}
      </BottomSheet>

      <BottomSheet
        open={dayPicker !== null}
        onClose={() => setDayPicker(null)}
        title={dayPicker !== null ? DAY_NAMES[dayPicker] : ''}
      >
        <div className="stack">
          {routines.length > 0 && (
            <button
              className={`btn block${dayPicker !== null && week[dayPicker] === NEXT_IN_ROTATION ? ' primary' : ''}`}
              onClick={() => {
                if (dayPicker !== null) assignDay(dayPicker, NEXT_IN_ROTATION)
                setDayPicker(null)
              }}
            >
              {t('program.nextRoutine')}
            </button>
          )}
          {routines.map((r) => (
            <button
              key={r.id}
              className={`btn block${dayPicker !== null && week[dayPicker] === r.id ? ' primary' : ''}`}
              onClick={() => {
                if (dayPicker !== null) assignDay(dayPicker, r.id)
                setDayPicker(null)
              }}
            >
              {r.name}
            </button>
          ))}
          <button
            className="btn block"
            onClick={() => {
              if (dayPicker !== null) assignDay(dayPicker, null)
              setDayPicker(null)
            }}
          >
            {t('home.restDay')}
          </button>
        </div>
      </BottomSheet>
    </div>
  )
}
