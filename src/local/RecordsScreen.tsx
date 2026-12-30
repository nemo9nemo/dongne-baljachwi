import { useEffect, useRef, useState } from 'react'
import { stationByCode, stationLabel } from './catalog'
import { localDateKey, memoriesOn } from './progress'
import type { LocalRecord } from './model'
import { Button } from '../components/ui/button'
import { Photo, RecordRow } from './components'
import { formatVisitedOn } from '../lib/format-date'

const fold = (value: string) => value.normalize('NFC').toLocaleLowerCase('ko')
// 한 번에 그리는 기록 수. 사진 썸네일 디코딩이 많아지면 스크롤이 끊긴다.
const PAGE = 50

/** 기록 탭 (시안 2026-12-21 확정안): 월별 머리말, 목록/사진 보기, 역·장소·내용·태그 검색. */
export function RecordsScreen({
  readonly,
  records,
  memoriesHiddenOn,
  memoriesClosedOn,
  onCloseMemories,
  onOpenRecord,
  onCreate
}: {
  readonly: boolean
  /** 최신순으로 정렬된 현재 맵의 기록 */
  records: LocalRecord[]
  /** 스펙 18 R-14: 지난 오늘 카드를 닫은 날짜(기기 단위, 기록 저장소에 있다) */
  memoriesHiddenOn: string | null
  /** 이번 실행에서 닫은 날짜. 저장이 실패해도 앱을 끄기 전까지는 숨긴 채 둔다(§5). */
  memoriesClosedOn: string | null
  onCloseMemories: (today: string) => void
  onOpenRecord: (id: string) => void
  onCreate: () => void
}) {
  const [query, setQuery] = useState(''),
    [mode, setMode] = useState<'list' | 'grid'>('list'),
    [limit, setLimit] = useState(PAGE)
  const needle = fold(query.trim().replace(/^#/, ''))
  const visible = needle
    ? records.filter((record) =>
        fold(
          [
            record.place,
            record.note,
            stationByCode.get(record.stationCode)?.name ?? '',
            ...record.tags
          ].join(' ')
        ).includes(needle)
      )
    : records
  const shown = visible.slice(0, limit),
    months = [...new Set(shown.map((record) => record.date.slice(0, 7)))]
  const monthCount = (month: string) =>
    visible.filter((record) => record.date.startsWith(month)).length
  const stations = new Set(records.map((record) => record.stationCode)).size
  return (
    <section className="local-records">
      {!needle && (
        <Memories
          records={records}
          hiddenOn={memoriesHiddenOn}
          closedOn={memoriesClosedOn}
          onClose={onCloseMemories}
          onOpenRecord={onOpenRecord}
        />
      )}
      <div className="local-records-tools">
        <label className="local-records-search">
          <span className="local-sr">기록 검색</span>
          <input
            value={query}
            onChange={(event) => {
              setQuery(event.target.value)
              setLimit(PAGE)
            }}
            placeholder="역, 장소, 내용, #태그 검색"
            autoComplete="off"
          />
        </label>
        <div className="local-segment" role="group" aria-label="보기 방식">
          <button type="button" aria-pressed={mode === 'list'} onClick={() => setMode('list')}>
            목록
          </button>
          <button type="button" aria-pressed={mode === 'grid'} onClick={() => setMode('grid')}>
            사진
          </button>
        </div>
        {!readonly && (
          <Button type="button" variant="default" className="local-bar-action" onClick={onCreate}>
            기록 남기기 ＋
          </Button>
        )}
      </div>
      <p className="local-muted">
        <span>기록 {visible.length}개</span>
        {!needle && records.length > 0 && <span> · 다녀온 역 {stations}곳</span>}
      </p>
      {!records.length ? (
        <div className="local-empty">
          <h2>아직 기록이 없어요</h2>
          <p>지도에서 역을 눌러 첫 발자취를 남겨보세요.</p>
        </div>
      ) : (
        !visible.length && (
          <div className="local-empty">
            <h2>찾는 기록이 없어요</h2>
            <p>다른 역 이름이나 단어로 검색해보세요.</p>
          </div>
        )
      )}
      {months.map((month) => {
        const items = shown.filter((record) => record.date.startsWith(month))
        return (
          <section key={month} className="local-month" aria-label={`${month.slice(0, 4)}년 ${Number(month.slice(5))}월`}>
            <h2 className="local-month-head">
              {month.slice(0, 4)}년 {Number(month.slice(5))}월<small>{monthCount(month)}개</small>
            </h2>
            {mode === 'list' ? (
              items.map((record) => (
                <RecordRow
                  key={record.id}
                  record={record}
                  context="list"
                  onOpen={() => onOpenRecord(record.id)}
                />
              ))
            ) : (
              <div className="local-grid">
                {items.map((record) => {
                  const name = stationByCode.get(record.stationCode)?.name ?? '',
                    title = record.place || name
                  return (
                    <button
                      type="button"
                      key={record.id}
                      className="local-grid-item"
                      aria-label={`${record.date} ${title}`}
                      onClick={() => onOpenRecord(record.id)}
                    >
                      {record.photos[0] ? (
                        <Photo thumbnail id={record.photos[0].id} alt="" />
                      ) : (
                        <span className="local-photo local-photo-none" aria-hidden="true" />
                      )}
                      <span aria-hidden="true">{name}</span>
                    </button>
                  )
                })}
              </div>
            )}
          </section>
        )
      })}
      {visible.length > limit && (
        <Button type="button" onClick={() => setLimit((previous) => previous + PAGE)}>
          기록 더 보기
        </Button>
      )}
    </section>
  )
}

/**
 * 스펙 18 §4.4: 지난 오늘을 펼치면 항목이 한꺼번에 그려진다. 사진은 저장소에서 읽어야 해서(img의 loading="lazy"가
 * 닿지 않음) 화면 가까이 온 항목부터 읽는다. 그 전에는 같은 크기의 빈 칸을 둔다.
 */
function NearPhoto({ id }: { id: string }) {
  const holder = useRef<HTMLSpanElement>(null),
    [near, setNear] = useState(false)
  useEffect(() => {
    const element = holder.current
    if (near || !element) return
    if (typeof IntersectionObserver === 'undefined') {
      setNear(true)
      return
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) setNear(true)
    }, { rootMargin: '200px' })
    observer.observe(element)
    return () => observer.disconnect()
  }, [near])
  return near ? (
    <Photo thumbnail id={id} alt="" />
  ) : (
    <span ref={holder} className="local-photo" aria-hidden="true">
      <span className="local-photo-loading" />
    </span>
  )
}

// 처음 보여 줄 지난 오늘 항목 수(스펙 18 R-13). 나머지는 같은 자리에서 펼친다.
const MEMORY_PREVIEW = 3

/**
 * 스펙 18 R-08~R-14: 지난 오늘의 발자취. 해당 기록이 없거나 오늘 숨겼으면 아무것도 그리지 않는다.
 * 오늘은 기기 로컬 날짜이고, 탭을 열 때(이 컴포넌트가 새로 그려질 때)와 앱이 다시 보일 때 다시 계산한다.
 */
function Memories({
  records,
  hiddenOn,
  closedOn,
  onClose,
  onOpenRecord
}: {
  records: LocalRecord[]
  hiddenOn: string | null
  closedOn: string | null
  onClose: (today: string) => void
  onOpenRecord: (id: string) => void
}) {
  const [today, setToday] = useState(localDateKey),
    [expanded, setExpanded] = useState(false)
  const firstExtra = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') setToday(localDateKey())
    }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [])
  // 다른 창에서 닫아 숨김 날짜가 바뀌면, 이 창이 자정을 넘겨 열려 있었을 수 있으니 오늘을 다시 계산한다.
  useEffect(() => setToday(localDateKey()), [hiddenOn])
  useEffect(() => {
    if (expanded) firstExtra.current?.focus()
  }, [expanded])
  const memories = memoriesOn(records, today)
  // 다른 탭·창에서 닫으면 상태 변경 알림으로 hiddenOn이 바뀌어 함께 숨는다.
  if (hiddenOn === today || closedOn === today || !memories.length) return null
  const shown = expanded ? memories : memories.slice(0, MEMORY_PREVIEW)
  return (
    <section className="local-memories" aria-labelledby="local-memories-title">
      <div className="local-memories-head">
        <h2 id="local-memories-title">지난 오늘의 발자취</h2>
        <button
          type="button"
          className="local-text-button"
          // 보이는 글자 "닫기"로 시작해야 음성 명령("닫기 누르기")으로도 찾을 수 있다(WCAG 2.5.3).
          aria-label="닫기, 지난 오늘의 발자취 오늘은 숨기기"
          onClick={() => {
            // R-14: 탭을 연 채 자정을 넘겼을 수 있으므로, 연 때가 아니라 누른 때의 날짜로 숨긴다.
            const now = localDateKey()
            setToday(now)
            onClose(now)
          }}
        >
          닫기
        </button>
      </div>
      <ul>
        {shown.map(({ record, yearsAgo, leapAdjusted }, index) => {
          const station = stationLabel(stationByCode.get(record.stationCode)?.name ?? '역')
          const when = leapAdjusted ? `${yearsAgo}년 전 2월 29일` : `${yearsAgo}년 전 오늘`,
            date = formatVisitedOn(record.date).dateLabel
          return (
            <li key={record.id}>
              <button
                type="button"
                ref={index === MEMORY_PREVIEW ? firstExtra : undefined}
                aria-label={[when, date, station, record.place].filter(Boolean).join(', ')}
                onClick={() => onOpenRecord(record.id)}
              >
                {record.photos[0] ? (
                  <NearPhoto id={record.photos[0].id} />
                ) : (
                  <span className="local-photo local-photo-none" aria-hidden="true" />
                )}
                <span className="local-memories-text" aria-hidden="true">
                  <small>
                    {when} · {date}
                  </small>
                  <b>{station}</b>
                  {record.place && <span>{record.place}</span>}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
      {!expanded && memories.length > MEMORY_PREVIEW && (
        <button type="button" className="local-text-button" onClick={() => setExpanded(true)}>
          {memories.length - MEMORY_PREVIEW}개 더 보기
        </button>
      )}
    </section>
  )
}
