import { afterEach, describe, expect, it } from 'vitest'
import { setLanguageSetting } from '../i18n/index.ts'
import type { Workout } from '../store/schema.ts'
import type { Exercise } from './exercises.ts'
import { groupByMonth, searchHistory } from './historySearch.ts'

const ex = (id: string, name: string, nameTr?: string): [string, Exercise] => [
  id,
  { id, name, nameTr, level: '', equipment: null, category: '', primaryMuscles: [], secondaryMuscles: [] },
]
const byId = new Map([ex('bp', 'Barbell Bench Press', 'Halterle Bench Press'), ex('dip', 'Bench Dip'), ex('lp', 'Leg Press'), ex('pu', 'Pull-Up', 'Barfiks')])
const wk = (id: string, d: string, name: string, ids: string[], extra: Partial<Workout> = {}): Workout => ({
  id, d, start: 1, name, entries: ids.map((exId) => ({ exId, sets: [] })), ...extra,
})
const all = [
  wk('a', '2025-10-07', 'Üst Vücut', ['bp', 'pu']),
  wk('b', '2026-10-06', 'Push', ['dip', 'lp'], { note: 'Omuz ağrısı' }),
  wk('c', '2026-12-01', 'Push', ['bp', 'eski_kayit']),
]
const ids = (q: string) => searchHistory(all, byId, q).map((h) => h.workout.id)

afterEach(() => setLanguageSetting('system'))

describe('searchHistory', () => {
  it('boş arama tüm geçmişi yeniden eskiye verir', () => {
    expect(ids('  ')).toEqual(['c', 'b', 'a'])
  })

  it('hareket kelimeleri aynı harekette aranır; iki dil, tire ve aksan farkı önemsiz', () => {
    expect(ids('bench press')).toEqual(['c', 'a'])
    expect(ids('HALTERLE')).toEqual(['c', 'a'])
    expect(ids('pull up')).toEqual(['a'])
    expect(ids('barfıks')).toEqual(['a'])
    expect(searchHistory(all, byId, 'bench press')[0].entries.map((e) => e.exId)).toEqual(['bp'])
  })

  it('ad, tarih ve notta arar; hareketle birlikte daraltır', () => {
    expect(ids('ust vucut')).toEqual(['a'])
    expect(ids('ekim 2026')).toEqual(['b'])
    expect(ids('omuz agrisi')).toEqual(['b'])
    expect(ids('ekim bench press')).toEqual(['a'])
    expect(ids('eski kayit')).toEqual(['c'])
    expect(ids('yok böyle')).toEqual([])
    setLanguageSetting('en')
    expect(ids('october')).toEqual(['b', 'a'])
  })
})

it('groupByMonth sırayı korur', () => {
  expect(groupByMonth(searchHistory(all, byId, '')).map((g) => [g.label, g.hits.length])).toEqual([['Aralık 2026', 1], ['Ekim 2026', 1], ['Ekim 2025', 1]])
})
