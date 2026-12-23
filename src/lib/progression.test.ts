import { describe, expect, it } from 'vitest'
import type { ExCfg, SetEntry, WorkoutEntry } from '../store/schema.ts'
import { nextPrescription as prescribe, prescriptionHint, type PrescribeOptions } from './progression.ts'

const cfg = (over: Partial<ExCfg> = {}): ExCfg => ({
  exId: 'squat',
  sets: 3,
  reps: 5,
  weight: 60,
  prog: 'linear',
  inc: 2.5,
  repsMax: 8,
  ...over,
})

/** Önceki testler tek seanslık (hızlı) kuralı sınar; temkinli kural aşağıda ayrıca. */
const nextPrescription = (c: ExCfg, last?: WorkoutEntry, opts: PrescribeOptions = { rule: 'fast' }) =>
  prescribe(c, last, opts)

const set = (w: number, r: number, done = true): SetEntry => ({ w, r, done })
const entry = (...sets: SetEntry[]): WorkoutEntry => ({ exId: 'squat', sets })

describe('nextPrescription', () => {
  it('geçmiş yokken planı verir', () => {
    expect(nextPrescription(cfg())).toEqual({ w: 60, r: 5, reason: 'plan' })
  })

  it('progression kapalıyken planı verir', () => {
    const last = entry(set(100, 5), set(100, 5), set(100, 5))
    expect(nextPrescription(cfg({ prog: 'off' }), last).reason).toBe('plan')
  })

  it('linear: tüm tekrarlar tamamsa ağırlığı artırır', () => {
    const last = entry(set(60, 5), set(60, 5), set(60, 5))
    expect(nextPrescription(cfg(), last)).toEqual({ w: 62.5, r: 5, reason: 'increase' })
  })

  it('linear: tekrar tutmadıysa ağırlığı korur', () => {
    const last = entry(set(60, 5), set(60, 4), set(60, 3))
    expect(nextPrescription(cfg(), last)).toEqual({ w: 60, r: 5, reason: 'repeat' })
  })

  it('linear: eksik set sayısı artışı engeller', () => {
    const last = entry(set(60, 5), set(60, 5))
    expect(nextPrescription(cfg(), last).reason).toBe('repeat')
  })

  it('linear: tamamlanmamış set artışı engeller', () => {
    const last = entry(set(60, 5), set(60, 5), set(60, 5, false))
    expect(nextPrescription(cfg(), last).reason).toBe('repeat')
  })

  it('ısınma setlerini saymaz', () => {
    const last = entry({ ...set(20, 5), warmup: true }, set(60, 5), set(60, 5), set(60, 5))
    expect(nextPrescription(cfg(), last).w).toBe(62.5)
  })

  it('dropsetleri yok sayar: hafif, az tekrarlı drop ilerlemeyi engellemez ve ağırlığı düşürmez', () => {
    const last = entry(set(60, 5), set(60, 5), set(60, 5), { w: 47.5, r: 3, done: true, drop: true })
    expect(nextPrescription(cfg(), last)).toEqual({ w: 62.5, r: 5, reason: 'increase' })
  })

  it('ısınma ve dropsetler çalışma seti sayısına eklenmez', () => {
    // 3 set hedefi, yalnız 2 asıl set + 1 drop yapılmış: eksik sayılmalı
    const last = entry(set(60, 5), set(60, 5), { w: 47.5, r: 5, done: true, drop: true })
    expect(nextPrescription(cfg(), last).reason).toBe('repeat')
  })

  it('double: üst sınıra ulaşılınca ağırlık artar ve tekrar sıfırlanır', () => {
    const last = entry(set(60, 8), set(60, 8), set(60, 8))
    expect(nextPrescription(cfg({ prog: 'double' }), last)).toEqual({
      w: 62.5,
      r: 5,
      reason: 'increase',
    })
  })

  it('double: aralık içindeyse en zayıf sete göre bir tekrar ekler', () => {
    const last = entry(set(60, 6), set(60, 5), set(60, 5))
    expect(nextPrescription(cfg({ prog: 'double' }), last)).toEqual({
      w: 60,
      r: 6,
      reason: 'add-rep',
    })
  })
})

describe('nextPrescription: temkinli kural (varsayılan)', () => {
  const rset = (w: number, r: number, rir?: number): SetEntry => ({ w, r, done: true, ...(rir === undefined ? {} : { rir }) })
  const three = (w: number, r: number, rir?: number) => entry(rset(w, r, rir), rset(w, r, rir), rset(w, r, rir))
  const good = three(60, 5, 2)

  it('tek başarılı seans yetmez: ağırlığı korur ve onay ister', () => {
    expect(nextPrescription(cfg(), good, {})).toEqual({ w: 60, r: 5, reason: 'confirm' })
    expect(nextPrescription(cfg(), good, { prev: three(60, 4, 2) }).reason).toBe('confirm')
  })

  it('kural verilmezse temkinli sayılır; iki başarılı seanstan sonra artırır', () => {
    expect(nextPrescription(cfg(), good, { prev: three(60, 5, 3) })).toEqual({ w: 62.5, r: 5, reason: 'increase' })
    expect(nextPrescription(cfg(), good, { prev: good, rule: 'cautious' }).reason).toBe('increase')
  })

  it('RIR 2den düşük set artışı engeller (son ya da önceki seansta)', () => {
    const low = entry(rset(60, 5, 2), rset(60, 5, 1), rset(60, 5, 2))
    expect(nextPrescription(cfg(), low, { prev: good }).reason).toBe('repeat')
    expect(nextPrescription(cfg(), good, { prev: low }).reason).toBe('confirm')
  })

  it('RIR girilmemiş seans başarı sayılmaz: need-rir (son ya da önceki seans)', () => {
    const noRir = three(60, 5)
    expect(nextPrescription(cfg(), noRir, { prev: good })).toEqual({ w: 60, r: 5, reason: 'need-rir' })
    expect(nextPrescription(cfg(), good, { prev: noRir }).reason).toBe('need-rir')
    expect(nextPrescription(cfg(), entry(rset(60, 5, 2), rset(60, 5), rset(60, 5, 2)), { prev: good }).reason).toBe('need-rir')
  })

  it('iki seans farklı yükteyse ya da farklı set sayısındaysa artmaz', () => {
    expect(nextPrescription(cfg(), good, { prev: three(57.5, 5, 2) }).reason).toBe('confirm')
    const twoSets = entry(rset(60, 5, 2), rset(60, 5, 2))
    expect(nextPrescription(cfg({ sets: 2 }), twoSets, { prev: good }).reason).toBe('confirm')
  })

  it('eksik set sayısı ya da tamamlanmamış set başarı sayılmaz', () => {
    expect(nextPrescription(cfg(), entry(rset(60, 5, 2), rset(60, 5, 2)), { prev: good }).reason).toBe('repeat')
    expect(nextPrescription(cfg(), entry(rset(60, 5, 2), rset(60, 5, 2), set(60, 5, false)), { prev: good }).reason).toBe('repeat')
  })

  it('ısınma ve dropsetler RIR/tekrar koşuluna girmez', () => {
    const withExtras = entry(
      { ...set(20, 5), warmup: true },
      rset(60, 5, 2),
      rset(60, 5, 2),
      rset(60, 5, 2),
      { w: 47.5, r: 3, done: true, drop: true },
    )
    expect(nextPrescription(cfg(), withExtras, { prev: withExtras }).reason).toBe('increase')
  })

  it('hızlı kural tek seansla artırır ve prev/RIR aramaz', () => {
    expect(nextPrescription(cfg(), three(60, 5), { rule: 'fast' })).toEqual({ w: 62.5, r: 5, reason: 'increase' })
    expect(nextPrescription(cfg(), three(60, 5, 0), { rule: 'fast', prev: three(50, 5) }).reason).toBe('increase')
  })

  it('double: tekrar ekleme eskisi gibi (RIR aranmaz), üst sınırda onay beklenir', () => {
    const d = cfg({ prog: 'double' })
    expect(nextPrescription(d, entry(rset(60, 6), rset(60, 5), rset(60, 5)), {})).toEqual({ w: 60, r: 6, reason: 'add-rep' })
    expect(nextPrescription(d, three(60, 8, 2), {})).toEqual({ w: 60, r: 8, reason: 'confirm' })
    expect(nextPrescription(d, three(60, 8, 2), { prev: three(60, 8, 3) })).toEqual({ w: 62.5, r: 5, reason: 'increase' })
    expect(nextPrescription(d, three(60, 8, 1), { prev: three(60, 8, 3) })).toEqual({ w: 60, r: 8, reason: 'repeat' })
  })
})

describe('prescriptionHint', () => {
  it('yalnız ağırlık kararını açıklayan durumlarda metin verir', () => {
    expect(prescriptionHint('plan')).toBeNull()
    expect(prescriptionHint('repeat')).toBeNull()
    expect(prescriptionHint('add-rep')).toBeNull()
    expect(prescriptionHint('confirm')).toMatch(/bir seans daha/i)
    expect(prescriptionHint('need-rir')).toMatch(/RIR/)
  })

  it('artış metni kurala göre değişir', () => {
    expect(prescriptionHint('increase')).toMatch(/iki seans/)
    expect(prescriptionHint('increase', 'fast')).toMatch(/geçen seans/)
  })
})

describe('asistli hareket: yalnız tekrar artar', () => {
  const assisted = (r: number, rir?: number): WorkoutEntry => ({
    exId: 'pullup',
    bw: true,
    bwKg: 80,
    sets: [
      { w: -20, r, done: true, ...(rir !== undefined ? { rir } : {}) },
      { w: -20, r, done: true, ...(rir !== undefined ? { rir } : {}) },
    ],
  })
  const c = cfg({ exId: 'pullup', sets: 2, reps: 5, repsMax: 8, weight: -20, prog: 'double', inc: 2.5, bw: true })

  it('kural artış derken asist aynı kalır, bir tekrar eklenir', () => {
    expect(prescribe(c, assisted(8, 2), { prev: assisted(8, 2) })).toEqual({ w: -20, r: 9, reason: 'assist-rep' })
    expect(prescribe(c, assisted(8), { rule: 'fast' })).toEqual({ w: -20, r: 9, reason: 'assist-rep' })
  })

  it('aralığın üstüne çıkmış tekrar hedefi geri düşmez ve sürer', () => {
    expect(prescribe(c, assisted(10, 3), { prev: assisted(10, 3) })).toEqual({ w: -20, r: 11, reason: 'assist-rep' })
    expect(prescribe(c, assisted(10, 3), { prev: assisted(7, 3) })).toMatchObject({ w: -20, r: 10, reason: 'confirm' })
  })

  it('aralık içinde çift ilerleme aynen tekrar ekler', () => {
    expect(prescribe(c, assisted(6))).toEqual({ w: -20, r: 7, reason: 'add-rep' })
  })

  it('ek yüklü ya da saf vücut ağırlığı hareketinde ağırlık yine artar', () => {
    const weighted: WorkoutEntry = { exId: 'dips', bw: true, bwKg: 80, sets: [{ w: 10, r: 8, done: true, rir: 2 }, { w: 10, r: 8, done: true, rir: 2 }] }
    const cw = cfg({ exId: 'dips', sets: 2, reps: 5, repsMax: 8, weight: 10, prog: 'double', inc: 2.5, bw: true })
    expect(prescribe(cw, weighted, { prev: weighted }).reason).toBe('increase')
  })

  it('gerekçe metni', () => {
    expect(prescriptionHint('assist-rep')).toMatch(/asist aynı kalır/)
  })
})

describe('uzun ara ve deload haftası', () => {
  const c = cfg({ prog: 'double', reps: 8, repsMax: 12 })
  const ok = (w: number, r = 12, rir: number | undefined = 2): WorkoutEntry =>
    entry(...Array.from({ length: 3 }, () => ({ w, r, done: true, rir })))
  const after = (gapDays: number, w = 60, over: Partial<ExCfg> = {}) => prescribe({ ...c, ...over }, ok(w), { prev: ok(w), gapDays })

  it('13 güne kadar artırır, 14. günden sonra ağırlığı ve tekrarı korur', () => {
    expect(after(13)).toEqual({ w: 62.5, r: 8, reason: 'increase' })
    expect(after(14)).toEqual({ w: 60, r: 12, reason: 'break-hold' })
    expect(after(27).reason).toBe('break-hold')
  })

  it('28 günden sonra %10, 56 günden sonra %20 düşürür; adımın katlarında kalır', () => {
    expect(after(28)).toEqual({ w: 55, r: 8, reason: 'break-cut' })
    expect(after(56)).toEqual({ w: 47.5, r: 8, reason: 'break-cut' })
    expect(after(28, 14, { inc: 2 }).w).toBe(12)
  })

  it('tek adım yükün beşte birinden büyükse düşürmez, yalnız tekrar başa döner', () => {
    expect(after(28, 4, { inc: 2 })).toEqual({ w: 4, r: 8, reason: 'break-hold' })
    expect(after(28, 0)).toEqual({ w: 0, r: 8, reason: 'break-hold' })
  })

  it('hızlı kuralda da geçerlidir; ilerleme kapalıysa plan kalır', () => {
    expect(prescribe(c, ok(60), { rule: 'fast', gapDays: 30 }).reason).toBe('break-cut')
    expect(after(30, 60, { prog: 'off' }).reason).toBe('plan')
  })

  it('ek yük, asist ve süre kendiliğinden düşmez', () => {
    const bw = (w: number): WorkoutEntry => ({ ...ok(w), bw: true, bwKg: 67 })
    expect(prescribe({ ...c, bw: true }, bw(10), { gapDays: 30 })).toEqual({ w: 10, r: 8, reason: 'break-hold' })
    expect(prescribe({ ...c, bw: true }, bw(-20), { gapDays: 30 })).toEqual({ w: -20, r: 8, reason: 'break-hold' })
    const hold: WorkoutEntry = { ...ok(0, 60), timed: true }
    expect(prescribe(cfg({ prog: 'double', timed: true, reps: 30, repsMax: 60 }), hold, { gapDays: 30 })).toEqual({ w: 0, r: 30, reason: 'break-hold' })
  })

  it('dönüşte her iyi seans kalan farkın yarısını kapatır ve eski yükü aşmaz', () => {
    const back = (w: number, r = 8, rir: number | undefined = 2) => prescribe(c, ok(w, r, rir), { returnTo: 60 })
    expect(back(47.5)).toEqual({ w: 55, r: 8, reason: 'break-return' })
    expect(back(55)).toEqual({ w: 57.5, r: 8, reason: 'break-return' })
    expect(back(59)).toEqual({ w: 60, r: 8, reason: 'break-return' })
    expect(back(60).reason).toBe('add-rep')
  })

  it('zorlanılan ya da RIR girilmemiş seans dönüşü hızlandırmaz', () => {
    expect(prescribe(c, ok(50, 8, 0), { returnTo: 60 }).reason).toBe('add-rep')
    expect(prescribe(c, entry(set(50, 8), set(50, 8), set(50, 8)), { returnTo: 60 }).reason).toBe('add-rep')
    expect(prescribe(c, entry(set(50, 8), set(50, 8), set(50, 8)), { returnTo: 60, rule: 'fast' }).reason).toBe('break-return')
  })

  it('deload haftasında yük ve tekrar artmaz', () => {
    expect(prescribe(c, ok(60), { prev: ok(60), deload: true })).toEqual({ w: 60, r: 12, reason: 'deload-hold' })
    expect(prescribe(c, ok(60, 9), { deload: true })).toEqual({ w: 60, r: 9, reason: 'deload-hold' })
  })

  it('gerekçeler görünür; deload kendi satırını gösterdiği için ayrıca yazmaz', () => {
    expect(prescriptionHint('break-cut', undefined, 30)).toContain('30 gün ara verdin')
    expect(prescriptionHint('break-hold', undefined, 15)).toContain('15 gündür')
    expect(prescriptionHint('break-return')).toBeTruthy()
    expect(prescriptionHint('deload-hold')).toBeNull()
  })
})
