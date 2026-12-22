import { expect, test } from '@playwright/test'
import { BENCH, seed, stateWithRoutine } from './seed.ts'

// Saat sabit: 24 Aralık 2026 Perşembe. Hafta 21 Aralık'ta başlar.
const NOW = new Date('2026-12-24T12:00:00+03:00')
const CURL = 'Barbell_Curl'

const at = (d: string) => new Date(`${d}T09:00:00+03:00`).getTime()
const workout = (id: string, d: string, name: string, exId: string, w: number, note?: string) => ({
  id, d, start: at(d), end: at(d) + 45 * 60_000, name, note,
  entries: [{ exId, sets: [{ w, r: 5, done: true }, { w, r: 5, done: true }] }],
})

function state(): string {
  const s = stateWithRoutine()
  s.workouts = [
    // 35 eski antrenman: Analiz'deki kısa listede görünmez, sayfalama da sınanır.
    ...Array.from({ length: 35 }, (_, i) => workout(`old${i}`, `2025-0${1 + Math.floor(i / 9)}-${String(1 + (i % 9) * 3).padStart(2, '0')}`, `Eski ${i}`, CURL, 20)),
    workout('p1', '2026-12-14', 'Geçen Push', BENCH, 60),
    workout('p2', '2026-12-20', 'Geçen Pazar', BENCH, 60),
    workout('c1', '2026-12-21', 'Bu Hafta A', BENCH, 60),
    workout('c2', '2026-12-23', 'Bu Hafta B', BENCH, 65, 'Omuz ağrısı'),
  ]
  return JSON.stringify(s)
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW)
  await seed(page, state())
})

test('haftalık özet önceki haftanın aynı gününe kadar karşılaştırır; rekor ve ay görünümü doğru', async ({ page }) => {
  await page.goto('./#/stats')
  await page.getByRole('link', { name: /Geriye bakış/ }).click()

  await expect(page.getByRole('heading', { name: '21 Aralık – 27 Aralık' })).toBeVisible()
  const tile = (label: string) => page.locator('.recapgrid > div').filter({ has: page.getByText(label, { exact: true }) })
  await expect(tile('Antrenman').locator('.bignum')).toHaveText('2')
  // Pazar günkü antrenman (20 Aralık) karşılaştırmaya girmez.
  await expect(tile('Antrenman')).toContainText('önceki 1')
  await expect(page.getByText('Önceki: 14 Aralık – 17 Aralık.')).toBeVisible()
  await expect(tile('Toplam hacim').locator('.bignum')).toHaveText('1250 kg')
  await expect(tile('Süre').locator('.bignum')).toHaveText('1 sa 30 dk')
  await expect(page.getByRole('button', { name: /Halterle Bench Press.*65 kg × 5/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sonraki dönem' })).toBeDisabled()

  await page.getByRole('button', { name: 'Önceki dönem' }).click()
  await expect(page.getByText('Geçen hafta')).toBeVisible()
  await expect(tile('Antrenman').locator('.bignum')).toHaveText('2')
  await expect(page.getByText('Bu dönemde yeni rekor yok.')).toBeVisible()

  await page.getByRole('button', { name: 'Ay', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Aralık 2026' })).toBeVisible()
  await expect(tile('Antrenman').locator('.bignum')).toHaveText('4')
  await expect(page.locator('.tabbar .tab.active')).toHaveText('Analiz')
})

test('tüm geçmişte arama: hareket, tarih ve not; sayfalama ve detay', async ({ page }) => {
  await page.goto('./#/stats')
  await expect(page.locator('.exrow', { hasText: 'Eski' })).toHaveCount(1)
  await page.getByRole('link', { name: 'Tüm geçmişte ara' }).click()

  await expect(page.getByText('39 antrenman')).toBeVisible()
  await expect(page.locator('.exrow')).toHaveCount(30)
  await page.getByRole('button', { name: 'Daha fazla göster' }).click()
  await expect(page.locator('.exrow')).toHaveCount(39)

  const search = page.getByLabel('Antrenman geçmişinde ara')
  await search.fill('bench press')
  await expect(page.getByText('4 antrenman')).toBeVisible()
  await expect(page.locator('.exrow').first()).toContainText('Halterle Bench Press · 2 set · 65 kg × 5')
  await search.fill('şubat 2025')
  await expect(page.getByRole('region', { name: 'Şubat 2025' }).locator('.exrow')).toHaveCount(9)
  await search.fill('omuz')
  await page.locator('.exrow').click()
  await expect(page.getByRole('dialog')).toContainText('Omuz ağrısı')
  await page.keyboard.press('Escape')
  await search.fill('zzz')
  await expect(page.getByText('Aramana uyan antrenman yok.')).toBeVisible()

  // Yenilemede sekme korunur.
  await page.reload()
  await expect(page.getByRole('tab', { name: 'Tüm antrenmanlar' })).toHaveAttribute('aria-selected', 'true')
})
