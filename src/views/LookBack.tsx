import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { BottomSheet } from '../components/BottomSheet.tsx'
import { HistorySearch } from '../components/HistorySearch.tsx'
import { RecapPanel } from '../components/RecapPanel.tsx'
import { WorkoutDetail } from '../components/WorkoutDetail.tsx'
import { t } from '../i18n/index.ts'
import { useStore } from '../store/useStore.ts'

/** Geriye bakış: haftalık/aylık özet ve tüm antrenmanlarda arama. Açık sekme adreste durur (?tab=all). */
export function LookBack() {
  const workouts = useStore((s) => s.workouts)
  const [params, setParams] = useSearchParams()
  const all = params.get('tab') === 'all'
  const [openId, setOpenId] = useState<string | null>(null)
  const open = workouts.find((w) => w.id === openId)

  return (
    <div className="stack statsview">
      <header>
        <Link to="/stats" className="backlink">‹ {t('tab.stats')}</Link>
        <h1 className="display">{t('lookback.titleA')}<span className="hl">{t('lookback.titleB')}</span></h1>
      </header>
      <div className="seg" role="tablist" aria-label={t('lookback.viewAria')}>
        <button role="tab" aria-selected={!all} className={all ? '' : 'on'} onClick={() => setParams({}, { replace: true })}>{t('lookback.recapTab')}</button>
        <button role="tab" aria-selected={all} className={all ? 'on' : ''} onClick={() => setParams({ tab: 'all' }, { replace: true })}>{t('lookback.allTab')}</button>
      </div>
      {all ? <HistorySearch onOpen={setOpenId} /> : <RecapPanel onOpen={setOpenId} />}
      <BottomSheet open={!!open} onClose={() => setOpenId(null)} title={open?.name}>
        {open && <WorkoutDetail workout={open} onClose={() => setOpenId(null)} />}
      </BottomSheet>
    </div>
  )
}
