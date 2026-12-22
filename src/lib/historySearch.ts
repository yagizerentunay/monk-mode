import type { Workout, WorkoutEntry } from '../store/schema.ts'
import { formatDayTitle, MONTH_NAMES, parseDay } from './calendar.ts'
import { foldText, searchWords, type Exercise } from './exercises.ts'

export interface HistoryHit {
  workout: Workout
  /** Aramaya uyan hareketler; yalnız ad, tarih ya da antrenman notu uyduysa boş. */
  entries: WorkoutEntry[]
}

/**
 * Tüm geçmişte arama, yeniden eskiye. Aranan yerler: antrenman adı, tarihi ("ekim 2026", "salı"), notu ve
 * hareketlerin iki dildeki adı, diğer adları ve notu. Her kelime geçmelidir; hareket kelimeleri AYNI
 * harekette aranır ki "bench press", Bench Dip ve Leg Press içeren seansı getirmesin.
 */
export function searchHistory(workouts: readonly Workout[], byId: ReadonlyMap<string, Exercise>, query: string): HistoryHit[] {
  const words = searchWords(query)
  const newest = [...workouts].reverse()
  if (words.length === 0) return newest.map((workout) => ({ workout, entries: [] }))

  const names = new Map<string, string>()
  const nameText = (id: string): string => {
    let text = names.get(id)
    if (text === undefined) {
      const ex = byId.get(id)
      text = foldText(ex ? [ex.name, ex.nameTr ?? '', ...(ex.aliases ?? [])].join(' | ') : id.replace(/_/g, ' '))
      names.set(id, text)
    }
    return text
  }

  const out: HistoryHit[] = []
  for (const workout of newest) {
    const head = foldText([workout.name, formatDayTitle(workout.d), workout.note ?? ''].join(' | '))
    const rest = words.filter((w) => !head.includes(w))
    if (rest.length === 0) {
      out.push({ workout, entries: [] })
      continue
    }
    const entries = workout.entries.filter((e) => {
      const text = `${nameText(e.exId)} | ${foldText(e.note ?? '')}`
      return rest.every((w) => text.includes(w))
    })
    if (entries.length > 0) out.push({ workout, entries })
  }
  return out
}

/** Listeyi aylara böler (sıra korunur): "Aralık 2026". */
export function groupByMonth(hits: readonly HistoryHit[]): { key: string; label: string; hits: HistoryHit[] }[] {
  const out: { key: string; label: string; hits: HistoryHit[] }[] = []
  for (const hit of hits) {
    const key = hit.workout.d.slice(0, 7)
    const last = out[out.length - 1]
    if (last?.key === key) {
      last.hits.push(hit)
      continue
    }
    const d = parseDay(hit.workout.d)
    out.push({ key, label: `${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`, hits: [hit] })
  }
  return out
}
