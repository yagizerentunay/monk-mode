import { t } from '../i18n/index.ts'
import { weekdayOrder } from '../lib/calendar.ts'
import { DAY_SHORT } from '../lib/dates.ts'
import { NEXT_IN_ROTATION, rotationRoutines } from '../lib/program.ts'
import { useStore } from '../store/useStore.ts'

/** Plan ekranında programın özeti ("Pzt, Çar, Cum · A → B") ya da program kurma çağrısı. Rutin yoksa görünmez. */
export function ProgramCard({ onEdit }: { onEdit: () => void }) {
  const routines = useStore((s) => s.routines)
  const week = useStore((s) => s.week)
  const rotation = useStore((s) => s.rotation)
  const weekStart = useStore((s) => s.settings.weekStart)
  if (routines.length === 0) return null

  const days = weekdayOrder(weekStart).filter((d) => week[d] === NEXT_IN_ROTATION)
  return (
    <div className="card stack">
      <div className="row between">
        <div className="grow">
          <div className="eyebrow">{t('program.title')}</div>
          {days.length > 0 && <div className="exname">{days.map((d) => DAY_SHORT[d]).join(', ')}</div>}
          <div className="sub">
            {days.length > 0 ? rotationRoutines(routines, rotation).map((r) => r.name).join(' → ') : t('program.cta')}
          </div>
        </div>
        <button className="btn small" onClick={onEdit}>{days.length > 0 ? t('common.edit') : t('program.setUp')}</button>
      </div>
    </div>
  )
}
