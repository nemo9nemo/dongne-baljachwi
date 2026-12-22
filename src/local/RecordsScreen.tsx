import { useState } from 'react'
import { stationByCode } from './catalog'
import type { LocalRecord } from './model'
import { Button } from '../components/ui/button'
import { Photo, RecordRow } from './components'

const fold = (value: string) => value.normalize('NFC').toLocaleLowerCase('ko')
// 한 번에 그리는 기록 수. 사진 썸네일 디코딩이 많아지면 스크롤이 끊긴다.
const PAGE = 50

/** 기록 탭 (시안 2026-12-21 확정안): 월별 머리말, 목록/사진 보기, 역·장소·내용·태그 검색. */
export function RecordsScreen({
  readonly,
  records,
  onOpenRecord,
  onCreate
}: {
  readonly: boolean
  /** 최신순으로 정렬된 현재 맵의 기록 */
  records: LocalRecord[]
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
