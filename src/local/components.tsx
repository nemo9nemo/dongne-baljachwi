import type { ReactNode } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Button } from '../components/ui/button'
import { lineGroupsOf, stationByCode, stationLabel } from './catalog'
import type { LocalRecord } from './model'
import { usePhotoUrl } from './use-photo-url'
import { weekdayOf } from './ui-utils'

export function Photo({
  id,
  blob,
  alt,
  onClick,
  actionLabel,
  thumbnail = false
}: {
  id?: string
  blob?: Blob
  alt: string
  onClick?: () => void
  /** 누르면 하는 일을 스크린 리더에 알린다. 기본은 크게 보기. */
  actionLabel?: string
  thumbnail?: boolean
}) {
  const { url, failed } = usePhotoUrl(id, thumbnail, blob)
  // 읽는 중에는 빈 칸(배경색)만 두고, 실제로 읽지 못했을 때만 안내한다.
  const content = url ? (
    <img src={url} alt={alt} loading="lazy" />
  ) : failed ? (
    <span className="local-photo-missing">사진을 읽을 수 없어요</span>
  ) : (
    <span className="local-photo-loading" role="img" aria-label={alt + ' 불러오는 중'} />
  )
  return onClick ? (
    <button type="button" className="local-photo" onClick={onClick} aria-label={actionLabel ?? alt + ' 크게 보기'}>
      {content}
    </button>
  ) : (
    <div className="local-photo">{content}</div>
  )
}
/** 기록 한 줄: 날짜 · 대표 사진 · 역/제목/내용. 기록 탭 목록과 역 시트가 같이 쓴다. */
export function RecordRow({
  record,
  context,
  onOpen
}: {
  record: LocalRecord
  /** list: 월 머리말 아래라 역 이름을, station: 같은 역 목록이라 연·월을 보조 줄에 쓴다. */
  context: 'list' | 'station'
  onOpen: () => void
}) {
  const station = stationByCode.get(record.stationCode),
    color = station ? lineGroupsOf(station.lineCodes)[0]?.color : undefined,
    title = record.place || station?.name || '기록'
  return (
    <article className="local-record">
      <button type="button" className="local-record-open" onClick={onOpen}>
        <span className="local-record-date">
          <b>{Number(record.date.slice(8))}</b>
          <small>{weekdayOf(record.date)}</small>
        </span>
        {record.photos[0] ? (
          // 제목이 바로 옆에 있으니 대표 사진은 장식으로 둔다. 버튼 이름이 길게 반복되지 않는다.
          <Photo thumbnail id={record.photos[0].id} alt="" />
        ) : (
          <span className="local-photo local-photo-none" aria-hidden="true" />
        )}
        <span className="local-record-text">
          <small>
            {context === 'list' ? (
              <>
                <i style={{ background: color }} aria-hidden="true" />
                {station && stationLabel(station.name)}
              </>
            ) : (
              `${record.date.slice(0, 4)}년 ${Number(record.date.slice(5, 7))}월`
            )}
          </small>
          <span role="heading" aria-level={3}>
            {title}
          </span>
          <span>{record.note || '이곳에 발자취를 남겼어요.'}</span>
        </span>
      </button>
    </article>
  )
}
export function Modal({
  title,
  children,
  onClose
}: {
  title: string
  children: ReactNode
  onClose: () => void
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="local-overlay" />
        <Dialog.Content className="local-dialog" aria-describedby={undefined}>
          <div className="local-dialog-heading">
            <Dialog.Title>{title}</Dialog.Title>
            <button type="button" onClick={onClose} aria-label="닫기">
              ×
            </button>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
/** 확인 대화상자. 브라우저 confirm()은 Android WebView에서 앱과 어울리지 않고 문구도 고를 수 없다. */
export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  cancelLabel = '취소',
  danger = false,
  onConfirm,
  onCancel
}: {
  title: string
  body: string
  confirmLabel: string
  cancelLabel?: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onCancel()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="local-overlay local-overlay-top" />
        <Dialog.Content role="alertdialog" className="local-dialog local-confirm">
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description>{body}</Dialog.Description>
          <div className="local-confirm-actions">
            <Button type="button" onClick={onCancel}>
              {cancelLabel}
            </Button>
            <Button type="button" variant={danger ? 'destructive' : 'default'} onClick={onConfirm}>
              {confirmLabel}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

/** 기록 상세·수정처럼 화면을 덮는 층. 모바일은 전체 화면, 900px 이상은 가운데 패널이다. */
export function Layer({
  onClose,
  children
}: {
  /** 층의 이름은 내용 안의 Dialog.Title이 맡는다. */
  onClose: () => void
  children: ReactNode
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="local-overlay" />
        <Dialog.Content className="local-layer" aria-describedby={undefined}>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
