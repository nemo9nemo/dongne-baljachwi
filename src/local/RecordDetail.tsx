import { useState } from 'react'
import { stationByCode } from './catalog'
import { isReadOnly, type LocalRecord } from './model'
import { mutate } from './storage'
import { Button } from '../components/ui/button'
import { Modal, Photo } from './components'

/** 기록 상세. 4단계에서 전체 화면 상세·수정 흐름으로 바꾼다. 지금은 기존 대화상자를 분리만 했다. */
export function RecordDetail({
  mapId,
  record,
  readonly,
  perform,
  onEdit,
  onClose
}: {
  mapId: string
  record: LocalRecord
  readonly: boolean
  perform: (action: () => Promise<void>, success?: string) => Promise<void>
  onEdit: () => void
  onClose: () => void
}) {
  const [viewer, setViewer] = useState<string | null>(null),
    station = stationByCode.get(record.stationCode)?.name
  const remove = () =>
    perform(
      () =>
        mutate((state) => {
          const target = state.maps.find((item) => item.id === mapId)
          if (!target || isReadOnly(target)) throw new Error('기록을 삭제할 수 없어요.')
          const current = target.records.find((item) => item.id === record.id)
          if (current?.revision !== record.revision)
            throw new Error('기록이 변경됐어요. 다시 열어주세요.')
          target.records = target.records.filter((item) => item.id !== record.id)
          target.revision++
        }).then(onClose),
      '기록을 삭제했어요.'
    )
  if (viewer && record.photos.some((photo) => photo.id === viewer))
    return (
      <Modal title="사진 보기" onClose={() => setViewer(null)}>
        <div className="local-viewer">
          <Photo id={viewer} alt="선택한 사진" />
        </div>
      </Modal>
    )
  return (
    <Modal title={record.place || station || '기록'} onClose={onClose}>
      <div className="local-detail">
        <p className="local-muted">
          {record.date} · {station}역 · 작성자{' '}
          {record.author === '나' && record.originId ? '원본 작성자' : record.author}
        </p>
        <div className="local-detail-photos">
          {record.photos.map((photo, index) => (
            <Photo
              key={photo.id}
              id={photo.id}
              alt={`기록 사진 ${index + 1}`}
              onClick={() => setViewer(photo.id)}
            />
          ))}
        </div>
        <p className="local-note">{record.note || '이곳에 발자취를 남겼어요.'}</p>
        <p>
          {record.mood} {record.weather}
        </p>
        <p className="local-tags">{record.tags.map((tag) => '#' + tag).join(' ')}</p>
        {!readonly && (
          <div className="local-actions">
            <Button type="button" onClick={onEdit}>
              수정
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => {
                if (confirm('이 기록과 연결된 사진을 삭제할까요?')) void remove()
              }}
            >
              삭제
            </Button>
          </div>
        )}
      </div>
    </Modal>
  )
}
