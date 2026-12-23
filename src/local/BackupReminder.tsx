import { useState } from 'react'
import { Button } from '../components/ui/button'
import { STORAGE_PREFIX } from '../lib/app-storage'
import type { LocalState } from './model'
import { isNativeDevice } from './platform'

/*
 * 백업 알림 (docs/RELEASE-QA-2026-12-22.md §5). 기록은 이 기기에만 있고 Android 자동 백업도 꺼져
 * 있어(allowBackup=false), 앱을 지우거나 휴대폰을 바꾸면 기록이 사라진다. 사용자가 그걸 뒤늦게
 * 알면 쌓인 기록이 많을수록 신뢰를 크게 잃으므로, 잃을 게 생긴 뒤부터 주기적으로 백업을 권한다.
 */
const MIN_RECORDS = 3
const DAY = 24 * 60 * 60 * 1000
const REMIND_AFTER = 14 * DAY
const SNOOZE = 7 * DAY
// 표시 환경 설정과 같은 성격이라 기록 저장소가 아니라 localStorage에 둔다(theme.ts와 같은 방식).
const SNOOZE_KEY = `${STORAGE_PREFIX}backup-snooze-until`

function snoozedUntil(): number {
  try {
    return Number(window.localStorage.getItem(SNOOZE_KEY)) || 0
  } catch {
    return 0
  }
}

/** 받은 공유 맵은 상대의 원본이라 내 백업 대상 기록 수에서 뺀다. */
function ownRecordCount(state: LocalState) {
  return state.maps
    .filter((map) => map.share?.role !== 'guest')
    .reduce((sum, map) => sum + map.records.length, 0)
}

function needsBackupReminder(state: LocalState, now = Date.now()) {
  if (ownRecordCount(state) < MIN_RECORDS) return false
  // 마지막 전체 백업 뒤로 바뀐 게 없으면 다시 만들 이유가 없다.
  if (state.backupVersion !== null && state.backupVersion === state.version) return false
  if (state.lastBackup && now - Date.parse(state.lastBackup) < REMIND_AFTER) return false
  return now >= snoozedUntil()
}

export function BackupReminder({ state, onBackup }: { state: LocalState; onBackup: () => void }) {
  const [hidden, setHidden] = useState(false)
  if (hidden || !needsBackupReminder(state)) return null
  const count = ownRecordCount(state)
  return (
    <section className="local-backup-reminder" aria-labelledby="local-backup-reminder-title">
      <h2 id="local-backup-reminder-title">
        기록 {count}개가 이 {isNativeDevice ? '휴대폰' : '브라우저'}에만 있어요
      </h2>
      <p>
        {isNativeDevice ? '앱을 지우거나 휴대폰을 바꾸면' : '브라우저 데이터를 지우면'} 사라져요. 사진까지
        담은 암호화 백업 파일을 기기 밖에 보관해 두세요.
      </p>
      <div className="local-backup-reminder-actions">
        <Button type="button" variant="default" onClick={onBackup}>
          지금 백업
        </Button>
        <Button
          type="button"
          onClick={() => {
            try {
              window.localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE))
            } catch {
              /* 저장이 막혀도 이번 실행에서는 숨긴다. */
            }
            setHidden(true)
          }}
        >
          나중에
        </Button>
      </div>
    </section>
  )
}
