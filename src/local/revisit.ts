import { catalog, lineGroups, lineGroupsOf, stationByCode } from './catalog'
import { ownRecordCount, type LocalRecord, type LocalState } from './model'
import { decideCelebration, groupStationSets, lineProgress, type LineProgress } from './progress'
import { mutate } from './storage'

// 노선도 데이터는 실행 중 바뀌지 않으므로 묶음별 역 집합은 한 번만 만든다(스펙 18 §4.4).
const groupSets = groupStationSets(lineGroups, catalog)

/** 현재 맵 기록 기준 묶음별 진척(R-02~R-05). 칩 순서다. */
export const progressOf = (records: readonly LocalRecord[]): LineProgress[] =>
  lineProgress(lineGroups, groupSets, records.map((record) => record.stationCode))

/**
 * R-16~R-21: 편집 화면 저장 트랜잭션 안에서, 기록을 반영한 직후에 부른다. 저장 전후 진척을 비교해 축하 문구를
 * 정하고 같은 상태에 축하 기록을 남긴다(스펙 18 §4.2). 판정과 기록이 기록 저장과 한 트랜잭션이라, 탭이 여러 개거나
 * 저장소가 부족해도 기록과 축하 표시가 어긋나지 않는다. 문구가 없으면 null — 호출하는 쪽이 "저장했어요"를 띄운다.
 */
export function celebrateInTransaction(
  state: LocalState,
  mapId: string,
  recordId: string,
  isNew: boolean,
  before: readonly LocalRecord[]
): string | null {
  const map = state.maps.find((item) => item.id === mapId)
  // R-17: 읽기 전용 맵에는 저장 자체가 없지만 방어한다.
  if (!map || map.share?.role === 'guest') return null
  const record = map.records.find((item) => item.id === recordId)
  const station = record && stationByCode.get(record.stationCode)
  const { text, next } = decideCelebration({
    isNew,
    ownCountAfter: ownRecordCount(state),
    before: progressOf(before),
    after: progressOf(map.records),
    primaryLine: station ? lineGroupsOf(station.lineCodes)[0]?.id : undefined,
    stored: state.revisit.celebrations
  })
  state.revisit.celebrations = next
  return text
}

/** R-14: 오늘 날짜로 숨긴 지난 오늘 카드인지. 다른 탭에서 닫아도 상태 변경 알림으로 함께 바뀐다. */
export const memoriesHiddenOn = (state: LocalState, today: string) => state.revisit.memoriesHiddenOn === today

/** R-14: 지난 오늘 카드를 오늘 하루 숨긴다. */
export function hideMemoriesOn(today: string) {
  return mutate((state) => {
    // 표시 상태만 바뀌었으므로, 백업 뒤 바뀐 기록이 없던 상태라면 백업 알림이 다시 뜨지 않게 백업 버전도 따라간다.
    // mutate가 이 함수 뒤에 버전을 하나 올린다.
    if (state.backupVersion !== null && state.backupVersion === state.version) state.backupVersion = state.version + 1
    state.revisit.memoriesHiddenOn = today
  })
}
