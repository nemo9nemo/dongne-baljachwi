import { STORAGE_PREFIX } from '../lib/app-storage'
import { catalog, lineGroups, lineGroupsOf, stationByCode } from './catalog'
import { ownRecordCount, type LocalRecord, type LocalState } from './model'
import {
  decideCelebration,
  groupStationSets,
  lineProgress,
  markExistingUser,
  parseCelebrations,
  type Celebrations,
  type LineProgress
} from './progress'

// 노선도 데이터는 실행 중 바뀌지 않으므로 묶음별 역 집합은 한 번만 만든다(스펙 18 §4.4).
const groupSets = groupStationSets(lineGroups, catalog)

/** 현재 맵 기록 기준 묶음별 진척(R-02~R-05). 칩 순서다. */
export const progressOf = (records: readonly LocalRecord[]): LineProgress[] =>
  lineProgress(lineGroups, groupSets, records.map((record) => record.stationCode))

/*
 * 표시 상태는 백업·공유에 넣지 않고 기기 설정(localStorage)에 둔다(스펙 18 §4.2). 저장소가 막힌
 * 환경에서도 같은 실행 안에서는 축하가 반복되지 않도록 메모리 값을 함께 둔다(AC-30).
 */
const CELEBRATIONS_KEY = `${STORAGE_PREFIX}celebrations`,
  MEMORIES_HIDDEN_KEY = `${STORAGE_PREFIX}memories-hidden-on`
// 쓰기에 실패한 키의 최신 값. 읽기만 되고 쓰기는 막힌 기기(용량 초과 등)에서는 저장소에 남은 옛 값이
// 이 실행의 최신 값을 덮으면 안 되므로, 여기 값이 있으면 저장소보다 먼저 쓴다. 쓰기가 성공하면 지운다.
const unsaved = new Map<string, string>()

function readSetting(key: string): string | null {
  const pending = unsaved.get(key)
  if (pending !== undefined) return pending
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}
function writeSetting(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
    unsaved.delete(key)
  } catch {
    // 표시 상태라 저장에 실패해도 기록 저장은 그대로 성공이다. 이 실행 안에서는 메모리 값으로 이어 간다.
    unsaved.set(key, value)
  }
}

function readCelebrations(): Celebrations {
  const raw = readSetting(CELEBRATIONS_KEY)
  if (!raw) return parseCelebrations(null)
  try {
    return parseCelebrations(JSON.parse(raw) as unknown)
  } catch {
    return parseCelebrations(null)
  }
}

/**
 * R-16: 편집 화면 저장 성공 직후에만 부른다. 저장 전후 상태를 비교해 축하 문구를 정하고 기록한다.
 * 문구가 없으면 null — 호출하는 쪽이 "저장했어요"를 띄운다.
 */
export function celebrateSave(
  before: readonly LocalRecord[],
  after: LocalState,
  mapId: string,
  recordId: string,
  isNew: boolean
) {
  const next = after.maps.find((map) => map.id === mapId)
  // R-17: 읽기 전용 맵에는 저장 자체가 없지만 방어한다.
  if (!next || next.share?.role === 'guest') return null
  const record = next.records.find((item) => item.id === recordId)
  const station = record && stationByCode.get(record.stationCode)
  const { text, next: stored } = decideCelebration({
    isNew,
    ownCountAfter: ownRecordCount(after),
    before: progressOf(before),
    after: progressOf(next.records),
    primaryLine: station ? lineGroupsOf(station.lineCodes)[0]?.id : undefined,
    stored: readCelebrations()
  })
  if (text) writeSetting(CELEBRATIONS_KEY, JSON.stringify(stored))
  return text
}

/**
 * R-18: 상태를 읽을 때마다 부른다. 기록이 2개 이상인 기존 사용자를 첫 기록 축하 대상에서 뺀다.
 * 기록을 다 지운 뒤에는 기존 사용자였는지 알 수 없으므로, 기록이 남아 있을 때 미리 남겨 둔다.
 */
export function rememberExistingUser(state: LocalState) {
  const next = markExistingUser(readCelebrations(), ownRecordCount(state))
  if (next) writeSetting(CELEBRATIONS_KEY, JSON.stringify(next))
}

/** R-14: 오늘 날짜로 숨긴 지난 오늘 카드인지. */
export const memoriesHiddenOn = (today: string) => readSetting(MEMORIES_HIDDEN_KEY) === today
export const hideMemoriesOn = (today: string) => writeSetting(MEMORIES_HIDDEN_KEY, today)
