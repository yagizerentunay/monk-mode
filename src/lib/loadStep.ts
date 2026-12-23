import type { Routine } from '../store/schema.ts'
import { unitToKg, type Unit } from './units.ts'

/** Ağırlık adımı ayrı ayarlanan ekipman grupları. */
export const LOAD_GROUPS = ['barbell', 'dumbbell', 'machine', 'cable'] as const
export type LoadGroup = (typeof LOAD_GROUPS)[number]

/** Grup → salondaki en küçük ağırlık artışı (kg). Eksik grup varsayılanı kullanır. */
export type LoadSteps = Partial<Record<LoadGroup, number>>

export const MAX_LOAD_STEP = 25

/** Varsayılanlar, kendi birimlerinde: dambıllar kg setlerde çoğunlukla 2'şer artar. */
const DEFAULT_STEP: Record<Unit, Record<LoadGroup | 'other', number>> = {
  kg: { barbell: 2.5, dumbbell: 2, machine: 2.5, cable: 2.5, other: 2.5 },
  lb: { barbell: 5, dumbbell: 5, machine: 5, cable: 5, other: 5 },
}

const GROUP_OF: Record<string, LoadGroup> = {
  barbell: 'barbell',
  'e-z curl bar': 'barbell',
  dumbbell: 'dumbbell',
  machine: 'machine',
  cable: 'cable',
}

export interface StepSettings {
  unit: Unit
  loadSteps?: LoadSteps
}

/** Grubun geçerli adımı (kg): kullanıcının ayarı, yoksa birimin varsayılanı. */
export function groupStep(group: LoadGroup, { unit, loadSteps }: StepSettings): number {
  return loadSteps?.[group] ?? unitToKg(DEFAULT_STEP[unit][group], unit)
}

/** Ekipmana göre ağırlık adımı (kg); vücut ağırlığı, bant gibi grupsuz ekipmanda genel varsayılan. */
export function stepFor(equipment: string | null | undefined, settings: StepSettings): number {
  const group = equipment && Object.hasOwn(GROUP_OF, equipment) ? GROUP_OF[equipment] : undefined
  return group ? groupStep(group, settings) : unitToKg(DEFAULT_STEP[settings.unit].other, settings.unit)
}

/** Kayıtlı ayarı doğrular: bilinen gruplar, 0'dan büyük ve en çok MAX_LOAD_STEP; geçerli değer yoksa undefined. */
export function cleanLoadSteps(raw: unknown): LoadSteps | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const out: LoadSteps = {}
  for (const g of LOAD_GROUPS) {
    const v = Object.hasOwn(raw, g) ? (raw as Record<string, unknown>)[g] : undefined
    if (typeof v === 'number' && v > 0 && v <= MAX_LOAD_STEP) out[g] = v
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * Rutinlerdeki artışları ekipman adımına çeker; yalnız değişen rutinler ve değişen egzersiz sayısı döner.
 * Süreli, mesafe ve vücut ağırlığı egzersizleri, artışı 0 olanlar (bilerek sabit) ve ekipmanı dört grupta
 * olmayanlar değişmez.
 */
export function applySteps(
  routines: readonly Routine[],
  equipmentOf: (exId: string) => string | null | undefined,
  settings: StepSettings,
): { routines: Routine[]; count: number } {
  const changed: Routine[] = []
  let count = 0
  for (const r of routines) {
    let n = 0
    const ex = r.ex.map((c) => {
      const equipment = equipmentOf(c.exId)
      if (c.timed || c.distance || c.bw || !(c.inc > 0) || !equipment || !Object.hasOwn(GROUP_OF, equipment)) return c
      const inc = stepFor(equipment, settings)
      if (Math.abs(inc - c.inc) < 0.01) return c
      n++
      return { ...c, inc }
    })
    if (n > 0) changed.push({ ...r, ex })
    count += n
  }
  return { routines: changed, count }
}
