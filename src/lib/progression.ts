import { t } from '../i18n/index.ts'
import type { ExCfg, ProgressionRule, SetEntry, WorkoutEntry } from '../store/schema.ts'
import { MAX_TIMED_SEC, TIMED_STEP_SEC } from './timed.ts'

export interface Prescription {
  /** Önerilen çalışma ağırlığı (kg). */
  w: number
  /** Önerilen hedef tekrar (süreli ve mesafe egzersizinde hedef süre, sn). */
  r: number
  /** Mesafe egzersizinde hedef mesafe (m); diğerlerinde yok. */
  m?: number
  /** Bu öneriyi doğuran gerekçe, arayüzde ipucu olarak gösterilir. */
  reason: 'plan' | 'increase' | 'repeat' | 'add-rep' | 'add-sec' | 'confirm' | 'need-rir' | 'assist-rep' | 'break-hold' | 'break-cut' | 'break-return' | 'deload-hold'
}

/**
 * Antrenman ekranında egzersiz başlığının altındaki kısa gerekçe. Yalnız ağırlık kararını açıklayan
 * durumlar gösterilir; `plan`, `repeat` ve `add-rep` hedef satırından zaten anlaşılır.
 */
export function prescriptionHint(reason: Prescription['reason'], rule?: ProgressionRule, gapDays = 0): string | null {
  switch (reason) {
    case 'increase':
      return rule === 'fast' ? t('progression.increasedFast') : t('progression.increased')
    case 'confirm':
      return t('progression.confirm')
    case 'need-rir':
      return t('progression.needRir')
    case 'assist-rep':
      return t('progression.assistRep')
    case 'break-hold':
      return t('progression.breakHold', { n: gapDays })
    case 'break-cut':
      return t('progression.breakCut', { n: gapDays })
    case 'break-return':
      return t('progression.breakReturn')
    default:
      return null
  }
}

/** Artış için her çalışma setinde istenen en düşük RIR (kullanıcının koçluk kuralı). */
export const MIN_RIR = 2

/**
 * Uzun ara eşikleri (gün, egzersizin son seansından bu yana). Tanı değil, temkinli pratik eşiklerdir:
 * 2 haftadan sonra artış yapılmaz, 4 haftadan sonra ağırlık %10, 8 haftadan sonra %20 düşürülür.
 */
export const BREAK_HOLD_DAYS = 14
export const BREAK_CUT_DAYS = 28
export const BREAK_LONG_DAYS = 56
const BREAK_CUT = 0.1
const BREAK_LONG_CUT = 0.2
/** Artış adımı girilmemiş (0) egzersizde düşüş ve dönüş için kullanılan adım (kg). */
const FALLBACK_STEP = 2.5

export interface PrescribeOptions {
  /** `last`ten önceki karşılaştırılabilir kayıt; temkinli kuralda onay seansı olarak aranır. */
  prev?: WorkoutEntry
  /** Ayarlardaki kural; undefined = 'cautious'. */
  rule?: ProgressionRule
  /** Egzersizin son seansından bu yana geçen gün (deload seansları dahil). */
  gapDays?: number
  /** Uzun aradan önceki üst çalışma yükü; dönüş sürüyorsa verilir (bkz. lib/workout.ts planFromHistory). */
  returnTo?: number
  /** Seans planlı deload haftasında: yük ve tekrar artmaz. */
  deload?: boolean
}

/** İlerleme yalnız asıl çalışma setlerine bakar: ısınma ve dropsetler hedefi tutmak zorunda değildir. */
function workSets(entry: WorkoutEntry): SetEntry[] {
  return entry.sets.filter((s) => !s.warmup && !s.drop)
}

/** Seans, hedeflenen tüm çalışma setlerini tamamladı mı? */
function completedAll(entry: WorkoutEntry, targetSets: number): boolean {
  const sets = workSets(entry)
  return sets.length >= targetSets && sets.every((s) => s.done)
}

type TopStatus = 'miss' | 'no-rir' | 'ok'

/**
 * Seans "üst sınırda mıydı?": tüm hedef çalışma setleri yapılmış, hepsi `top` tekrarda ve RIR'i en az
 * `MIN_RIR`. RIR'i girilmemiş set başarı sayılmaz: yalnız bu engelse 'no-rir' döner ki arayüz "RIR gir" desin.
 */
function topStatus(entry: WorkoutEntry, targetSets: number, top: number): TopStatus {
  const sets = workSets(entry).filter((s) => s.done)
  if (sets.length === 0 || !completedAll(entry, targetSets)) return 'miss'
  if (!sets.every((s) => s.r >= top)) return 'miss'
  if (sets.some((s) => s.rir !== undefined && s.rir < MIN_RIR)) return 'miss'
  return sets.some((s) => s.rir === undefined) ? 'no-rir' : 'ok'
}

/** İki seans karşılaştırılabilir mi: aynı çalışma seti sayısı ve aynı üst çalışma yükü. */
function sameLoadAndSets(a: WorkoutEntry, b: WorkoutEntry): boolean {
  const sa = workSets(a).filter((s) => s.done)
  const sb = workSets(b).filter((s) => s.done)
  if (sa.length === 0 || sa.length !== sb.length) return false
  return Math.max(...sa.map((s) => s.w)) === Math.max(...sb.map((s) => s.w))
}

/**
 * Bir sonraki seansın önerisi. Geçmişten türetilir, saklanmaz.
 * `last`, aynı egzersizin son tamamlanmış kaydıdır (yoksa plan kullanılır).
 *
 * Kural 'fast': tek seans üst sınırı tutturunca ağırlık artar. Kural 'cautious' (varsayılan): artış için
 * `last` ve `opts.prev` aynı yükte, aynı set sayısında, üst sınırda ve her sette RIR ≥ 2 olmalıdır;
 * biri eksikse ağırlık korunur ('confirm': bir seans daha, 'need-rir': RIR girilmemiş). Artıştan sonra
 * hedef tekrar aralığın altına döner.
 *
 * Uzun ara (`opts.gapDays`), ara sonrası dönüş (`opts.returnTo`) ve deload haftası (`opts.deload`) bu
 * kuralın önüne geçer. İlerleme kapalıysa ('off') plan aynen kalır.
 */
export function nextPrescription(cfg: ExCfg, last?: WorkoutEntry, opts: PrescribeOptions = {}): Prescription {
  const p = progress(cfg, last, opts)
  if (!last || cfg.distance || p.reason === 'plan') return p
  const sets = workSets(last).filter((s) => s.done)
  const lastW = Math.max(...sets.map((s) => s.w))
  const low = Math.min(...sets.map((s) => s.r))
  const top = cfg.prog === 'linear' ? cfg.reps : Math.max(cfg.repsMax, cfg.reps)
  // Aralığın üstüne bilerek çıkılan yerlerde (süre, asistli tekrar) son değer korunur.
  const open = !!cfg.timed || (!!last.bw && lastW < 0)
  const held = Math.max(cfg.reps, open ? low : Math.min(low, top))
  const gap = opts.gapDays ?? 0
  if (gap >= BREAK_CUT_DAYS) {
    // Ek yük, asist ve süre kendiliğinden düşürülmez; yalnız hedef aralığın altına döner.
    const w = cfg.timed || last.bw ? lastW : cutLoad(lastW, gap >= BREAK_LONG_DAYS ? BREAK_LONG_CUT : BREAK_CUT, cfg.inc)
    return { w, r: cfg.reps, reason: w < lastW ? 'break-cut' : 'break-hold' }
  }
  if (gap >= BREAK_HOLD_DAYS) return { w: lastW, r: held, reason: 'break-hold' }
  if (opts.deload) return { w: lastW, r: held, reason: 'deload-hold' }
  if (opts.returnTo !== undefined && !cfg.timed && !last.bw && lastW < opts.returnTo && readyToReturn(cfg, last, opts.rule)) {
    const step = cfg.inc > 0 ? cfg.inc : FALLBACK_STEP
    const up = Math.max(1, Math.round((opts.returnTo - lastW) / 2 / step)) * step
    return { w: Math.min(opts.returnTo, lastW + up), r: cfg.reps, reason: 'break-return' }
  }
  return p
}

/** Yükü `share` kadar, artış adımının katlarıyla düşürür. Tek adım bile yükün beşte birinden büyükse yük korunur. */
function cutLoad(w: number, share: number, inc: number): number {
  const step = inc > 0 ? inc : FALLBACK_STEP
  const steps = Math.round((w * share) / step) || (step <= w * 0.2 ? 1 : 0)
  return w - steps * step
}

/** Ara sonrası dönüşte bir adım çıkmak için yeterli seans: tüm setler alt sınırda ve (hızlı kural dışında) RIR ≥ 2. */
function readyToReturn(cfg: ExCfg, last: WorkoutEntry, rule: ProgressionRule | undefined): boolean {
  return (
    completedAll(last, cfg.sets) &&
    workSets(last).every((s) => s.r >= cfg.reps && (rule === 'fast' || (s.rir !== undefined && s.rir >= MIN_RIR)))
  )
}

/** Ara ve deload hesaba katılmadan ilerleme kuralı. */
function progress(cfg: ExCfg, last: WorkoutEntry | undefined, opts: PrescribeOptions): Prescription {
  // Mesafe egzersizinde otomatik ilerleme yok: rutin hedefi (mesafe + süre) aynen önerilir.
  if (cfg.distance) return { w: 0, r: cfg.reps, m: cfg.meters ?? 0, reason: 'plan' }
  if (cfg.timed) return prescribeTimed(cfg, last)
  const p = prescribe(cfg, last, opts)
  if (!last?.bw || p.reason === 'plan') return p
  const sets = workSets(last).filter((s) => s.done)
  const lastW = Math.max(...sets.map((s) => s.w))
  if (!(lastW < 0)) return p
  // Asistli (negatif ek yük) harekette asist otomatik değişmez, yalnız tekrar artar (Yağız'ın kararı,
  // 11 Ekim 2026): kural ağırlık artırmaya karar verdiğinde bunun yerine bir tekrar eklenir. Aralığın
  // üstüne çıkmış tekrar hedefi de geri düşürülmez.
  const minReps = Math.min(...sets.map((s) => s.r))
  if (p.reason === 'increase') return { w: lastW, r: minReps + 1, reason: 'assist-rep' }
  return { ...p, r: Math.max(p.r, minReps) }
}

/**
 * Süreli egzersiz (`cfg.timed`; `reps`/`repsMax` saniyedir): ağırlık değişmez (artış `inc` yok sayılır),
 * süre artar. Hedef `T`: doğrusalda `reps`, çiftte `repsMax`. Tüm hedef çalışma setleri yapıldıysa
 * ('off' kapalıysa plan) bir sonraki hedef en kısa tutuş + TIMED_STEP_SEC olur; en kısa tutuş `T`nin
 * altındaysa artış `T`de durur. Yapılmamış set varsa en kısa tutuş (en az plan hedefi) tekrarlanır.
 * RIR ve "iki seans onayı" kuralı süreli sette aranmaz (tekrar yok, ilerleme tek ölçüyle: süre).
 * `last` yalnız süreli kayıt olabilir (bkz. comparableLast).
 */
function prescribeTimed(cfg: ExCfg, last: WorkoutEntry | undefined): Prescription {
  const plan: Prescription = { w: cfg.weight, r: cfg.reps, reason: 'plan' }
  if (!last || cfg.prog === 'off') return plan
  const sets = workSets(last).filter((s) => s.done)
  if (sets.length === 0) return plan
  const lastW = Math.max(...sets.map((s) => s.w))
  const shortest = Math.min(...sets.map((s) => s.r))
  if (!completedAll(last, cfg.sets)) return { w: lastW, r: Math.max(shortest, cfg.reps), reason: 'repeat' }
  const goal = cfg.prog === 'linear' ? cfg.reps : Math.max(cfg.repsMax, cfg.reps)
  const next = shortest < goal ? Math.min(shortest + TIMED_STEP_SEC, goal) : shortest + TIMED_STEP_SEC
  return { w: lastW, r: Math.min(next, MAX_TIMED_SEC), reason: 'add-sec' }
}

function prescribe(cfg: ExCfg, last: WorkoutEntry | undefined, opts: PrescribeOptions): Prescription {
  const plan: Prescription = { w: cfg.weight, r: cfg.reps, reason: 'plan' }
  if (!last || cfg.prog === 'off') return plan

  const sets = workSets(last).filter((s) => s.done)
  if (sets.length === 0) return plan

  const lastW = Math.max(...sets.map((s) => s.w))
  const allDone = completedAll(last, cfg.sets)
  const linear = cfg.prog === 'linear'
  // linear: hedef tekrar üst sınırdır; double: aralığın üstü.
  const top = linear ? cfg.reps : Math.max(cfg.repsMax, cfg.reps)
  const increase: Prescription = { w: lastW + cfg.inc, r: cfg.reps, reason: 'increase' }

  if (opts.rule === 'fast') {
    if (allDone && sets.every((s) => s.r >= top)) return increase
  } else {
    const status = topStatus(last, cfg.sets, top)
    if (status === 'no-rir') return { w: lastW, r: top, reason: 'need-rir' }
    if (status === 'ok') {
      const prev = opts.prev
      if (!prev || !sameLoadAndSets(last, prev)) return { w: lastW, r: top, reason: 'confirm' }
      const prevStatus = topStatus(prev, cfg.sets, top)
      if (prevStatus === 'ok') return increase
      return { w: lastW, r: top, reason: prevStatus === 'no-rir' ? 'need-rir' : 'confirm' }
    }
  }

  if (linear) return { w: lastW, r: cfg.reps, reason: 'repeat' }
  // double progression: aralıkta önce tekrar ekle.
  const minReps = Math.min(...sets.map((s) => s.r))
  if (allDone && minReps < top) return { w: lastW, r: Math.min(minReps + 1, top), reason: 'add-rep' }
  // Üst sınırda ama RIR < 2: tekrar eklenecek yer yok, aynı hedefle tekrar.
  if (allDone) return { w: lastW, r: top, reason: 'repeat' }
  return { w: lastW, r: Math.max(minReps, cfg.reps), reason: 'repeat' }
}
