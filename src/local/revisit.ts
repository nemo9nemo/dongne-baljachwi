import { STORAGE_PREFIX } from '../lib/app-storage'
import { catalog, lineGroups, lineGroupsOf, stationByCode } from './catalog'
import type { LocalRecord, LocalState } from './model'
import {
  decideCelebration,
  groupStationSets,
  lineProgress,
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
const fallback = new Map<string, string>()

function readSetting(key: string): string | null {
  try {
    const value = window.localStorage.getItem(key)
    if (value !== null) return value
  } catch {
    // 저장소를 쓸 수 없으면 메모리 값으로 대신한다.
  }
  return fallback.get(key) ?? null
}
function writeSetting(key: string, value: string) {
  fallback.set(key, value)
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // 표시 상태라 저장에 실패해도 기록 저장은 그대로 성공이다.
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

const ownRecordCount = (state: LocalState) =>
  state.maps.filter((map) => map.share?.role !== 'guest').reduce((sum, map) => sum + map.records.length, 0)

/**
 * R-16: 편집 화면 저장 성공 직후에만 부른다. 저장 전후 상태를 비교해 축하 문구를 정하고 기록한다.
 * 문구가 없으면 null — 호출하는 쪽이 "저장했어요"를 띄운다.
 */
export function celebrateSave(before: LocalState, after: LocalState, mapId: string, recordId: string, isNew: boolean) {
  const prev = before.maps.find((map) => map.id === mapId),
    next = after.maps.find((map) => map.id === mapId)
  // R-17: 읽기 전용 맵에는 저장 자체가 없지만 방어한다.
  if (!next || next.share?.role === 'guest') return null
  const record = next.records.find((item) => item.id === recordId)
  const station = record && stationByCode.get(record.stationCode)
  const { text, next: stored } = decideCelebration({
    isNew,
    ownCountAfter: ownRecordCount(after),
    before: progressOf(prev?.records ?? []),
    after: progressOf(next.records),
    primaryLine: station ? lineGroupsOf(station.lineCodes)[0]?.id : undefined,
    stored: readCelebrations()
  })
  if (text) writeSetting(CELEBRATIONS_KEY, JSON.stringify(stored))
  return text
}

/** R-14: 오늘 날짜로 숨긴 지난 오늘 카드인지. */
export const memoriesHiddenOn = (today: string) => readSetting(MEMORIES_HIDDEN_KEY) === today
export const hideMemoriesOn = (today: string) => writeSetting(MEMORIES_HIDDEN_KEY, today)
