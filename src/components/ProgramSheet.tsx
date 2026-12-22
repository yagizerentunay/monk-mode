import { useState } from 'react'
import { t } from '../i18n/index.ts'
import { weekdayOrder } from '../lib/calendar.ts'
import { DAY_NAMES, DAY_SHORT } from '../lib/dates.ts'
import { NEXT_IN_ROTATION, rotationRoutines } from '../lib/program.ts'
import { useToast } from '../store/toast.ts'
import { useStore } from '../store/useStore.ts'

/** Şablondan gelen öneri: yeni eklenen rutinler ve şablonun önerdiği günler. */
export interface ProgramDraft {
  routineIds: string[]
  weekdays: readonly number[]
}

interface Props {
  /** Yoksa kayıtlı program düzenlenir. */
  draft?: ProgramDraft
  onClose: () => void
}

/**
 * Program kurma: antrenman günleri ve bu günlerde sırayla yapılacak rutinler. Belli bir rutine sabitlenmiş
 * günler seçili gelmez ve dokunulmadıkça değişmez. Kaydedince "Geri al" bildirimi çıkar.
 */
export function ProgramSheet({ draft, onClose }: Props) {
  const routines = useStore((s) => s.routines)
  const week = useStore((s) => s.week)
  const rotation = useStore((s) => s.rotation)
  const weekStart = useStore((s) => s.settings.weekStart)
  const setProgram = useStore((s) => s.setProgram)

  const [days, setDays] = useState<number[]>(() => {
    const current = weekdayOrder(0).filter((d) => week[d] === NEXT_IN_ROTATION)
    return current.length > 0 || !draft ? current : draft.weekdays.filter((d) => week[d] === undefined)
  })
  const [order, setOrder] = useState<string[]>(() => draft?.routineIds ?? rotationRoutines(routines, rotation).map((r) => r.id))

  const nameOf = (id: string | undefined) => routines.find((r) => r.id === id)?.name
  const picked = order.filter((id) => nameOf(id) !== undefined)
  const others = routines.filter((r) => !picked.includes(r.id))
  const fixed = weekdayOrder(weekStart).filter((d) => !days.includes(d) && nameOf(week[d]) !== undefined)
  const hasProgram = Object.values(week).includes(NEXT_IN_ROTATION)

  const move = (i: number, dir: -1 | 1) => {
    const next = [...picked]
    ;[next[i], next[i + dir]] = [next[i + dir], next[i]]
    setOrder(next)
  }
  const save = (nextDays: number[], text: string) => {
    const { week, rotation, restoreProgram } = useStore.getState()
    setProgram(nextDays, picked)
    useToast.getState().show(text, () => restoreProgram({ week, rotation }))
    onClose()
  }

  return (
    <div className="stack">
      <p className="sub" style={{ margin: 0 }}>{t('program.intro')}</p>
      <div className="stack" role="group" aria-label={t('program.days')}>
        <div className="eyebrow muted">{t('program.days')}</div>
        <div className="program-days">
          {weekdayOrder(weekStart).map((d) => (
            <button
              key={d}
              className={`chip${days.includes(d) ? ' on' : ''}`}
              aria-label={DAY_NAMES[d]}
              aria-pressed={days.includes(d)}
              onClick={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])}
            >
              {DAY_SHORT[d]}
            </button>
          ))}
        </div>
        {fixed.length > 0 && (
          <div className="sub">
            {t('program.fixedDays', { list: fixed.map((d) => `${DAY_SHORT[d]} ${nameOf(week[d])}`).join(', ') })}
          </div>
        )}
      </div>
      <div className="stack" role="group" aria-label={t('program.order')}>
        <div className="eyebrow muted">{t('program.order')}</div>
        {picked.map((id, i) => (
          <div key={id} className="row between program-row">
            <span className="grow"><b>{i + 1}.</b> {nameOf(id)}</span>
            <button className="btn small" aria-label={t('program.upAria', { name: nameOf(id)! })} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
            <button className="btn small" aria-label={t('program.downAria', { name: nameOf(id)! })} disabled={i === picked.length - 1} onClick={() => move(i, 1)}>↓</button>
            <button className="btn small" aria-label={t('program.removeAria', { name: nameOf(id)! })} onClick={() => setOrder(picked.filter((x) => x !== id))}>✕</button>
          </div>
        ))}
        {picked.length === 0 && <div className="sub">{t('program.emptyOrder')}</div>}
        {others.length > 0 && (
          <div className="row wrap">
            {others.map((r) => (
              <button key={r.id} className="chip" onClick={() => setOrder([...picked, r.id])}>+ {r.name}</button>
            ))}
          </div>
        )}
      </div>
      <button className="btn primary block" disabled={days.length === 0 || picked.length === 0} onClick={() => save(days, t('program.saved'))}>
        {t('program.save')}
      </button>
      {hasProgram ? (
        <button className="btn block" onClick={() => save([], t('program.stopped'))}>{t('program.stop')}</button>
      ) : (
        draft && <button className="btn block" onClick={onClose}>{t('common.notNow')}</button>
      )}
    </div>
  )
}
