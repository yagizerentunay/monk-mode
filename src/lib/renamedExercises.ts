/**
 * Kimliği değişen kütüphane egzersizleri: yayınlanmış eski kimlik -> bugünkü kimlik. Atlas bir kayda sonradan
 * `legacyIds` eklerse çalışma zamanı kimliği `atlas:<id>`den eski kimliğe döner (bkz. atlasAdapter.ts); kayıtlı
 * veri açılışta ve içe aktarırken yeni kimliğe taşınır ki geçmiş, rekor ve ilerleme tek egzersizde kalsın.
 * Satır silinmez: eski yedekler ve paylaşım linkleri bu kimlikleri taşımaya devam eder.
 */
export const RENAMED_EXERCISES: Readonly<Record<string, string>> = {
  'atlas:standing-cable-chest-press': 'Cable_Chest_Press',
}

/** Egzersizin bugünkü kimliği; değişmediyse aynısı. */
export function currentExerciseId(id: string): string {
  return Object.hasOwn(RENAMED_EXERCISES, id) ? RENAMED_EXERCISES[id] : id
}
