import { afterEach, describe, expect, it } from 'vitest'
import exercisesFile from '../../public/data/exercises.json?raw'
import { setExerciseNames, setLanguageSetting } from '../i18n/index.ts'
import { migrate } from '../store/migrate.ts'
import { exName, exNameOf, filterExercises, isDistanceName, nameLang, otherName, sortByShownName, type Exercise } from './exercises.ts'

const library = JSON.parse(exercisesFile) as Exercise[]
const ex = (name: string, nameTr?: string): Exercise => ({
  id: name, name, ...(nameTr ? { nameTr } : {}), level: 'beginner', equipment: null, category: 'strength', primaryMuscles: [], secondaryMuscles: [],
})
const press = ex('Incline Dumbbell Press', 'Eğimli Sehpada Dambıl Press')

afterEach(() => {
  setExerciseNames(undefined)
  setLanguageSetting('system')
})

describe('gösterilen egzersiz adı', () => {
  it('Türkçe arayüzde Türkçe, ayar İngilizceyse ya da arayüz İngilizceyse İngilizce', () => {
    expect(exName(press)).toBe('Eğimli Sehpada Dambıl Press')
    expect(nameLang(press)).toBeUndefined()
    expect(otherName(press)).toBe('Incline Dumbbell Press')
    setExerciseNames('en')
    expect(exName(press)).toBe('Incline Dumbbell Press')
    expect(nameLang(press)).toBe('en')
    expect(otherName(press)).toBe('Eğimli Sehpada Dambıl Press')
    setExerciseNames(undefined)
    setLanguageSetting('en')
    expect(exName(press)).toBe('Incline Dumbbell Press')
  })

  it('Türkçesi olmayan ad İngilizce, bilinmeyen kimlik olduğu gibi kalır', () => {
    expect(exName(ex('Sled Push'))).toBe('Sled Push')
    expect(nameLang(ex('Sled Push'))).toBe('en')
    expect(otherName(ex('Sled Push'))).toBeUndefined()
    expect(exNameOf(new Map(), 'Unknown_Move')).toBe('Unknown_Move')
  })

  it('liste gösterilen ada ve Türkçe alfabeye göre sıralanır', () => {
    expect(sortByShownName([ex('A', 'Şınav'), ex('B', 'Squat'), ex('C', 'Çekiş')]).map(exName)).toEqual(['Çekiş', 'Squat', 'Şınav'])
  })

  it('ayar yalnız en olarak saklanır', () => {
    expect(migrate({ settings: { exerciseNames: 'en' } }).settings.exerciseNames).toBe('en')
    expect(migrate({ settings: { exerciseNames: 'fr' } }).settings.exerciseNames).toBeUndefined()
  })
})

describe('gerçek kütüphanede arama', () => {
  const names = (query: string) => filterExercises(library, { query, muscle: null, equipment: null }).map((e) => e.name)

  it('her kayıtta Türkçe ad ya farklıdır ya hiç yazılmaz', () => {
    expect(library.filter((e) => e.nameTr === e.name)).toEqual([])
    expect(library.filter((e) => e.nameTr).length).toBeGreaterThan(400)
  })

  it('iki dilde, kelime sırasından ve tireden bağımsız bulur', () => {
    expect(names('şınav')).toContain('Weighted Push-Up')
    expect(names('dambıl eğimli')).toContain('Incline Dumbbell Press')
    expect(names('press bench')).toContain('Barbell Bench Press')
    expect(names('pull up').length).toBeGreaterThan(1)
    expect(names('skull crusher')).toContain('Lying Barbell Triceps Extension')
    setExerciseNames('en')
    expect(names('barfiks')).toContain('Chin-Up')
  })
})

it('yeni kardiyo kayıtları mesafe hareketi sayılır, dik çekiş sayılmaz', () => {
  for (const n of ['Stationary Bike (Upright)', 'Recumbent Bike', 'Indoor Rowing', 'Treadmill Running', 'Elliptical Trainer']) expect(isDistanceName(n), n).toBe(true)
  expect(isDistanceName('Barbell Upright Row')).toBe(false)
})
