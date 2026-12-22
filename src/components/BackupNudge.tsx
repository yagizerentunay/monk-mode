import { t, labels } from '../i18n/index.ts'
import { useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { backupStatus } from '../lib/backupReminder.ts'
import { shareBackup, type SaveResult } from '../store/downloadBackup.ts'
import { snapshot, useStore } from '../store/useStore.ts'

const DONE_TEXT = labels<Exclude<SaveResult, 'cancelled'>>({
  shared: 'settings.backupSaved',
  downloaded: 'settings.backupDownloaded',
})

/**
 * Antrenman özetinde, yedek zamanı gelmişse (Ayarlar'daki hatırlatma süresi; ana sayfa hatırlatmasıyla
 * aynı kural) tek dokunuşla dışa yedek. Antrenman yeni bittiği için veri en değerli anında yedeklenir.
 */
export function BackupNudge() {
  // Yedeğe giren bütün alanlar: biri eksik kalırsa parmak izi yedektekiyle hiç eşleşmez, hatırlatma hiç susmaz.
  const data = useStore(useShallow(snapshot))
  const [now] = useState(() => Date.now())
  const [result, setResult] = useState<SaveResult | null>(null)
  const [hidden, setHidden] = useState(false)

  const due = useMemo(
    () => backupStatus(data, now).due,
    [data, now],
  )

  if (result && result !== 'cancelled') return <div className="card banner ok" role="status">✓ {DONE_TEXT[result]}</div>
  if (hidden || (!due && !result)) return null

  return (
    <div className="card banner stack" role="status">
      <div>
        <b className="banner-title">{t('nudge.title')}</b>
        <div className="sub">
          {t('nudge.body', { workouts: t('count.workouts', { n: data.workouts.length }) })}
        </div>
      </div>
      <div className="row">
        <button className="btn primary small grow" onClick={() => void shareBackup().then(setResult)}>
          {t('backup.save')}
        </button>
        <button className="btn small grow" onClick={() => setHidden(true)}>
          {t('common.notNow')}
        </button>
      </div>
    </div>
  )
}
