import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import {
  LineMapCanvas,
  type LineMapCanvasHandle,
  type MapLine,
  type MapStation
} from '../screens/lines/LineMapCanvas'
import { PIN_SIZE } from '../screens/lines/line-map-layout'
import { lineMap } from '../data/line-map'
import { catalog, lineGroups, lineGroupsOf as groupsOf, searchStations, stationByCode } from './catalog'
import { progressOf } from './revisit'
import type { LocalRecord } from './model'
import { Button } from '../components/ui/button'
import { RecordRow } from './components'
import { usePhotoUrl } from './use-photo-url'

// 스펙 15 §3.4: 도식 정돈을 마친 노선(1~9호선과 지선, scripts/line-map/tidy.mjs의 TIDY_ROUTES와 같은 목록).
// 정돈하지 않은 광역·경전철은 한 단계 물러나 보여 정돈된 노선이 먼저 읽히게 한다.
const TIDY_PATHS = new Set([
  'L-S1102', 'L-S1121-0', 'L-S1122-0',
  'L-I1103', 'L-I4106',
  'L-I1104-0', 'L-I4103-0', 'L-I4104-0',
  'L-I4101-0', 'L-I4101-1', 'L-I4101-2', 'L-I4102-0', 'L-I1101-0',
  'L-S1105-0', 'L-S1105-1',
  'L-S1106-0', 'L-S1106-1',
  'L-S1107',
  'L-S1108', 'L-S4108-0',
  'L-S1109',
  // 외곽 노선: 인천 1·2호선, 자기부상, 수인분당선 인천~수원, 서해선, 김포골드라인, 에버라인, 경춘선
  'L-S2801', 'L-S2802', 'L-S28M1', 'L-I28K1-0', 'L-I41WS', 'L-L41G1', 'L-L41E1', 'L-I41K2',
  'L-L11SL', 'L-I41K5'
])
// 첫 사용 카드의 추천 역. 수도권 사용자가 한 번쯤 다녀왔을 법한 큰 환승역·번화가 위주다.
const SUGGESTED = ['성수', '홍대입구', '강남', '잠실', '여의도']
  .map((name) => searchStations(name).find((station) => station.name === name))
  .filter((station) => station !== undefined)
const fallbackColor = 'var(--color-text)'

function MapPin({ photoId }: { photoId: string }) {
  const { url } = usePhotoUrl(photoId, true),
    half = PIN_SIZE / 2
  return (
    <g>
      <rect x={-half} y={-half} width={PIN_SIZE} height={PIN_SIZE} rx={6} className="local-pin-frame" />
      {url && (
        <image
          href={url}
          x={-half + 2}
          y={-half + 2}
          width={PIN_SIZE - 4}
          height={PIN_SIZE - 4}
          preserveAspectRatio="xMidYMid slice"
          className="local-pin-image"
        />
      )}
    </g>
  )
}

/** 방문 횟수를 도장처럼 보여준다. 같은 정보가 제목·문장으로도 있으므로 스크린리더에서는 숨긴다. */
function Stamp({ name, color, visits }: { name: string; color: string; visits: number }) {
  return (
    <div
      className="local-stamp"
      data-visited={visits > 0}
      style={{ '--stamp-color': color } as CSSProperties}
      aria-hidden="true"
    >
      <strong>{name}</strong>
      <span>{visits ? `${visits}번 방문` : '미방문'}</span>
    </div>
  )
}

export function MapScreen({
  readonly,
  records,
  counts,
  banner,
  messages,
  mapSelect,
  focus,
  onFocusHandled,
  onOpenRecord,
  onCreate
}: {
  readonly: boolean
  /** 최신순으로 정렬된 현재 맵의 기록 */
  records: LocalRecord[]
  counts: Map<string, number>
  banner: ReactNode
  messages: ReactNode
  mapSelect: ReactNode
  /** 기록 상세의 "지도에서 보기"가 가리킨 역. 한 번 처리하면 onFocusHandled로 비운다. */
  focus: string | null
  onFocusHandled: () => void
  onOpenRecord: (id: string) => void
  onCreate: (stationCode: string) => void
}) {
  const canvas = useRef<LineMapCanvasHandle>(null),
    sheetHeading = useRef<HTMLHeadingElement>(null)
  const [query, setQuery] = useState(''),
    [group, setGroup] = useState(''),
    [selected, setSelected] = useState<string | null>(null)
  const groupCodes = lineGroups.find((item) => item.id === group)?.lineCodes
  // 스펙 18 R-06: 기록이 바뀔 때만 다시 센다(팬·줌 중에는 계산하지 않음).
  const progress = useMemo(() => new Map(progressOf(records).map((item) => [item.id, item])), [records])
  const groupProgress = group ? progress.get(group) : undefined
  // 역마다 가장 최근 기록의 첫 사진이 핀이 된다. 최신순 배열이라 처음 만난 사진을 쓴다.
  const pinPhotos = useMemo(() => {
    const result = new Map<string, string>()
    for (const record of records)
      if (record.photos[0] && !result.has(record.stationCode))
        result.set(record.stationCode, record.photos[0].id)
    return result
  }, [records])
  const stations: MapStation[] = useMemo(
    () =>
      catalog.map((station) => {
        const colors = [...new Set(groupsOf(station.lineCodes).map((item) => item.color))],
          visits = counts.get(station.code) ?? 0
        return {
          ...station,
          id: station.code,
          labelLines: [station.name],
          // 다녀온 역 이름은 전체 보기에서도 먼저 자리를 차지한다.
          labelPriority: visits ? 5 : station.labelPriority,
          color: colors[0] ?? fallbackColor,
          colors,
          isTransfer: colors.length > 1,
          visitCount: visits,
          pinned: pinPhotos.has(station.code),
          dimmed: Boolean(groupCodes && !station.lineCodes.some((code) => groupCodes.includes(code)))
        }
      }),
    [groupCodes, counts, pinPhotos]
  )
  const lines: MapLine[] = useMemo(
    () =>
      lineMap.lines.map((item) => ({
        code: item.id,
        points: item.polyline.map((point) => point.join(',')).join(' '),
        color: lineGroups.find((g) => g.lineCodes.includes(item.lineCode))?.color ?? fallbackColor,
        dimmed: Boolean(groupCodes && !groupCodes.includes(item.lineCode)),
        muted: !groupCodes && !TIDY_PATHS.has(item.id)
      })),
    [groupCodes]
  )
  const station = selected ? stationByCode.get(selected) : undefined,
    stationRecords = records.filter((record) => record.stationCode === selected),
    results = searchStations(query)
  useEffect(() => {
    if (!selected) return
    sheetHeading.current?.focus()
    const close = (event: KeyboardEvent) => {
      // 기록 상세·작성 대화상자가 열려 있으면 Esc는 그 대화상자의 몫이다. 대화상자가 Esc로
      // 먼저 닫혀 사라진 뒤에 검사하지 않도록 캡처 단계에서 확인한다.
      if (event.key === 'Escape' && !document.querySelector('[role="dialog"],[role="alertdialog"]'))
        setSelected(null)
    }
    addEventListener('keydown', close, true)
    return () => removeEventListener('keydown', close, true)
  }, [selected])
  const pickStation = useCallback((code: string) => {
    setSelected(code)
    setQuery('')
    canvas.current?.focusOn(code)
  }, [])
  useEffect(() => {
    if (!focus) return
    pickStation(focus)
    onFocusHandled()
  }, [focus, pickStation, onFocusHandled])
  const percent = ((counts.size / catalog.length) * 100).toFixed(1)
  return (
    <section className="local-map" data-sheet={selected ? '' : undefined}>
      <h1 className="local-sr">오늘의 발자취는 어디인가요</h1>
      <LineMapCanvas
        ref={canvas}
        width={lineMap.viewBox.width}
        height={lineMap.viewBox.height}
        stations={stations}
        lines={lines}
        renderPin={(item) => {
          const photo = pinPhotos.get(item.code)
          return photo && <MapPin photoId={photo} />
        }}
        onSelectStation={pickStation}
        onAmbiguous={(items) => pickStation(items[0]!.code)}
      />
      <div className="local-map-top">
        <div className="local-map-bar">
          <div className="local-search">
            <label>
              <span className="local-sr">역 이름 검색</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') setQuery('')
                }}
                placeholder="역 이름 검색"
                autoComplete="off"
              />
            </label>
            {query && (
              <ul className="local-results">
                {results.map((item) => (
                  <li key={item.code}>
                    <button type="button" onClick={() => pickStation(item.code)}>
                      {item.name}
                      <span>
                        {groupsOf(item.lineCodes)
                          .map((g) => g.name)
                          .join(' · ')}
                      </span>
                    </button>
                  </li>
                ))}
                {!results.length && <li className="local-results-empty">일치하는 역이 없어요</li>}
              </ul>
            )}
          </div>
          {groupProgress ? (
            // 스펙 18 §6: 보이는 "12/51역 · 2호선"은 그대로 읽으면 "12 슬래시 51역"이 된다. p(paragraph)는
            // aria-label로 이름을 붙일 수 없는 역할이라 이름이 무시되거나 두 번 읽히므로, 보이는 부분은
            // 숨기고 같은 뜻의 문장을 화면 밖 글자로 둔다.
            <p className="local-map-count">
              <strong aria-hidden="true">{groupProgress.visited}</strong>
              <span className="local-map-count-total" aria-hidden="true">
                /{groupProgress.total}역
              </span>
              <span aria-hidden="true">
                {' '}
                · {groupProgress.name}
                {groupProgress.complete ? ' 완주' : ''}
              </span>
              <span className="local-sr">
                {`${groupProgress.total}역 중 ${groupProgress.visited}역, ${groupProgress.name}${groupProgress.complete ? ' 완주' : ''}`}
              </span>
            </p>
          ) : (
            <p className="local-map-count">
              <strong>{counts.size}</strong>곳<span> · 노선도 {percent}%</span>
            </p>
          )}
        </div>
        {mapSelect}
        <div className="local-chips" role="group" aria-label="노선 선택">
          <button type="button" aria-pressed={!group} onClick={() => setGroup('')}>
            전체
          </button>
          {lineGroups.map((item) => {
            const p = progress.get(item.id)
            // 진척 숫자는 칩에 넣지 않고(칩 줄이 길어져 지도를 가림) 접근성 이름에만 담는다.
            const label = p?.complete
              ? `${item.name}, 완주`
              : p?.visited
                ? `${item.name}, ${p.total}역 중 ${p.visited}역`
                : item.name
            return (
              <button
                type="button"
                key={item.id}
                aria-pressed={group === item.id}
                aria-label={label}
                onClick={() => setGroup(group === item.id ? '' : item.id)}
              >
                <i style={{ background: item.color }} aria-hidden="true" />
                {item.name}
                {p?.complete && (
                  <b className="local-chip-done" aria-hidden="true">
                    ✓
                  </b>
                )}
              </button>
            )
          })}
        </div>
        {banner}
        {messages}
      </div>
      <div className="local-zoom" role="group" aria-label="지도 확대·축소">
        <button type="button" aria-label="지도 확대" onClick={() => canvas.current?.zoomBy(1.5)}>
          ＋
        </button>
        <button type="button" aria-label="지도 축소" onClick={() => canvas.current?.zoomBy(1 / 1.5)}>
          −
        </button>
        <button type="button" aria-label="지도 전체 보기" onClick={() => canvas.current?.reset()}>
          ⤢
        </button>
      </div>
      {station ? (
        <section className="local-sheet" aria-labelledby="local-sheet-title">
          <div className="local-sheet-head">
            <Stamp
              name={station.name}
              color={groupsOf(station.lineCodes)[0]?.color ?? fallbackColor}
              visits={stationRecords.length}
            />
            <div>
              <h2 id="local-sheet-title" ref={sheetHeading} tabIndex={-1}>
                {station.name}
                {!station.name.endsWith('역') && <small>역</small>}
              </h2>
              <p className="local-sheet-lines">
                {groupsOf(station.lineCodes).map((item) => (
                  <span key={item.id}>
                    <i style={{ background: item.color }} aria-hidden="true" />
                    {item.name}
                  </span>
                ))}
              </p>
              <p className="local-muted">이 역에 남긴 기록 {stationRecords.length}개</p>
            </div>
            <button
              type="button"
              className="local-icon-button"
              aria-label="역 정보 닫기"
              onClick={() => setSelected(null)}
            >
              ×
            </button>
          </div>
          <div className="local-sheet-body">
            {stationRecords.map((record) => (
              <RecordRow
                key={record.id}
                record={record}
                context="station"
                onOpen={() => onOpenRecord(record.id)}
              />
            ))}
            {!stationRecords.length && (
              <p className="local-empty-small">아직 비어 있는 역이에요. 첫 번째 기억을 남겨보세요.</p>
            )}
          </div>
          {!readonly && (
            <Button type="button" variant="default" onClick={() => onCreate(station.code)}>
              이 역에 기록 남기기 ＋
            </Button>
          )}
        </section>
      ) : (
        !readonly &&
        !records.length && (
          <section className="local-sheet local-start" aria-labelledby="local-start-title">
            <h2 id="local-start-title">어느 역에서 시작할까요?</h2>
            <p className="local-muted">다녀온 역을 고르면 노선도에 첫 발자취가 찍혀요.</p>
            <div className="local-start-stations">
              {SUGGESTED.map((item) => (
                <button type="button" key={item.code} onClick={() => pickStation(item.code)}>
                  {item.name}
                </button>
              ))}
            </div>
            <Button type="button" variant="default" onClick={() => onCreate('')}>
              첫 기록 남기기 ＋
            </Button>
          </section>
        )
      )}
    </section>
  )
}
