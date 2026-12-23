import { t, type MessageKey } from '../i18n/index.ts'
import { applySteps, groupStep, LOAD_GROUPS, MAX_LOAD_STEP, type LoadGroup } from '../lib/loadStep.ts'
import { kgToUnit, unitToKg } from '../lib/units.ts'
import { useExercises } from '../lib/useExercises.ts'
import { useToast } from '../store/toast.ts'
import { useStore } from '../store/useStore.ts'
import { NumberField } from './NumberField.tsx'

const LABEL: Record<LoadGroup, MessageKey> = {
  barbell: 'loadStep.barbell',
  dumbbell: 'loadStep.dumbbell',
  machine: 'loadStep.machine',
  cable: 'loadStep.cable',
}

/**
 * Ekipmana göre ağırlık adımı (bkz. lib/loadStep.ts). Yeni eklenen egzersizler bu adımla gelir; mevcut
 * rutinler yalnız düğmeyle, geri alınabilir biçimde değişir.
 */
export function LoadStepsCard() {
  const unit = useStore((s) => s.settings.unit)
  const loadSteps = useStore((s) => s.settings.loadSteps)
  const routines = useStore((s) => s.routines)
  const setSettings = useStore((s) => s.setSettings)
  const { byId } = useExercises()
  const pending = applySteps(routines, (id) => byId.get(id)?.equipment, { unit, loadSteps })

  const apply = () => {
    const ids = new Set(pending.routines.map((r) => r.id))
    const before = routines.filter((r) => ids.has(r.id))
    const { saveRoutine } = useStore.getState()
    pending.routines.forEach(saveRoutine)
    useToast.getState().show(t('loadStep.applied', { n: pending.count }), () => before.forEach(saveRoutine))
  }

  return (
    <div className="card stack">
      <div className="eyebrow">{t('settings.gym')}</div>
      <h2>{t('loadStep.title', { unit })}</h2>
      <p className="sub" style={{ margin: 0 }}>{t('loadStep.hint')}</p>
      {LOAD_GROUPS.map((g) => (
        <div key={g} className="row between">
          <span>{t(LABEL[g])}</span>
          <div style={{ width: 90 }}>
            <NumberField
              label={t('loadStep.aria', { name: t(LABEL[g]) })}
              value={groupStep(g, { unit, loadSteps })}
              min={0.25}
              step={0.5}
              toDisplay={(v) => kgToUnit(v, unit)}
              fromDisplay={(v) => unitToKg(v, unit)}
              onChange={(v) => setSettings({ loadSteps: { ...loadSteps, [g]: Math.min(v, MAX_LOAD_STEP) } })}
            />
          </div>
        </div>
      ))}
      {pending.count > 0 && (
        <button className="btn block" onClick={apply}>{t('loadStep.apply', { n: pending.count })}</button>
      )}
    </div>
  )
}
