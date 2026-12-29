/*
 * 재방문 기능의 순수 계산 (docs/specs/18-revisit-and-progress.md §4.4).
 * 화면·저장소·노선 데이터를 직접 가져오지 않고 인자로 받는다 — 테스트가 실제 소스를 그대로 불러
 * 검사할 수 있게 하려는 것이다(tests/local/progress.test.mjs). 타입 import는 변환 뒤 지워진다.
 */

export type GroupDef = { id: string; name: string; lineCodes: readonly string[] }
export type StationDef = { code: string; lineCodes: readonly string[] }
export type LineProgress = { id: string; name: string; visited: number; total: number; complete: boolean }

/** R-01·R-02: 묶음별 물리 역 집합. 본선·지선에 모두 있는 역도 집합이라 1역이다. */
export function groupStationSets(groups: readonly GroupDef[], stations: readonly StationDef[]) {
  return new Map(
    groups.map((group) => [
      group.id,
      new Set(stations.filter((s) => s.lineCodes.some((code) => group.lineCodes.includes(code))).map((s) => s.code))
    ])
  )
}

/**
 * R-03·R-05: 다녀온 역 코드로 묶음별 진척을 칩 순서대로 낸다. 환승역은 소속 묶음마다 1역씩 더해지고,
 * 노선도에 없는 역 코드는 어느 집합에도 없으니 자연히 세지 않는다.
 */
export function lineProgress(
  groups: readonly GroupDef[],
  sets: ReadonlyMap<string, ReadonlySet<string>>,
  visitedCodes: Iterable<string>
): LineProgress[] {
  const visited = new Set(visitedCodes)
  return groups.map((group) => {
    const members = sets.get(group.id) ?? new Set<string>()
    let count = 0
    for (const code of members) if (visited.has(code)) count++
    return { id: group.id, name: group.name, visited: count, total: members.size, complete: members.size > 0 && count === members.size }
  })
}

/** R-10: 기기 로컬 날짜. 방문일 입력의 todayKst()와 달리 지금 보는 달력의 오늘이다(§4.3). */
export function localDateKey(now = new Date()) {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

const isLeap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/

export type Memory<R> = { record: R; yearsAgo: number; leapAdjusted: boolean }
type Dated = { date: string; createdAt: string; id: string }

/**
 * R-08·R-09·R-13: 오늘과 월·일이 같은 1년 이상 전 기록. 방문일은 달력 날짜라 Date로 바꾸지 않고
 * 문자열로 비교한다(UTC 해석으로 하루가 밀리는 것을 막는다). 평년 2월 28일에는 2월 29일 기록도 보인다.
 */
export function memoriesOn<R extends Dated>(records: readonly R[], today: string): Memory<R>[] {
  const now = DATE.exec(today)
  if (!now) return []
  const year = Number(now[1]), monthDay = `${now[2]}-${now[3]}`
  const leapFallback = monthDay === '02-28' && !isLeap(year)
  const result: Memory<R>[] = []
  for (const record of records) {
    const match = DATE.exec(record.date)
    if (!match || Number(match[1]) > year - 1) continue
    const day = `${match[2]}-${match[3]}`
    const leapAdjusted = leapFallback && day === '02-29'
    if (day === monthDay || leapAdjusted) result.push({ record, yearsAgo: year - Number(match[1]), leapAdjusted })
  }
  // 가까운 해부터, 같은 해 안에서는 기록 목록과 같은 순서(createdAt·id 내림차순).
  return result.sort(
    (a, b) =>
      a.yearsAgo - b.yearsAgo ||
      b.record.createdAt.localeCompare(a.record.createdAt) ||
      b.record.id.localeCompare(a.record.id)
  )
}

export type Celebrations = { v: 1; firstRecord: boolean; lines: string[] }
export const emptyCelebrations = (): Celebrations => ({ v: 1, firstRecord: false, lines: [] })

/** §4.2: 저장된 값은 unknown으로 받아 좁힌다. 형식이 틀리면 빈 값으로 본다. */
export function parseCelebrations(value: unknown): Celebrations {
  if (
    typeof value === 'object' && value !== null &&
    'v' in value && value.v === 1 &&
    'firstRecord' in value && typeof value.firstRecord === 'boolean' &&
    'lines' in value && Array.isArray(value.lines)
  )
    return { v: 1, firstRecord: value.firstRecord, lines: value.lines.filter((id): id is string => typeof id === 'string') }
  return emptyCelebrations()
}

/** §4.2: 기록 저장소(LocalState.revisit)에 두는 기기 단위 표시. 백업·공유에는 들어가지 않는다. */
export type RevisitMarks = {
  celebrations: Celebrations
  memoriesHiddenOn: string | null
  /** 이전 기기 설정 값을 아직 못 읽어 옮기기가 남았다. 읽을 수 있게 되면 합치고 지운다. */
  legacyPending?: true
}

/** 저장소에서 읽은 값을 좁힌다. 칸이 아예 없으면(업데이트 전 상태) null — 옮기기가 필요하다는 뜻이다. */
export function parseRevisitMarks(value: unknown): RevisitMarks | null {
  if (typeof value !== 'object' || value === null || !('celebrations' in value)) return null
  const hidden = 'memoriesHiddenOn' in value && typeof value.memoriesHiddenOn === 'string' ? value.memoriesHiddenOn : null
  const marks: RevisitMarks = { celebrations: parseCelebrations(value.celebrations), memoriesHiddenOn: hidden }
  if ('legacyPending' in value && value.legacyPending === true) marks.legacyPending = true
  return marks
}

/**
 * §4.2: 옮기기를 미뤘던 이전 설정 값을 이미 남은 표시와 합친다. 어느 쪽에서든 축하한 것은 축하한 것으로 본다
 * (첫 기록은 논리합, 노선은 합집합). 숨김 날짜는 이미 남은 값이 있으면 그것을 쓴다(더 최근에 닫은 것이다).
 */
export function mergeLegacyMarks(stored: RevisitMarks, legacy: RevisitMarks): RevisitMarks {
  return {
    celebrations: {
      v: 1,
      firstRecord: stored.celebrations.firstRecord || legacy.celebrations.firstRecord,
      lines: [...new Set([...stored.celebrations.lines, ...legacy.celebrations.lines])]
    },
    memoriesHiddenOn: stored.memoriesHiddenOn ?? legacy.memoriesHiddenOn
  }
}

/**
 * R-18: 이미 내 기록이 2개 이상인 기기는 첫 기록 축하 대상이 아니다. 업데이트 뒤 기록을 모두 지우고 다시 남겨도
 * 뜨지 않도록, 그 사실을 처음 본 때 표시를 남긴다. 바꿀 것이 없으면 null.
 */
export function markExistingUser(stored: Celebrations, ownCount: number): Celebrations | null {
  if (stored.firstRecord || ownCount < 2) return null
  return { ...stored, firstRecord: true }
}

/**
 * R-18~R-21: 사용자가 편집 화면에서 저장한 직후 띄울 문구와 갱신할 축하 기록.
 * 문구가 없으면 기존 "저장했어요"를 그대로 쓴다(R-20: 토스트는 하나).
 */
export function decideCelebration(input: {
  isNew: boolean
  /** 저장 뒤 받은 공유 맵을 뺀 내 기록 수(백업 알림과 같은 셈법) */
  ownCountAfter: number
  before: readonly LineProgress[]
  after: readonly LineProgress[]
  /** 저장한 역의 대표 묶음(역 시트 도장 색과 같은 기준). 없으면 노선 표기를 뺀다. */
  primaryLine: string | undefined
  stored: Celebrations
}): { text: string | null; next: Celebrations } {
  const { stored } = input
  const wasComplete = new Set(input.before.filter((p) => p.complete).map((p) => p.id))
  const completed = input.after.filter((p) => p.complete && !wasComplete.has(p.id) && !stored.lines.includes(p.id))
  const first = input.isNew && input.ownCountAfter === 1 && !stored.firstRecord
  if (!completed.length && !first) return { text: null, next: stored }
  const next: Celebrations = {
    v: 1,
    firstRecord: stored.firstRecord || first,
    lines: [...stored.lines, ...completed.map((p) => p.id)]
  }
  if (completed.length) {
    // 첫 기록과 첫 완주가 겹치면 완주 문구만 띄우고 둘 다 기록한다(R-21 b).
    const [one, two] = completed
    const text =
      completed.length === 1 && one
        ? `${one.name} 완주! ${one.total}역을 모두 다녀왔어요`
        : completed.length === 2 && one && two
          ? `${one.name}·${two.name} 완주! 모두 다녀왔어요`
          : `${one?.name ?? ''} 외 ${completed.length - 1}개 노선 완주!`
    return { text, next }
  }
  const line = input.after.find((p) => p.id === input.primaryLine)
  return { text: line ? `첫 발자취를 남겼어요 · ${line.name} ${line.visited}/${line.total}역` : '첫 발자취를 남겼어요', next }
}
