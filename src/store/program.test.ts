import { beforeEach, describe, expect, it } from 'vitest'
import { NEXT_IN_ROTATION as N } from '../lib/program.ts'
import { migrateWithReport } from './migrate.ts'
import { defaultState, type Routine } from './schema.ts'
import { snapshot, useStore } from './useStore.ts'

const routine = (id: string): Routine => ({ id, name: id, ex: [] })

describe('program: mağaza ve yükleme', () => {
  beforeEach(() => useStore.getState().replaceAll({ ...defaultState(), routines: ['a', 'b', 'c'].map(routine) }))
  const s = () => useStore.getState()

  it('yeni program eski sıra günlerinin yerine geçer, sabit günlere dokunmaz', () => {
    s().assignDay(2, 'c')
    s().setProgram([1, 3], ['a', 'b'])
    s().setProgram([5], ['b', 'a'])
    expect(s().week).toEqual({ 2: 'c', 5: N })
    expect(s().rotation).toEqual(['b', 'a'])
  })

  it('silinen rutin sıradan çıkar, geri alınınca eski yerine döner', () => {
    s().setProgram([1], ['a', 'b', 'c'])
    const b = s().routines[1]
    s().deleteRoutine('b')
    expect(s().rotation).toEqual(['a', 'c'])
    expect(s().week).toEqual({ 1: N })
    s().restoreRoutine(b, 1, [], 1)
    expect(s().rotation).toEqual(['a', 'b', 'c'])
  })

  it('kaydet-yükle programı korur; eski kayıtta sıra boştur, bozuk ve yinelenen kimlik atılır', () => {
    s().setProgram([1, 3], ['a', 'b'])
    const saved = JSON.parse(JSON.stringify(snapshot(s())))
    expect(migrateWithReport(saved).state).toMatchObject({ week: { 1: N, 3: N }, rotation: ['a', 'b'] })
    const { rotation: _r, ...old } = saved
    expect(migrateWithReport(old).state.rotation).toEqual([])
    expect(migrateWithReport({ ...saved, rotation: ['a', 5, null, 'a', 'b'] }).state.rotation).toEqual(['a', 'b'])
  })
})
