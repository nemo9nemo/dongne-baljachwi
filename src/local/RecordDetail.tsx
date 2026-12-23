import { useEffect, useRef, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { lineGroupsOf, stationByCode, stationLabel } from './catalog'
import type { LocalRecord } from './model'
import { Button } from '../components/ui/button'
import { ConfirmDialog, Layer, Modal, Photo } from './components'
import { weekdayOf } from './ui-utils'

/** 기록 상세 (시안 2026-12-21 확정안). 모바일 전체 화면, 900px 이상 가운데 패널. */
export function RecordDetail({
  record,
  readonly,
  onEdit,
  onDelete,
  onShowOnMap,
  onClose
}: {
  record: LocalRecord
  readonly: boolean
  onEdit: () => void
  onDelete: (record: LocalRecord) => void
  onShowOnMap: (stationCode: string) => void
  onClose: () => void
}) {
  const [viewer, setViewer] = useState<string | null>(null),
    [index, setIndex] = useState(0),
    [menu, setMenu] = useState(false),
    [ask, setAsk] = useState(false),
    menuRef = useRef<HTMLDivElement>(null)
  // 메뉴는 바깥을 누르거나 Esc를 누르면 닫혀야 한다(QA #12). Esc는 층까지 닫지 않도록,
  // 층(Radix)이 듣는 document보다 먼저 받는 window 캡처 단계에서 멈춘다.
  useEffect(() => {
    if (!menu) return
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) setMenu(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setMenu(false)
    }
    document.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', escape, true)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', escape, true)
    }
  }, [menu])
  const station = stationByCode.get(record.stationCode),
    color = station ? lineGroupsOf(station.lineCodes)[0]?.color : undefined,
    title = record.place || station?.name || '기록',
    count = record.photos.length
  return (
    <Layer onClose={onClose}>
      <div className="local-layer-bar">
        {/* 왼쪽 화살표지만 하는 일은 이 층을 닫는 것이라 이름을 '닫기'로 둔다. */}
        <button type="button" className="local-icon-button" aria-label="닫기" onClick={onClose}>
          ←
        </button>
        <span className="local-layer-name">기록</span>
        {!readonly && (
          <>
            <Button type="button" className="local-bar-action" onClick={onEdit}>
              수정
            </Button>
            <div className="local-menu" ref={menuRef}>
              <button
                type="button"
                className="local-icon-button"
                aria-label="더보기"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              >
                ⋯
              </button>
              {menu && (
                <div className="local-menu-list">
                  <button
                    type="button"
                    onClick={() => {
                      setMenu(false)
                      setAsk(true)
                    }}
                  >
                    삭제
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
      <div className="local-layer-body">
        {count > 0 && (
          <div className="local-carousel-wrap">
            <div
              className="local-carousel"
              onScroll={(event) => {
                const target = event.currentTarget
                setIndex(Math.round(target.scrollLeft / Math.max(1, target.clientWidth)))
              }}
            >
              {record.photos.map((photo, position) => (
                <Photo
                  key={photo.id}
                  id={photo.id}
                  alt={`기록 사진 ${position + 1}`}
                  onClick={() => setViewer(photo.id)}
                />
              ))}
            </div>
            {count > 1 && (
              <span className="local-carousel-count" aria-hidden="true">
                {Math.min(index + 1, count)}/{count}
              </span>
            )}
          </div>
        )}
        <div className="local-detail">
          <p className="local-detail-meta">
            <span>
              <i style={{ background: color }} aria-hidden="true" />
              {station && stationLabel(station.name)}
            </span>
            <span>
              {record.date.replaceAll('-', '.')} ({weekdayOf(record.date)})
            </span>
            {(record.mood || record.weather) && (
              <span>
                {record.mood}
                {record.weather}
              </span>
            )}
          </p>
          <Dialog.Title className="local-detail-title">{title}</Dialog.Title>
          <p className="local-note">{record.note || '이곳에 발자취를 남겼어요.'}</p>
          {record.tags.length > 0 && (
            <p className="local-detail-tags">
              {record.tags.map((tag) => (
                <span key={tag} className="local-tag">
                  #{tag}
                </span>
              ))}
            </p>
          )}
          <p className="local-muted">
            작성자 {record.author === '나' && record.originId ? '원본 작성자' : record.author}
          </p>
          <Button type="button" onClick={() => onShowOnMap(record.stationCode)}>
            지도에서 보기
          </Button>
        </div>
      </div>
      {viewer && record.photos.some((photo) => photo.id === viewer) && (
        <Modal title="사진 보기" onClose={() => setViewer(null)}>
          <div className="local-viewer">
            <Photo id={viewer} alt="선택한 사진" />
          </div>
        </Modal>
      )}
      {ask && (
        <ConfirmDialog
          title="이 발자취를 삭제할까요?"
          body="사진과 일기가 함께 삭제되고, 되돌릴 수 없어요."
          confirmLabel="삭제"
          danger
          onCancel={() => setAsk(false)}
          onConfirm={() => {
            setAsk(false)
            onDelete(record)
          }}
        />
      )}
    </Layer>
  )
}
