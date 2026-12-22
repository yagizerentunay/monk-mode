import { expect, test, type Page } from '@playwright/test'
import { fingerprint } from '../src/lib/backupReminder.ts'
import { BENCH, readState, seed, stateWithRoutine } from './seed.ts'

const MONDAY = new Date('2026-12-21T10:00:00+03:00')

async function finish(page: Page): Promise<void> {
  page.once('dialog', (d) => void d.accept())
  await page.getByRole('button', { name: /^Bitir/ }).click()
  await expect(page.getByRole('button', { name: 'Ana sayfaya dön' })).toBeVisible()
}

test('hazır program: günler seçili gelir, Ana Sayfa o gün sıradaki rutini gösterir ve sıra ilerler', async ({ page }) => {
  await page.clock.setFixedTime(MONDAY)
  await page.goto('./#/plan')
  await page.getByRole('tab', { name: 'Rutinler' }).click()
  await page.getByRole('button', { name: 'Başlangıç şablonları' }).click()
  await page.locator('[data-template="full-body"]').getByRole('button', { name: '2 rutini ekle' }).click()

  const sheet = page.getByRole('dialog', { name: 'Antrenman günlerini seç' })
  await expect(sheet.locator('.program-days [aria-pressed="true"]')).toHaveCount(3)
  await sheet.getByRole('button', { name: 'Programı kaydet' }).click()
  await expect(page.getByText('Program kaydedildi')).toBeVisible()

  await page.getByRole('tab', { name: 'Haftalık program' }).click()
  await expect(page.getByRole('button', { name: 'Pazartesi', exact: true })).toContainText('Full Body A')
  await expect(page.getByRole('button', { name: 'Çarşamba', exact: true })).toContainText('Full Body B')
  await expect(page.getByRole('button', { name: 'Cuma', exact: true })).toContainText('Full Body A')
  await expect(page.getByRole('button', { name: 'Salı', exact: true })).toContainText('Dinlenme')

  await page.goto('./#/')
  await expect(page.getByText('Bugünün antrenmanı')).toBeVisible()
  await expect(page.locator('.hero-title')).toHaveText('Full Body A')

  // A yapılınca çarşamba B olur; yenilemede program korunur.
  const state = await readState(page)
  state.workouts = [{ id: 'w', d: '2026-12-21', start: MONDAY.getTime(), name: 'Full Body A', routineId: state.routines[0].id, entries: [] }]
  await seed(page, JSON.stringify(state))
  await page.clock.setFixedTime(new Date('2026-12-23T10:00:00+03:00'))
  await page.reload()
  await expect(page.locator('.hero-title')).toHaveText('Full Body B')
})

test('program düzenleme: sıra değişir, sabit gün korunur, kaldırma geri alınır', async ({ page }) => {
  await page.clock.setFixedTime(MONDAY)
  const s = stateWithRoutine()
  s.routines.push({ ...s.routines[0], id: 'r-pull', name: 'E2E Pull' })
  s.week = { 2: 'r-push' }
  await seed(page, JSON.stringify(s))
  await page.goto('./#/plan')
  await page.getByRole('button', { name: 'Program kur' }).click()
  const sheet = page.getByRole('dialog')
  await expect(sheet.getByText(/Sal E2E Push/)).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Programı kaydet' })).toBeDisabled()
  await sheet.getByRole('button', { name: 'Pazartesi' }).click()
  await sheet.getByRole('button', { name: 'E2E Pull yukarı taşı' }).click()
  await sheet.getByRole('button', { name: 'Programı kaydet' }).click()
  await expect(page.getByRole('button', { name: 'Pazartesi', exact: true })).toContainText('E2E Pull')
  expect(await readState(page)).toMatchObject({ week: { 1: '@next', 2: 'r-push' }, rotation: ['r-pull', 'r-push'] })

  await page.getByRole('button', { name: 'Düzenle' }).first().click()
  await page.getByRole('button', { name: 'Programı kaldır' }).click()
  expect((await readState(page)).week).toEqual({ 2: 'r-push' })
  await page.getByRole('button', { name: 'Geri al' }).click()
  expect((await readState(page)).week).toEqual({ 1: '@next', 2: 'r-push' })
})

test('seansta eklenen set rutine kaydedilir ve geri alınır', async ({ page }) => {
  await seed(page, JSON.stringify(stateWithRoutine()))
  await page.goto('./#/workout')
  await page.getByRole('button', { name: /E2E Push/ }).click()
  await page.getByRole('button', { name: '+ Set ekle' }).click()
  await page.getByRole('button', { name: 'Seti tamamla' }).first().click()
  await finish(page)
  await expect(page.getByText(/2 set yerine 3 set/)).toBeVisible()
  await page.getByRole('button', { name: 'Rutine kaydet' }).click()
  await expect(page.getByText('✓ E2E Push güncellendi')).toBeVisible()
  expect((await readState(page)).routines[0].ex[0].sets).toBe(3)
  await page.getByRole('button', { name: 'Geri al' }).click()
  await expect(page.getByRole('button', { name: 'Rutine kaydet' })).toBeVisible()
  expect((await readState(page)).routines[0].ex[0].sets).toBe(2)
})

test('serbest antrenman özetten rutin olur ve antrenman ona bağlanır', async ({ page }) => {
  const s = stateWithRoutine()
  s.routines = []
  s.active = { id: 'w-free', d: '2026-12-21', start: Date.now() - 6e5, name: 'Serbest antrenman', entries: [{ exId: BENCH, sets: [{ w: 60, r: 8, done: true }, { w: 60, r: 7, done: true }] }] }
  await seed(page, JSON.stringify(s))
  await page.goto('./#/workout')
  await page.getByRole('button', { name: /^Bitir/ }).click()
  await page.getByRole('button', { name: 'Rutin olarak kaydet' }).click()
  await page.getByLabel('Rutin adı').fill('Göğüs')
  await page.getByRole('button', { name: 'Rutin olarak kaydet' }).click()
  await expect(page.getByText('Rutin oluşturuldu: Göğüs')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Rutin olarak kaydet' })).toHaveCount(0)
  const after = await readState(page)
  expect(after.routines[0]).toMatchObject({ name: 'Göğüs', ex: [{ exId: BENCH, sets: 2, reps: 7, weight: 60 }] })
  expect(after.workouts[0].routineId).toBe(after.routines[0].id)
})

test('hedefi ve programı olan, yedeği güncel kullanıcıya yedek hatırlatması çıkmaz', async ({ page }) => {
  const s = stateWithRoutine()
  s.week = { 1: '@next' }
  s.rotation = ['r-push']
  s.goals = [{ id: 'g', exId: BENCH, target: 100, by: '2099-01-01', created: '2026-01-01' }]
  s.workouts = [{ id: 'w', d: '2026-01-05', start: Date.parse('2026-01-05T10:00:00Z'), name: 'A', entries: [{ exId: BENCH, sets: [{ w: 60, r: 8, done: true }] }] }]
  s.settings = { ...s.settings, lastBackupAt: Date.parse('2026-01-06T10:00:00Z'), lastBackupHash: fingerprint(s) }
  await seed(page, JSON.stringify(s))
  await expect(page.locator('.weekstrip')).toBeVisible()
  await expect(page.getByText(/yedek/i)).toHaveCount(0)
})
