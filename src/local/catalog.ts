import source from '../../scripts/line-map/metro-seoul-source.json'
import { lineMap, lineCodesByStationCode } from '../data/line-map'

const names = new Map(source.stations.map((station) => [station.stationCode, station]))
export const catalog = lineMap.stations.map((station) => {
  const info = names.get(station.stationCode)
  return {
    ...station,
    code: station.stationCode,
    name: info?.name ?? station.stationCode,
    lat: info?.lat ?? null,
    lng: info?.lng ?? null,
    lineCodes: [...(lineCodesByStationCode.get(station.stationCode) ?? [])]
  }
})
export const stationByCode = new Map(catalog.map((station) => [station.code, station]))
// 원천 데이터에는 '능곡역'처럼 이미 '역'이 붙은 이름과 '성수'처럼 안 붙은 이름이 섞여 있다.
// 화면에서 '능곡역역'이 되지 않도록 없을 때만 붙인다.
export const stationLabel = (name: string) => (name.endsWith('역') ? name : name + '역')

export function searchStations(query: string) {
  const normalized = query.trim().replace(/역$/, '').normalize('NFC').toLocaleLowerCase('ko')
  return normalized
    ? catalog
        .filter((station) => station.name.toLocaleLowerCase('ko').includes(normalized))
        .slice(0, 12)
    : []
}

// 노선 칩은 원본 노선(분기·연장 구간이 따로 있음) 대신 같은 색 계열로 묶는다.
// 원본대로 두면 "2호선"이 세 번, "서울 도시철도 9호선" 같은 행정 이름이 그대로 노출된다.
const chipNames: Record<string, string> = {
  'line-1': '1호선', 'line-2': '2호선', 'line-3': '3호선', 'line-4': '4호선', 'line-5': '5호선',
  'line-6': '6호선', 'line-7': '7호선', 'line-8': '8호선', 'line-9': '9호선',
  'line-sinbundang': '신분당', 'line-bundang': '수인분당', 'line-gyeongui': '경의중앙',
  'line-airport': '공항철도', 'line-gyeongchun': '경춘', 'line-seohae': '서해',
  'line-gyeonggang': '경강', 'line-uisinseol': '우이신설', 'line-sillim': '신림',
  'line-gimpo': '김포골드', 'line-everline': '에버라인', 'line-uijeongbu': '의정부',
  'line-incheon1': '인천1', 'line-incheon2': '인천2', 'line-maglev': '자기부상'
}
export type LineGroup = { id: string; name: string; color: string; lineCodes: string[] }
export const lineGroups: LineGroup[] = Object.entries(chipNames).flatMap(([token, name]) => {
  const lineCodes = source.lines.filter((line) => line.colorToken === token).map((line) => line.lineCode)
  return lineCodes.length ? [{ id: token, name, color: `var(--${token})`, lineCodes }] : []
})
/** 역이 지나는 노선 색 계열. 첫 항목을 그 역의 대표색으로 쓴다. */
export const lineGroupsOf = (lineCodes: readonly string[]) =>
  lineGroups.filter((group) => group.lineCodes.some((code) => lineCodes.includes(code)))
