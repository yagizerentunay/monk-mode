import { labels, t } from '../i18n/index.ts'
import { useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { BottomSheet } from '../components/BottomSheet.tsx'
import { ExerciseBrowser } from '../components/ExerciseBrowser.tsx'
import { NumberField } from '../components/NumberField.tsx'
import { ShareRoutine } from '../components/ShareRoutine.tsx'
import { MAX_DROPS, MAX_ROUTINE_SETS, MAX_WARMUPS } from '../lib/intensity.ts'
import { stepFor } from '../lib/loadStep.ts'
import { defaultExCfg } from '../lib/routineAdd.ts'
import { duplicateRoutine } from '../lib/routineCopy.ts'
import { groupLetter, moveExercise, removeExercise, supersetInfo } from '../lib/superset.ts'
import { exNameOf } from '../lib/exercises.ts'
import { useExercises } from '../lib/useExercises.ts'
import { DEFAULT_TIMED_SEC, MAX_TIMED_SEC, TIMED_STEP_SEC } from '../lib/timed.ts'
import { DEFAULT_DISTANCE_M, DEFAULT_DISTANCE_SEC, DEFAULT_DISTANCE_SETS, formatDistance, formatLongClock, kmToMeters, metersToKm } from '../lib/distance.ts'
import { DurationField } from '../components/DurationField.tsx'
import { kgToUnit, unitToKg, type Unit } from '../lib/units.ts'
import { newId } from '../lib/workout.ts'
import type { ExCfg, ProgressionMode, Routine } from '../store/schema.ts'
import { snapshotNow } from '../store/autoSnapshot.ts'
import { deleteRoutineWithUndo } from '../store/undoDelete.ts'
import { useStore } from '../store/useStore.ts'

const PROG_LABEL = labels<ProgressionMode>({
  off: 'settings.reminderOff',
  linear: 'routine.prog.linear',
  double: 'routine.prog.double',
})

const PROG_SHORT = labels<ProgressionMode>({
  off: 'routine.progShort.off',
  linear: 'routine.progShort.linear',
  double: 'routine.progShort.double',
})

const round2 = (v: number) => Math.round(v * 100) / 100

/** Varsayılandan (yeni eklenen egzersiz: çift ilerleme, ısınma/drop/süperset yok) farklı bir gelişmiş ayar var mı? */
function isCustom(cfg: ExCfg, i: number): boolean {
  // Mesafe egzersizinde yalnız süperset ve dinlenme ayarlanır (ilerleme, ısınma, drop yok).
  if (cfg.distance) return (i > 0 && !!cfg.superset) || cfg.restSec !== undefined
  return (
    (!cfg.timed && (cfg.warmups ?? 0) > 0) ||
    (cfg.drops ?? 0) > 0 ||
    (i > 0 && !!cfg.superset) ||
    cfg.prog !== 'double' ||
    cfg.restSec !== undefined
  )
}

/** Kapalı bölümde görünen tek satırlık özet: hiçbir ayar gizlenip kaybolmaz. */
function advSummary(cfg: ExCfg, unit: Unit): string {
  if (cfg.distance) {
    const parts = [`${formatDistance(cfg.meters ?? 0)} · ${formatLongClock(cfg.reps)}`]
    if (cfg.superset) parts.push(t('routine.sum.superset'))
    if (cfg.restSec !== undefined) parts.push(t('routine.sum.rest', { n: cfg.restSec }))
    return parts.join(' · ')
  }
  const parts: string[] = [PROG_SHORT[cfg.prog]]
  // Süreli egzersizde ilerleme süreyi artırır; kg artışı kullanılmaz (bkz. lib/progression.ts).
  if (cfg.prog !== 'off') parts.push(cfg.timed ? `+${t('unit.secValue', { n: TIMED_STEP_SEC })}` : `+${round2(kgToUnit(cfg.inc, unit))} ${unit}`)
  if (!cfg.timed && (cfg.warmups ?? 0) > 0) parts.push(t('routine.sum.warmups', { n: cfg.warmups ?? 0 }))
  if ((cfg.drops ?? 0) > 0) parts.push(t('routine.sum.drops', { n: cfg.drops ?? 0 }))
  if (cfg.superset) parts.push(t('routine.sum.superset'))
  if (cfg.restSec !== undefined) parts.push(t('routine.sum.rest', { n: cfg.restSec }))
  return parts.join(' · ')
}

function blankRoutine(): Routine {
  return { id: newId(), name: '', ex: [] }
}

/** Rota değişince (ör. "Kopyala" yeni rutinin düzenleyicisine geçer) taslak o rutinden yeniden kurulur. */
export function RoutineEdit() {
  const { id } = useParams()
  return <RoutineEditForm key={id} id={id} />
}

function RoutineEditForm({ id }: { id: string | undefined }) {
  const navigate = useNavigate()
  const routines = useStore((s) => s.routines)
  const settings = useStore((s) => s.settings)
  const { unit } = settings
  const defaultRest = useStore((s) => s.settings.restSec)
  const saveRoutine = useStore((s) => s.saveRoutine)
  const { byId } = useExercises()

  const existing = useMemo(() => routines.find((r) => r.id === id), [routines, id])
  const [draft, setDraft] = useState<Routine>(() => existing ?? blankRoutine())
  const [picking, setPicking] = useState(false)
  const [sharing, setSharing] = useState(false)

  const patchEx = (i: number, patch: Partial<ExCfg>) =>
    setDraft((d) => ({ ...d, ex: d.ex.map((e, j) => (j === i ? { ...e, ...patch } : e)) }))

  const move = (i: number, dir: -1 | 1) => setDraft((d) => ({ ...d, ex: moveExercise(d.ex, i, dir) }))
  const groups = supersetInfo(draft.ex.map((e) => e.superset))

  const canSave = draft.name.trim() !== '' && draft.ex.length > 0

  return (
    <div className="stack">
      <div className="row between">
        <button className="btn small" onClick={() => navigate('/plan')}>← {t('routine.back')}</button>
        <button
          className="btn primary small"
          disabled={!canSave}
          onClick={() => {
            saveRoutine({ ...draft, name: draft.name.trim() })
            navigate('/plan')
          }}
        >
          {t('common.save')}
        </button>
      </div>

      <div>
        <h1 className="sr-only">{existing ? t('routine.edit') : t('plan.newRoutine')}</h1>
        <div className="eyebrow" aria-hidden="true">{existing ? t('routine.edit') : t('plan.newRoutine')}</div>
        <div className="sub">{t('count.exercises', { n: draft.ex.length })}</div>
      </div>
      <input
        className="input routinename"
        aria-label={t('routine.name')}
        placeholder={t('routine.namePlaceholder')}
        value={draft.name}
        onChange={(e) => setDraft({ ...draft, name: e.target.value })}
      />

      {draft.ex.map((cfg, i) => (
        <div key={i} className={`card stack exedit${groups[i] ? ' ss' : ''}`}>
          <div className="row between">
            <div className="grow">
              <div className="eyebrow muted">{t('routine.exerciseN', { n: String(i + 1).padStart(2, '0') })}</div>
              {groups[i] && <span className="badge on">{t('workout.superset')} {groupLetter(groups[i].group)}{groups[i].pos + 1}</span>}
              <div className="exname">{exNameOf(byId, cfg.exId)}</div>
            </div>
            <button className="btn small" aria-label={t('routine.up')} onClick={() => move(i, -1)}>↑</button>
            <button className="btn small" aria-label={t('routine.down')} onClick={() => move(i, 1)}>↓</button>
            <button
              className="btn small danger"
              aria-label={t('routine.remove')}
              onClick={() => setDraft((d) => ({ ...d, ex: removeExercise(d.ex, i) }))}
            >
              ✕
            </button>
          </div>

          <div className="grid3">
            <label className="field">
              <span className="sub">{t('workout.col.set')}</span>
              <NumberField
                value={cfg.sets}
                min={1}
                onChange={(v) => patchEx(i, { sets: Math.min(MAX_ROUTINE_SETS, Math.max(1, Math.round(v))) })}
              />
            </label>
            {cfg.distance ? (
              <>
                <label className="field">
                  <span className="sub">{t('workout.distance')}</span>
                  <NumberField
                    value={cfg.meters ?? 0}
                    toDisplay={metersToKm}
                    fromDisplay={kmToMeters}
                    step={0.1}
                    onChange={(v) => patchEx(i, { meters: v })}
                  />
                </label>
                <label className="field">
                  <span className="sub">{t('routine.durationMin')}</span>
                  <DurationField long value={cfg.reps} onChange={(v) => patchEx(i, { reps: v, repsMax: v })} />
                </label>
              </>
            ) : (
              <>
                <label className="field">
                  <span className="sub">{cfg.timed ? t('routine.durationSec') : t('workout.col.reps')}</span>
                  <NumberField
                    value={cfg.reps}
                    min={1}
                    onChange={(v) => patchEx(i, { reps: Math.min(cfg.timed ? MAX_TIMED_SEC : Infinity, Math.max(1, Math.round(v))) })}
                  />
                </label>
                <label className="field">
                  <span className="sub">{cfg.bw ? t('workout.col.addedLoad', { unit }) : t('home.weightUnit', { unit })}</span>
                  <NumberField
                    value={cfg.weight}
                    min={cfg.bw ? -300 : undefined}
                    toDisplay={(v) => kgToUnit(v, unit)}
                    fromDisplay={(v) => unitToKg(v, unit)}
                    step={0.5}
                    onChange={(v) => patchEx(i, { weight: v })}
                  />
                </label>
              </>
            )}
          </div>

          <label className="row">
            <input
              type="checkbox"
              checked={!!cfg.distance}
              // Hedefin anlamı değişir (tekrar × ağırlık ↔ mesafe + süre); eski değerler yeni anlamda yanlış olurdu.
              onChange={(e) =>
                patchEx(
                  i,
                  e.target.checked
                    ? {
                        distance: true,
                        meters: DEFAULT_DISTANCE_M,
                        reps: DEFAULT_DISTANCE_SEC,
                        repsMax: DEFAULT_DISTANCE_SEC,
                        sets: DEFAULT_DISTANCE_SETS,
                        weight: 0,
                        prog: 'off',
                        inc: 0,
                        warmups: 0,
                        drops: 0,
                        side: false,
                        bw: undefined,
                        timed: undefined,
                      }
                    : { distance: undefined, meters: undefined, sets: 3, reps: 8, repsMax: 12, prog: 'double', inc: stepFor(byId.get(cfg.exId)?.equipment, settings) },
                )
              }
            />
            <span>{t('routine.distance')} <span className="sub">{t('routine.distanceHint')}</span></span>
          </label>

          {!cfg.distance && (
            <>
              <label className="row">
                <input
                  type="checkbox"
                  checked={!!cfg.side}
                  onChange={(e) => patchEx(i, { side: e.target.checked })}
                />
                <span>{t('routine.unilateral')} <span className="sub">{t('routine.unilateralHint')}</span></span>
              </label>

              <label className="row">
                <input
                  type="checkbox"
                  checked={!!cfg.bw}
                  // Ağırlığın anlamı değişir (mutlak yük ↔ ek yük); eski değer yeni anlamda yanlış olurdu.
                  onChange={(e) => patchEx(i, e.target.checked ? { bw: true, weight: 0 } : { bw: undefined, weight: 0 })}
                />
                <span>{t('routine.bodyweight')} <span className="sub">{t('routine.bodyweightHint')}</span></span>
              </label>

              <label className="row">
                <input
                  type="checkbox"
                  checked={!!cfg.timed}
                  // Hedef sayının anlamı değişir (tekrar ↔ saniye); eski değer yeni anlamda yanlış olurdu.
                  onChange={(e) =>
                    patchEx(
                      i,
                      e.target.checked
                        ? { timed: true, reps: DEFAULT_TIMED_SEC, repsMax: DEFAULT_TIMED_SEC, warmups: 0 }
                        : { timed: undefined, reps: 8, repsMax: 12 },
                    )
                  }
                />
                <span>{t('routine.timed')} <span className="sub">{t('routine.timedHint')}</span></span>
              </label>
            </>
          )}

          <details
            key={`adv-${cfg.exId}-${i}`}
            className="adv"
            open={isCustom(cfg, i)}
          >
            <summary>
              <span>{t('routine.advanced')}</span>
              <span className="advsum">{advSummary(cfg, unit)}</span>
            </summary>
            <div className="stack advbody">
              {i > 0 && (
                <label className="row">
                  <input
                    type="checkbox"
                    checked={!!cfg.superset}
                    onChange={(e) => patchEx(i, { superset: e.target.checked })}
                  />
                  <span>{t('routine.superset')} <span className="sub">{t('routine.supersetHint')}</span></span>
                </label>
              )}

              {!cfg.distance && (
                <div className="grid3">
                  {!cfg.timed && (
                    <label className="field">
                      <span className="sub">{t('routine.warmupSets')}</span>
                      <NumberField
                        value={cfg.warmups ?? 0}
                        onChange={(v) => patchEx(i, { warmups: Math.min(MAX_WARMUPS, Math.max(0, Math.round(v))) })}
                      />
                    </label>
                  )}
                  <label className="field">
                    <span className="sub">{t('routine.drops')}</span>
                    <NumberField
                      value={cfg.drops ?? 0}
                      onChange={(v) => patchEx(i, { drops: Math.min(MAX_DROPS, Math.max(0, Math.round(v))) })}
                    />
                  </label>
                </div>
              )}

              <label className="field">
                <span className="sub">{t('routine.restSec')}</span>
                <NumberField
                  value={cfg.restSec ?? defaultRest}
                  min={10}
                  onChange={(v) => patchEx(i, { restSec: Math.round(v) })}
                />
              </label>
              {cfg.restSec !== undefined && (
                <button className="btn small" onClick={() => patchEx(i, { restSec: undefined })}>
                  {t('routine.useDefaultRest', { rest: t('unit.secValue', { n: defaultRest }) })}
                </button>
              )}

              {!cfg.distance && (
                <label className="field">
                  <span className="sub">{t('routine.progression')}</span>
                  <select
                    className="input"
                    value={cfg.prog}
                    onChange={(e) => patchEx(i, { prog: e.target.value as ProgressionMode })}
                  >
                    {(Object.keys(PROG_LABEL) as ProgressionMode[]).map((m) => (
                      <option key={m} value={m}>{PROG_LABEL[m]}</option>
                    ))}
                  </select>
                </label>
              )}

              {cfg.prog !== 'off' && !cfg.distance && (
                <div className="grid3">
                  {!cfg.timed && (
                    <label className="field">
                      <span className="sub">{t('routine.increment', { unit })}</span>
                      <NumberField
                        value={cfg.inc}
                        toDisplay={(v) => kgToUnit(v, unit)}
                        fromDisplay={(v) => unitToKg(v, unit)}
                        step={0.5}
                        onChange={(v) => patchEx(i, { inc: v })}
                      />
                    </label>
                  )}
                  {cfg.prog === 'double' && (
                    <label className="field">
                      <span className="sub">{cfg.timed ? t('routine.maxSec') : t('routine.maxReps')}</span>
                      <NumberField
                        value={cfg.repsMax}
                        min={1}
                        onChange={(v) => patchEx(i, { repsMax: Math.min(cfg.timed ? MAX_TIMED_SEC : Infinity, Math.round(v)) })}
                      />
                    </label>
                  )}
                </div>
              )}
              {cfg.timed && cfg.prog !== 'off' && (
                <p className="sub" style={{ margin: 0 }}>
                  {t('routine.timedProgHint', { step: t('unit.secValue', { n: TIMED_STEP_SEC }) })}
                </p>
              )}
            </div>
          </details>
        </div>
      ))}

      <button className="btn primary block" onClick={() => setPicking(true)}>+ {t('workout.addExercise')}</button>

      {existing && (
        <button className="btn block" onClick={() => setSharing(true)}>
          {t('routine.share')}
        </button>
      )}

      {existing && (
        <button
          className="btn block"
          onClick={() => {
            // Kaydedilmiş rutin kopyalanır; hafta gününe atanmaz. Önce otomatik kopya (rutin ekleme gibi).
            const copy = duplicateRoutine(existing, routines, newId())
            void snapshotNow(t('snapshot.beforeCopyRoutine')).catch(() => {})
            saveRoutine(copy)
            navigate(`/plan/r/${copy.id}`)
          }}
        >
          {t('routine.copy')}
        </button>
      )}

      {existing && (
        <button
          className="btn danger block dangerzone"
          onClick={() => {
            if (confirm(t('routine.deleteConfirm', { name: existing.name }))) {
              deleteRoutineWithUndo(existing.id)
              navigate('/plan')
            }
          }}
        >
          {t('routine.delete')}
        </button>
      )}

      {/* Kaydedilmiş hâli paylaşılır (kopyalamadaki gibi); kaydedilmemiş düzenlemeler linke girmez. */}
      {existing && (
        <BottomSheet open={sharing} onClose={() => setSharing(false)} title={t('routine.share')}>
          {sharing && <ShareRoutine routine={existing} />}
        </BottomSheet>
      )}

      <BottomSheet open={picking} onClose={() => setPicking(false)} title={t('routine.pickExercise')}>
        <ExerciseBrowser
          actionLabel={t('workout.add')}
          onSelect={(ex) => {
            setDraft((d) => ({
              ...d,
              ex: [...d.ex, defaultExCfg(ex, stepFor(ex.equipment, settings))],
            }))
            setPicking(false)
          }}
        />
      </BottomSheet>
    </div>
  )
}
