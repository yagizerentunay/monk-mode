import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { t } from '../i18n/index.ts'
import { BottomSheet } from '../components/BottomSheet.tsx'
import { ExerciseBrowser } from '../components/ExerciseBrowser.tsx'
import { PlateauNote } from '../components/PlateauNote.tsx'
import { PlateCalculator } from '../components/PlateCalculator.tsx'
import { RestTimer } from '../components/RestTimer.tsx'
import { BackupNudge } from '../components/BackupNudge.tsx'
import { RirSummary } from '../components/RirSummary.tsx'
import { Seal } from '../components/Brand.tsx'
import { SetRow } from '../components/SetRow.tsx'
import { RoutineDiffCard, SaveAsRoutine } from '../components/SessionRoutine.tsx'
import { ShareCardButton } from '../components/ShareCardButton.tsx'
import { SwapSheet } from '../components/SwapSheet.tsx'
import { WorkoutClock } from '../components/WorkoutClock.tsx'
import { deloadDays, inDeloadWeek } from '../lib/block.ts'
import { formatShortDay } from '../lib/calendar.ts'
import { DAY_NAMES } from '../lib/dates.ts'
import { formatDistanceSet, setMeters } from '../lib/distance.ts'
import { exNameOf, isBodyOnly, isDistanceName, isTimedName, isUnilateralName, nameLang, thumbSource } from '../lib/exercises.ts'
import { ExerciseThumb } from '../components/ExerciseThumb.tsx'
import { stepFor } from '../lib/loadStep.ts'
import { deloadRirText, deloadSetCount } from '../lib/deload.ts'
import { describeSets, MAX_WARMUPS } from '../lib/intensity.ts'
import { formatLoadWithUnit, formatTimedLoad } from '../lib/load.ts'
import { lastNoteFor, NOTE_MAX } from '../lib/notes.ts'
import { requestPersistOnce } from '../lib/persistStorage.ts'
import { snapshotNow } from '../store/autoSnapshot.ts'
import { autoFolderBackup } from '../store/folderBackup.ts'
import { discardActiveWithUndo } from '../store/undoDelete.ts'
import { plateTargets } from '../lib/plates.ts'
import { prescriptionHint } from '../lib/progression.ts'
import { liveRecord } from '../lib/livePr.ts'
import { loadRest, saveRest } from '../lib/restState.ts'
import { applyRirToEntry, previousRir } from '../lib/rir.ts'
import { formatSet } from '../lib/sets.ts'
import { hasCompletedWork } from '../lib/swap.ts'
import { formatDuration } from '../lib/timed.ts'
import { planFor } from '../lib/program.ts'
import { diffRoutine } from '../lib/sessionRoutine.ts'
import { groupLetter, restAfter, supersetInfo } from '../lib/superset.ts'
import { formatWeight } from '../lib/units.ts'
import { useExercises } from '../lib/useExercises.ts'
import { useWakeLock } from '../lib/useWakeLock.ts'
import { zeroWeightFlags } from '../lib/zeroWeight.ts'
import { dayString, doneSetCount, hasVolume, isPR, lastEntryFor, partialSetCount, planFromHistory, workoutVolume } from '../lib/workout.ts'
import type { Workout as WorkoutT } from '../store/schema.ts'
import { useToast } from '../store/toast.ts'
import { useStore } from '../store/useStore.ts'

interface Summary {
  workout: WorkoutT
  prs: { name: string; lang?: 'en' }[]
  /** Bu antrenmanla ulaşılan kuvvet hedefleri (kutlama bir kez, burada). */
  goals: { name: string; lang?: 'en'; target: number }[]
  /** Seansta rutinin yapısı değiştiyse rutine yazma önerisi. */
  diff: ReturnType<typeof diffRoutine>
}

/** Kayıtlı dinlenme sayacının bitişi (süresi dolduysa null). */
const savedRest = (workoutId: string) => loadRest(workoutId, Date.now())

function Starter() {
  const routines = useStore((s) => s.routines)
  const week = useStore((s) => s.week)
  const rotation = useStore((s) => s.rotation)
  const workouts = useStore((s) => s.workouts)
  const start = useStore((s) => s.startWorkout)
  const startFree = useStore((s) => s.startFreeWorkout)
  const navigate = useNavigate()
  const [today] = useState(() => new Date().getDay())
  const todayKey = dayString()
  const todayId = planFor({ routines, week, rotation, workouts }, todayKey, todayKey)?.routine?.id

  return (
    <div className="stack wk">
      <div>
        <div className="eyebrow">{t('workout.startEyebrow')}</div>
        <h1 className="display">{t('workout.pickA')}<span className="hl">{t('workout.pickB')}</span></h1>
      </div>
      {routines.length === 0 && (
        <div className="card stack">
          <p className="sub" style={{ margin: 0 }}>{t('workout.noRoutines')}</p>
          <button className="btn primary" onClick={() => navigate('/plan')}>{t('home.createRoutine')}</button>
        </div>
      )}
      {routines.map((r) => (
        <button
          key={r.id}
          className={`card tap row between starter${r.id === todayId ? ' today' : ''}`}
          onClick={() => start(r.id)}
        >
          <div>
            {r.id === todayId && <div className="eyebrow">{t('calendar.today')} · {DAY_NAMES[today]}</div>}
            <div className="exname">{r.name}</div>
            <div className="sub">{t('count.exercises', { n: r.ex.length })}</div>
          </div>
          <span className={r.id === todayId ? 'badge on' : 'badge'}>{t('home.start')} ▶</span>
        </button>
      ))}
      <button className="card tap row between starter" onClick={startFree}>
        <div>
          <div className="exname">{t('workout.freeName')}</div>
          <div className="sub">{t('workout.freeHint')}</div>
        </div>
        <span className="badge">{t('home.start')} ▶</span>
      </button>
    </div>
  )
}

/**
 * Planlı deload haftasında egzersiz başına ipucu: önerilen çalışma seti sayısı (bkz. lib/deload.ts
 * deloadSetCount). Yalnız ipucudur; setler ve ağırlık otomatik değişmez, böylece ilerleme kuralı bozulmaz.
 */
function DeloadSetHint({ sets }: { sets: number }) {
  if (sets === 0) return null
  const keep = deloadSetCount(sets)
  return (
    <div className="warntext exhint">
      {t('workout.deloadHint', {
        sets: keep < sets ? t('workout.deloadSets', { n: keep, from: sets }) : '',
        rir: deloadRirText(),
      })}
    </div>
  )
}

export function Workout() {
  const active = useStore((s) => s.active)
  const workouts = useStore((s) => s.workouts)
  const unit = useStore((s) => s.settings.unit)
  const block = useStore((s) => s.block)
  const weekStart = useStore((s) => s.settings.weekStart)
  const restSec = useStore((s) => s.settings.restSec)
  const {
    updateSet,
    updateSide,
    toggleUnilateral,
    toggleTimed,
    toggleDistance,
    toggleSuperset,
    setEntryNote,
    setWorkoutNote,
    addSet,
    addWarmup,
    addDrop,
    removeSet,
    addExerciseToActive,
    swapExercise,
    moveEntry,
    finishWorkout,
    settleGoals,
    updateWorkout,
  } = useStore.getState()
  const { byId } = useExercises()
  const navigate = useNavigate()

  /** Bitiş zamanı localStorage'da da tutulur: sayfa yenilenince ya da başka sekmeden dönünce sayaç sürer. */
  const [restEnds, setRestEndsState] = useState<number | null>(() => (active ? loadRest(active.id, Date.now()) : null))
  const setRestEnds = (endsAt: number | null) => {
    setRestEndsState(endsAt)
    if (active) saveRest(active.id, endsAt)
  }
  /** Az önce tamamlanan set egzersizin tahmini 1RM rekorunu kırdıysa kısa bir bildirim gösterir (bkz. lib/livePr.ts). */
  const announceRecord = (ei: number, si: number) => {
    // Set az önce güncellendi: render'daki `active` bayat, bu yüzden güncel durum store'dan okunur.
    const { active: current, workouts: finished } = useStore.getState()
    const entry = current?.entries[ei]
    const e1rm = entry ? liveRecord(finished, entry, si) : undefined
    if (!entry || e1rm === undefined) return
    useToast.getState().show(t('workout.liveRecord', { name: exNameOf(byId, entry.exId), value: formatWeight(e1rm, unit), unit }))
  }
  // Atılan antrenman geri alınınca (bkz. undoDelete.ts) dinlenme sayacı yeniden okunur.
  const [seenId, setSeenId] = useState(active?.id)
  if (active?.id !== seenId) {
    setSeenId(active?.id)
    if (active) setRestEndsState(savedRest(active.id))
  }
  const [picking, setPicking] = useState(false)
  /** Değiştir sayfası açık olan egzersizin sırası. */
  const [swapEntryIdx, setSwapEntryIdx] = useState<number | null>(null)
  const [menu, setMenu] = useState(false)
  /** Plaka hesaplayıcısı açık olan egzersizin sırası. */
  const [plateEntry, setPlateEntry] = useState<number | null>(null)
  const [summary, setSummary] = useState<Summary | null>(null)
  /** Özetteki "RIR eksik" kartında "Atla" denmiş (hiçbir şey yazılmaz, yalnız kart gizlenir). */
  const [rirSkipped, setRirSkipped] = useState(false)
  /** Not alanı elle açılan egzersizlerin sırası (notu olanlar zaten görünür). */
  const [noteOpen, setNoteOpen] = useState<Set<number>>(() => new Set())

  /** Aktif seans sürerken ekran kapanmasın; seans bitince/iptal edilince ya da ekrandan çıkılınca bırakılır. */
  useWakeLock(active != null)

  const routines = useStore((s) => s.routines)
  const rule = useStore((s) => s.settings.progressionRule)
  const routineId = active?.routineId
  const day = active?.d ?? ''
  const exIds = active?.entries.map((e) => e.exId).join('|') ?? ''
  /**
   * Egzersiz başına ağırlık kararının gerekçesi (bkz. lib/progression.ts): seans kurulurken verilen kararı
   * geçmişten yeniden hesaplar. Rutinde olmayan (sonradan eklenen/değiştirilen) egzersizde gösterilmez.
   */
  const hints = useMemo(() => {
    const routine = routines.find((r) => r.id === routineId)
    return exIds.split('|').map((exId) => {
      const cfg = routine?.ex.find((c) => c.exId === exId)
      if (!cfg) return null
      const { settings, pastBlocks } = useStore.getState()
      const { p, gapDays } = planFromHistory(cfg, workouts, day, { rule, isDeload: deloadDays({ block, pastBlocks, settings }) })
      return prescriptionHint(p.reason, rule, gapDays)
    })
  }, [routines, routineId, exIds, workouts, rule, block, day])
  /** Seansın günü planlı deload haftasında mı (bkz. lib/block.ts). */
  const deloadWeek = !!active && !!block && inDeloadWeek(block, active.d, weekStart)

  if (summary) {
    const { prs, goals, diff } = summary
    // Özetteyken RIR eklenebilir ya da antrenman yeni bir rutine bağlanabilir: hep mağazadaki güncel hâli.
    const workout = workouts.find((w) => w.id === summary.workout.id) ?? summary.workout
    const mins = Math.max(1, Math.round(((workout.end ?? workout.start) - workout.start) / 60000))
    return (
      <div className="stack wk">
        <div className="wk-done-head">
          <Seal size={44} />
          <div>
            <div className="eyebrow done">{t('workout.finished')}</div>
            <h1 className="display">{t('workout.doneA')}<span className="hl">{t('workout.doneB')}</span></h1>
          </div>
        </div>
        <div className="card stack wk-stats">
          <div className="row between"><span className="sub">{t('workout.duration')}</span><b>{t('unit.minValue', { n: mins })}</b></div>
          <div className="row between"><span className="sub">{t('workout.setsDone')}</span><b>{doneSetCount(workout).done}</b></div>
          {partialSetCount(workout) > 0 && (
            <div className="row between"><span className="sub">{t('workout.partialSets')}</span><b>{partialSetCount(workout)}</b></div>
          )}
          {hasVolume(workout) && (
            <div className="row between"><span className="sub">{t('workout.totalVolume')}</span><b>{formatWeight(workoutVolume(workout), unit)} {unit}</b></div>
          )}
        </div>
        <RirSummary
          workout={workout}
          describeEx={(exId) => ({ name: exNameOf(byId, exId), lang: nameLang(byId.get(exId)) })}
          skipped={rirSkipped}
          onApply={(entryIdx, rir) => {
            // Kaydedilmiş antrenman güncellenir (id/sıra/tarih aynı); özet mağazadan yeni halini gösterir.
            const next = applyRirToEntry(workout, entryIdx, rir)
            if (next !== workout) updateWorkout(next)
          }}
          onSkip={() => setRirSkipped(true)}
        />
        {goals.length > 0 && (
          <div className="card stack wk-pr wk-goal">
            <div className="eyebrow">🎯 {t('workout.goalReached')}</div>
            {goals.map((g) => (
              <div key={g.name} className="wk-pr-item" lang={g.lang}>
                {g.name} <span className="sub">· 1RM {formatWeight(g.target, unit)} {unit}</span>
              </div>
            ))}
          </div>
        )}
        {prs.length > 0 && (
          <div className="card stack wk-pr">
            <div className="eyebrow">{t('workout.newRecords')}</div>
            {prs.map((p) => <div key={p.name} className="wk-pr-item" lang={p.lang}>{p.name}</div>)}
          </div>
        )}
        {diff && <RoutineDiffCard routine={diff.routine} changes={diff.changes} />}
        <SaveAsRoutine workout={workout} />
        <ShareCardButton workout={workout} prs={prs} />
        <BackupNudge />
        <button className="btn primary block" onClick={() => navigate('/')}>{t('workout.backHome')}</button>
      </div>
    )
  }

  if (!active) return <Starter />

  const { done, total } = doneSetCount(active)
  const groups = supersetInfo(active.entries.map((e) => e.linked))

  /** Egzersizi taşır; indekse bağlı yerel durum (açık not alanları) da yer değiştirir. */
  const moveCard = (ei: number, dir: -1 | 1) => {
    const ej = ei + dir
    if (ej < 0 || ej >= active.entries.length) return
    moveEntry(ei, dir)
    setNoteOpen((s) => {
      if (s.has(ei) === s.has(ej)) return s
      const next = new Set(s)
      const [from, to] = s.has(ei) ? [ei, ej] : [ej, ei]
      next.delete(from)
      next.add(to)
      return next
    })
  }

  const finish = () => {
    const unfinished = total - done
    if (unfinished > 0 && !confirm(t('workout.finishConfirm', { sets: t('count.sets', { n: unfinished }) }))) return
    const prs = active.entries
      .filter((e) => isPR(workouts, { ...e, sets: e.sets.filter((x) => x.done) }))
      .map((e) => ({ name: exNameOf(byId, e.exId), lang: nameLang(byId.get(e.exId)) }))
    // Bitirmek yapılmayan setleri siler; yapı farkı bu yüzden önce hesaplanır.
    const routine = routines.find((r) => r.id === routineId)
    const diff = routine ? diffRoutine(routine, active, deloadWeek, (id) => stepFor(byId.get(id)?.equipment, useStore.getState().settings)) : null
    const finished = finishWorkout()
    // Veri artık değerli: tarayıcıdan kalıcı depolama iste (bu tıklama kullanıcı jesti sayılır). Sonucu beklemeyiz.
    if (finished) void requestPersistOnce()
    // Otomatik iç kopya: tarayıcı içinde, sessizce (bkz. store/snapshots.ts).
    if (finished) void snapshotNow(t('workout.finished'))
    // Ayarlar'da klasöre yedek açıksa antrenman verisi hemen klasöre de yazılır (izin yoksa sessizce atlanır).
    if (finished) autoFolderBackup()
    setRestEnds(null)
    setRirSkipped(false)
    // Bu antrenmanla ulaşılan hedefler işaretlenir; Analiz'deki kart aynı hedefi ikinci kez kutlamaz.
    const goals = finished
      ? settleGoals().map((g) => ({ name: exNameOf(byId, g.exId), lang: nameLang(byId.get(g.exId)), target: g.target }))
      : []
    if (finished) setSummary({ workout: finished, prs, goals, diff })
    else navigate('/')
  }

  return (
    <div className={`stack wk${restEnds ? ' resting' : ''}`}>
      <div className="row between wk-top">
        <button className="wk-back" onClick={() => navigate('/')}>← {t('workout.back')}</button>
        <div className="row">
          <span className="wk-live"><i aria-hidden="true">●</i> {t('workout.live')}</span>
          <button className="btn small" onClick={() => setMenu(true)} aria-label={t('workout.menu')}>⋯</button>
        </div>
      </div>
      <h1 className="wk-title">{active.name}</h1>
      <div className="row between wk-meta">
        <WorkoutClock start={active.start} />
        <span className="sub"><b>{done} / {total}</b> {t('workout.workSetsLabel')}</span>
      </div>
      <div className="progress"><div style={{ width: `${total ? (done / total) * 100 : 0}%` }} /></div>

      {active.entries.map((entry, ei) => {
        const ex = byId.get(entry.exId)
        const last = lastEntryFor(workouts, entry.exId)
        // Süreli kayıtta "en iyi set" en uzun tutuştur (aynıysa en ağır ek yük); mesafede en uzun mesafe.
        const lastTop = last?.sets
          .filter((s) => s.done && !s.warmup && !s.drop)
          .sort((a, b) =>
            last.distance ? setMeters(b) - setMeters(a) : last.timed ? b.r - a.r || b.w - a.w : b.w - a.w,
          )[0]
        const lastNote = lastNoteFor(workouts, entry.exId)
        // Hedef: ilk yapılmamış çalışma setinin (ilerleme önerisi dahil) ağırlık × tekrarı.
        const targetSet = entry.sets.find((s) => !s.done && !s.warmup && !s.drop)
        // Sıradaki set: tüm antrenmanda yapılmamış ilk çalışma/dropset (ısınma dahil değil).
        const nextEi = active.entries.findIndex((e) => e.sets.some((s) => !s.done))
        const nextSi = ei === nextEi ? entry.sets.findIndex((s) => !s.done) : -1
        return (
          <div key={ei} className={`card stack excard${groups[ei] ? ' ss' : ''}`}>
            <div className="row">
              {ex && thumbSource(ex) && <ExerciseThumb ex={ex} />}
              <div className="grow">
                <div className="eyebrow">
                  {t('workout.exerciseOf', { i: String(ei + 1).padStart(2, '0'), n: String(active.entries.length).padStart(2, '0') })}
                  {groups[ei] && <> · {t('workout.superset')} {groupLetter(groups[ei].group)}{groups[ei].pos + 1}</>}
                </div>
                <div className="exname exhead" lang={nameLang(ex)}>{exNameOf(byId, entry.exId)}</div>
                <div className="sub">
                  {lastTop
                    ? t('workout.previous', {
                        set: last?.distance
                          ? formatDistanceSet(lastTop)
                          : last?.timed
                          ? formatSet(lastTop, formatTimedLoad(last.bw, lastTop.w, unit), true)
                          : formatSet(lastTop, formatLoadWithUnit(last?.bw, lastTop.w, unit)),
                      })
                    : t('workout.firstTime')}
                </div>
                {targetSet && lastTop && (
                  <div className="extarget">
                    {entry.distance
                      ? t('workout.target', { set: formatDistanceSet(targetSet) })
                      : entry.timed
                      ? t('workout.target', { set: [
                          formatTimedLoad(entry.bw, targetSet.w, unit),
                          targetSet.sides
                            ? `${formatDuration(targetSet.sides.L.r)} / ${formatDuration(targetSet.sides.R.r)}`
                            : formatDuration(targetSet.r),
                        ]
                          .filter(Boolean)
                          .join(' · ') })
                      : t('workout.target', {
                          set: `${formatLoadWithUnit(entry.bw, targetSet.w, unit)} × ${targetSet.sides ? `${targetSet.sides.L.r}/${targetSet.sides.R.r}` : targetSet.r}`,
                        })}
                  </div>
                )}
                {hints[ei] && <div className="sub exhint">{hints[ei]}</div>}
                {deloadWeek && <DeloadSetHint sets={entry.sets.filter((s) => !s.warmup && !s.drop).length} />}
                <PlateauNote exId={entry.exId} onSwap={ex && !hasCompletedWork(entry) ? () => setSwapEntryIdx(ei) : undefined} />
                {entry.bw && entry.bwKg === undefined && (
                  <div className="warntext">{t('workout.noBodyweight')}</div>
                )}
                {lastNote && <div className="warntext">{t('workout.lastNote', { date: formatShortDay(lastNote.d) })} {lastNote.note}</div>}
              </div>
            </div>
            {(noteOpen.has(ei) || !!entry.note) && (
              <input
                className="input"
                aria-label={t('workout.noteAria', { name: exNameOf(byId, entry.exId) })}
                placeholder={t('workout.notePlaceholder')}
                maxLength={NOTE_MAX}
                value={entry.note ?? ''}
                onChange={(e) => setEntryNote(ei, e.target.value)}
              />
            )}

            {entry.distance ? (
              <div className="setcols" aria-hidden="true">
                <span>{t('workout.col.set')}</span>
                <span>{t('workout.col.distanceKm')}</span>
                <span>{t('workout.col.time')}</span>
                <span>{t('workout.col.result')}</span>
              </div>
            ) : entry.unilateral ? (
              <div className="setcols side" aria-hidden="true">
                <span>{t('workout.col.set')}</span>
                <span>
                  {entry.bw ? t('workout.col.addedLoad', { unit }) : unit.toUpperCase()} ·{' '}
                  {entry.timed ? t('workout.col.timePerSide') : t('workout.col.repsPerSide')}
                </span>
                <span>{t('workout.col.result')}</span>
              </div>
            ) : (
              <div className="setcols" aria-hidden="true">
                <span>{t('workout.col.set')}</span>
                <span>{entry.bw ? t('workout.col.addedLoad', { unit }) : unit.toUpperCase()}</span>
                <span>{entry.timed ? t('workout.col.time') : t('workout.col.reps')}</span>
                <span>{t('workout.col.result')}</span>
              </div>
            )}
            {(() => {
              const meta = describeSets(entry.sets)
              const zero = zeroWeightFlags(entry, ex?.equipment)
              return entry.sets.map((set, si) => (
                <SetRow
                  key={si}
                  warnZero={zero[si]}
                  prevRir={previousRir(entry.sets, si)}
                  active={si === nextSi}
                  name={meta[si].name}
                  badge={meta[si].badge}
                  kind={meta[si].kind}
                  canDrop={meta[si].canDrop}
                  set={set}
                  unilateral={!!entry.unilateral}
                  unit={unit}
                  bw={entry.bw}
                  bwKg={entry.bwKg}
                  timed={entry.timed}
                  distance={entry.distance}
                  onChange={(patch) => updateSet(ei, si, patch)}
                  onSide={(side, patch) => updateSide(ei, si, side, patch)}
                  onDrop={() => addDrop(ei, si)}
                  onRemove={() => removeSet(ei, si)}
                  onCompleted={() => {
                    const rest = restAfter(active.entries, ei, si, restSec)
                    if (rest !== null) setRestEnds(Date.now() + rest * 1000)
                    announceRecord(ei, si)
                  }}
                />
              ))
            })()}

            <div className="row wrap exactions">
              <button className="btn small" onClick={() => addSet(ei)}>+ {t('workout.addSet')}</button>
              <button
                className="btn small"
                disabled={entry.timed || entry.distance || entry.sets.filter((s) => s.warmup).length >= MAX_WARMUPS}
                onClick={() => addWarmup(ei)}
              >
                + {t('workout.warmup')}
              </button>
              {!entry.distance && <button className="btn small" onClick={() => setPlateEntry(ei)}>{t('workout.plates')}</button>}
              {ex && !hasCompletedWork(entry) && (
                <button className="btn small" onClick={() => setSwapEntryIdx(ei)}>{t('workout.swap')}</button>
              )}
              <button
                className="btn small"
                aria-label={t('workout.moveUpAria', { name: exNameOf(byId, entry.exId) })}
                disabled={ei === 0}
                onClick={() => moveCard(ei, -1)}
              >
                <span aria-hidden="true">↑ </span>{t('workout.moveUp')}
              </button>
              <button
                className="btn small"
                aria-label={t('workout.moveDownAria', { name: exNameOf(byId, entry.exId) })}
                disabled={ei === active.entries.length - 1}
                onClick={() => moveCard(ei, 1)}
              >
                <span aria-hidden="true">↓ </span>{t('workout.moveDown')}
              </button>
              {ei > 0 && (
                <button
                  className={`chip${entry.linked ? ' on' : ''}`}
                  aria-pressed={!!entry.linked}
                  onClick={() => toggleSuperset(ei)}
                >
                  {t('workout.supersetWithPrev')}
                </button>
              )}
              <button
                className={`chip${entry.unilateral ? ' on' : ''}`}
                aria-pressed={!!entry.unilateral}
                disabled={!!entry.distance}
                onClick={() => toggleUnilateral(ei)}
              >
                {t('workout.unilateral')}
              </button>
              <button
                className={`chip${entry.timed ? ' on' : ''}`}
                aria-pressed={!!entry.timed}
                disabled={hasCompletedWork(entry) || !!entry.distance}
                onClick={() => toggleTimed(ei)}
              >
                {t('workout.timed')}
              </button>
              <button
                className={`chip${entry.distance ? ' on' : ''}`}
                aria-pressed={!!entry.distance}
                disabled={hasCompletedWork(entry)}
                onClick={() => toggleDistance(ei)}
              >
                {t('workout.distance')}
              </button>
              <button
                className={`chip${entry.note ? ' on' : ''}`}
                aria-pressed={noteOpen.has(ei) || !!entry.note}
                onClick={() =>
                  setNoteOpen((s) => {
                    const next = new Set(s)
                    if (next.has(ei)) next.delete(ei)
                    else next.add(ei)
                    return next
                  })
                }
              >
                {t('workout.note')}
              </button>
            </div>
            {hasCompletedWork(entry) && (
              <div className="sub exswaphint">{t('workout.swapLocked')}</div>
            )}
          </div>
        )
      })}

      {active.entries.length === 0 && (
        <div className="card">
          <p className="sub" style={{ margin: 0 }}>{t('workout.empty')}</p>
        </div>
      )}
      <button className={`btn block${active.entries.length === 0 ? ' primary' : ''}`} onClick={() => setPicking(true)}>+ {t('workout.addExercise')}</button>
      <button className="btn primary block wk-finish" onClick={finish}>{t('workout.finish')} ✓</button>

      {restEnds && <RestTimer endsAt={restEnds} onChange={setRestEnds} />}

      <BottomSheet open={picking} onClose={() => setPicking(false)} title={t('workout.addExercise')}>
        <ExerciseBrowser
          actionLabel={t('workout.add')}
          onSelect={(ex) => {
            addExerciseToActive(ex.id, {
              side: isUnilateralName(ex.name),
              bw: isBodyOnly(ex),
              // Adı süreliyse süreli; değilse undefined: egzersizin son seansı süreliyse oradan miras alınır.
              timed: isTimedName(ex.name) || undefined,
              // Koşu, bisiklet, kürek gibi adlar mesafe egzersizi gelir; değilse son seansa bakılır.
              distance: isDistanceName(ex.name) || undefined,
            })
            setPicking(false)
          }}
        />
      </BottomSheet>

      <BottomSheet open={swapEntryIdx !== null} onClose={() => setSwapEntryIdx(null)} title={t('workout.swapTitle')}>
        {swapEntryIdx !== null && active.entries[swapEntryIdx] && byId.get(active.entries[swapEntryIdx].exId) && (
          <SwapSheet
            current={byId.get(active.entries[swapEntryIdx].exId)!}
            excludeIds={new Set(active.entries.map((e) => e.exId))}
            onSelect={(next) => {
              swapExercise(
                swapEntryIdx,
                next.id,
                isUnilateralName(next.name),
                isBodyOnly(next),
                isTimedName(next.name) || undefined,
                isDistanceName(next.name) || undefined,
                stepFor(next.equipment, useStore.getState().settings),
              )
              setSwapEntryIdx(null)
            }}
          />
        )}
      </BottomSheet>

      <BottomSheet open={plateEntry !== null} onClose={() => setPlateEntry(null)} title={t('workout.plateCalc')}>
        {plateEntry !== null && active.entries[plateEntry] && (
          <PlateCalculator
            initialKg={plateTargets(active.entries[plateEntry].sets).initial}
            weights={plateTargets(active.entries[plateEntry].sets).weights}
          />
        )}
      </BottomSheet>

      <BottomSheet open={menu} onClose={() => setMenu(false)} title={t('workout.menuTitle')}>
        <div className="stack">
          <label className="field">
            <span className="sub">{t('workout.workoutNote')}</span>
            <textarea
              className="input"
              rows={3}
              maxLength={NOTE_MAX}
              value={active.note ?? ''}
              onChange={(e) => setWorkoutNote(e.target.value)}
            />
          </label>
          <button
            className="btn danger block"
            onClick={() => {
              if (confirm(t('workout.discardConfirm'))) {
                discardActiveWithUndo(restEnds)
                setRestEnds(null)
                setMenu(false)
              }
            }}
          >
            {t('workout.discard')}
          </button>
        </div>
      </BottomSheet>
    </div>
  )
}
