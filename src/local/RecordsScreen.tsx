import { useState } from 'react'
import { stationByCode } from './catalog'
import type { LocalRecord } from './model'
import { Button } from '../components/ui/button'
import { RecordCard } from './components'

const fold = (value: string) => value.normalize('NFC').toLocaleLowerCase('ko')

/** 기록 탭. 4단계에서 목록·사진 보기로 다시 짠다. 지금은 기존 타임라인을 화면 단위로 분리만 했다. */
export function RecordsScreen({
  title,
  readonly,
  records,
  onOpenRecord,
  onCreate
}: {
  title: string
  readonly: boolean
  /** 최신순으로 정렬된 현재 맵의 기록 */
  records: LocalRecord[]
  onOpenRecord: (id: string) => void
  onCreate: () => void
}) {
  const [filter, setFilter] = useState(''),
    [tag, setTag] = useState(''),
    [start, setStart] = useState(''),
    [end, setEnd] = useState('')
  const [limit, setLimit] = useState(50)
  const tagNames = [...new Set(records.flatMap((record) => record.tags))].sort()
  const visible = records.filter((record) => {
    const text = fold(
      [record.place, record.note, stationByCode.get(record.stationCode)?.name ?? ''].join(' ')
    )
    return (
      (!filter || text.includes(fold(filter))) &&
      (!tag || record.tags.some((value) => fold(value) === fold(tag))) &&
      (!start || record.date >= start) &&
      (!end || record.date <= end)
    )
  })
  // 조건이 바뀌면 처음 50개부터 다시 보여준다.
  const narrow = (apply: () => void) => {
    apply()
    setLimit(50)
  }
  return (
    <section className="local-timeline">
      <div className="local-section-heading">
        <h2>{title}</h2>
        {!readonly && (
          <Button type="button" variant="default" onClick={onCreate}>
            기록 남기기 ＋
          </Button>
        )}
      </div>
      <div className="local-filters">
        <label>
          기록 검색
          <input
            value={filter}
            onChange={(event) => narrow(() => setFilter(event.target.value))}
            placeholder="역·장소·이야기"
          />
        </label>
        <label>
          태그
          <select value={tag} onChange={(event) => narrow(() => setTag(event.target.value))}>
            <option value="">모든 태그</option>
            {tagNames.map((tag) => (
              <option key={tag}>{tag}</option>
            ))}
          </select>
        </label>
        <label>
          시작일
          <input
            type="date"
            value={start}
            onChange={(event) => narrow(() => setStart(event.target.value))}
          />
        </label>
        <label>
          종료일
          <input
            type="date"
            value={end}
            onChange={(event) => narrow(() => setEnd(event.target.value))}
          />
        </label>
      </div>
      {start && end && start > end && (
        <p role="alert" className="local-error">
          시작일이 종료일보다 늦어요.
        </p>
      )}
      <p className="local-muted">기록 {visible.length}개</p>
      {visible.slice(0, limit).map((record) => (
        <RecordCard key={record.id} record={record} onOpen={() => onOpenRecord(record.id)} />
      ))}
      {visible.length > limit && (
        <Button onClick={() => setLimit((previous) => previous + 50)}>기록 더 보기</Button>
      )}
      {!visible.length && (
        <div className="local-empty">
          <h3>{records.length ? '조건에 맞는 기록이 없어요' : '아직 기록이 없어요'}</h3>
          <p>역과 날짜만 선택해도 첫 발자취를 남길 수 있어요.</p>
        </div>
      )}
    </section>
  )
}
