import { t } from '../i18n/index.ts'
import { useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { backupStatus, SNOOZE_DAYS } from '../lib/backupReminder.ts'
import { shareBackup } from '../store/downloadBackup.ts'
import { backupToFolder, folderStatus } from '../store/folderBackup.ts'
import { snapshot, useStore } from '../store/useStore.ts'

/**
 * Ana sayfada, veri yedekten beri değişmiş ve süre dolmuşsa görünen hatırlatma. Veri yalnızca bu
 * tarayıcıda durduğu için yedeksiz tarayıcı verisi silinirse her şey kaybolur.
 */
export function BackupReminder() {
  // Yedeğe giren bütün alanlar: biri eksik kalırsa parmak izi yedektekiyle hiç eşleşmez, hatırlatma hiç susmaz.
  const data = useStore(useShallow(snapshot))
  const snoozeBackup = useStore((s) => s.snoozeBackup)
  const [now] = useState(() => Date.now())
  const [done, setDone] = useState(false)
  const [hasFolder, setHasFolder] = useState(false)

  // Klasöre yedek açıksa (izni düşmüş olabilir) birincil eylem klasöre yedekle olur.
  useEffect(() => {
    void folderStatus().then((s) => setHasFolder(s !== null)).catch(() => undefined)
  }, [])

  const status = useMemo(
    () => backupStatus(data, now),
    [data, now],
  )

  if (done) {
    return <div className="card banner ok" role="status">✓ {t('backup.done')}</div>
  }
  if (!status.due) return null

  return (
    <div className="card banner stack" role="status">
      <div>
        <b className="banner-title">⚠ {t('backup.remindTitle')}</b>
        <div className="sub">
          {status.never
            ? t('backup.remindNever', { workouts: t('count.workouts', { n: data.workouts.length }) })
            : t('backup.remindSince', { days: t('count.days', { n: status.days ?? 0 }) })}
        </div>
      </div>
      <div className="row">
        {hasFolder && (
          <button
            className="btn primary small grow"
            onClick={() => void backupToFolder({ ask: true }).then((r) => setDone(r === 'saved'))}
          >
            {t('backup.toFolder')}
          </button>
        )}
        <button
          className={`btn small grow${hasFolder ? '' : ' primary'}`}
          onClick={() => void shareBackup().then((r) => setDone(r !== 'cancelled'))}
        >
          {t('backup.save')}
        </button>
        <button className="btn small grow" onClick={() => snoozeBackup(Date.now())}>
          {t('backup.snooze', { days: t('count.days', { n: SNOOZE_DAYS }) })}
        </button>
      </div>
    </div>
  )
}
