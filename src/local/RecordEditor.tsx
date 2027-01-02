import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Button } from '../components/ui/button'
import { ACCEPTED_MIME, preparePhoto, prepareThumbnail } from '../lib/image-preparation'
import { todayKst } from '../lib/format-date'
import { lineGroupsOf, searchStations, stationByCode, stationLabel } from './catalog'
import {
  digest,
  isReadOnly,
  validateRecord,
  type LocalMap,
  type LocalPhoto,
  type LocalRecord,
  type StoredPhoto
} from './model'
import { getState, mutate } from './storage'
import { celebrateInTransaction } from './revisit'
import { ConfirmDialog, Layer, Photo } from './components'
import { errorMessage } from './ui-utils'

// 기존 기록과 호환되도록 저장 값은 이전 선택지(이모지)를 그대로 쓴다.
const MOODS = ['😊', '🙂', '😐', '😔', '🥰']
const WEATHERS = ['☀️', '⛅', '☁️', '🌧️', '❄️']
// validateRecord와 같은 상한. 입력 단계에서 막아야 저장을 눌렀을 때 거절당하지 않는다.
const MAX_PHOTOS = 10,
  MAX_TAGS = 20,
  MAX_TAG_LENGTH = 30,
  MAX_PLACE = 80,
  MAX_NOTE = 1000

type Draft = {
  stationCode: string
  date: string
  place: string
  note: string
  tags: string[]
  mood: string
  weather: string
  photos: LocalPhoto[]
}

function Choices({
  label,
  options,
  value,
  onChange,
  disabled
}: {
  label: string
  options: string[]
  value: string
  onChange: (value: string) => void
  disabled: boolean
}) {
  return (
    <div className="local-edit-field">
      <span>{label}</span>
      <div className="local-choices" role="group" aria-label={label}>
        {options.map((option) => (
          <button
            type="button"
            key={option}
            aria-pressed={value === option}
            disabled={disabled}
            // 다시 누르면 선택을 풀 수 있어야 한다. 기분·날씨는 선택 항목이다.
            onClick={() => onChange(value === option ? '' : option)}
          >
            {option}
          </button>
        ))}
      </div>
    </div>
  )
}

/** 기록 작성·수정 (시안 2026-12-21 확정안). 저장은 바뀐 것이 있고 역이 정해졌을 때만 열린다. */
/*
 * 기기 저장 모드의 사진 원본 상한. 예전 Supabase 버킷의 10MB 제한은 최신 휴대폰의 고화소 사진(50MP 이상)을
 * 막았다. 어차피 긴 변 2048px로 다시 인코딩하므로, 디코딩 메모리가 감당할 정도까지만 받는다.
 */
const MAX_LOCAL_SOURCE_BYTES = 40 * 1024 * 1024

function photoProblem(file: File): string | null {
  // 확장자가 아니라 MIME으로 본다. HEIC는 type이 'image/heic' 또는 빈 문자열로 온다.
  if (!(ACCEPTED_MIME as readonly string[]).includes(file.type))
    return 'JPG·PNG·WebP만 넣을 수 있어요. HEIC 사진이면 다른 형식으로 저장해 주세요.'
  if (file.size > MAX_LOCAL_SOURCE_BYTES) return '40MB 이하 사진만 넣을 수 있어요.'
  return null
}

export function RecordEditor({
  map,
  record,
  station,
  leaveRequest,
  onDirtyChange,
  onClose,
  onSaved,
  onDelete
}: {
  map: LocalMap
  record: LocalRecord | null
  station: string
  /** 바깥(Android 뒤로가기)에서 닫기를 요청할 때마다 1씩 늘어난다. */
  leaveRequest: number
  onDirtyChange: (dirty: boolean) => void
  onClose: () => void
  /** 저장 성공 뒤 한 번. `celebration`은 같은 저장 트랜잭션에서 정한 축하 문구다(스펙 18 R-16, 없으면 null). */
  onSaved: (id: string, celebration: string | null) => void
  onDelete: (record: LocalRecord) => void
}) {
  const initial = useMemo<Draft>(
    () => ({
      stationCode: record?.stationCode ?? station,
      date: record?.date ?? todayKst(),
      place: record?.place ?? '',
      note: record?.note ?? '',
      tags: record?.tags ?? [],
      mood: record?.mood ?? '',
      weather: record?.weather ?? '',
      photos: record?.photos ?? []
    }),
    [record, station]
  )
  const [draft, setDraft] = useState(initial),
    [prepared, setPrepared] = useState<StoredPhoto[]>([])
  const [search, setSearch] = useState(''),
    [tagInput, setTagInput] = useState('')
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [ask, setAsk] = useState<'leave' | 'delete' | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const update = (patch: Partial<Draft>) => setDraft((previous) => ({ ...previous, ...patch }))
  const dirty = tagInput.trim() !== '' || JSON.stringify(draft) !== JSON.stringify(initial)
  // 새 기록은 역만 정해지면 바로 저장할 수 있다. 수정은 바뀐 것이 있어야 저장이 의미 있다.
  const canSave = !busy && Boolean(draft.stationCode) && Boolean(draft.date) && (!record || dirty)
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange])
  useEffect(() => {
    const leave = (event: BeforeUnloadEvent) => {
      if (dirty) {
        event.preventDefault()
        event.returnValue = ''
      }
    }
    addEventListener('beforeunload', leave)
    return () => removeEventListener('beforeunload', leave)
  }, [dirty])
  function requestClose() {
    if (busy) return
    if (dirty) setAsk('leave')
    else onClose()
  }
  // 바깥의 닫기 요청은 요청 번호가 바뀔 때만 처리한다. 최신 닫기 함수는 ref로 넘겨받는다.
  const closer = useRef(requestClose),
    lastLeave = useRef(leaveRequest)
  useEffect(() => {
    closer.current = requestClose
  })
  useEffect(() => {
    if (leaveRequest === lastLeave.current) return
    lastLeave.current = leaveRequest
    closer.current()
  }, [leaveRequest])
  function addTag(value: string) {
    const tag = value.trim().replace(/^#/, '').slice(0, MAX_TAG_LENGTH)
    if (tag && !draft.tags.includes(tag) && draft.tags.length < MAX_TAGS)
      update({ tags: [...draft.tags, tag] })
    setTagInput('')
  }
  async function addPhotos(files: FileList | null) {
    if (!files || busy) return
    setBusy(true)
    setError('')
    try {
      // 한 장이 문제여도 고른 사진 전체를 버리지 않는다. 받을 수 있는 만큼 받고, 뺀 사진만 알린다.
      const room = MAX_PHOTOS - draft.photos.length,
        chosen = [...files].slice(0, room),
        skipped: string[] = []
      if (files.length > room) skipped.push(`최대 ${MAX_PHOTOS}장이라 ${files.length - room}장은 넣지 않았어요.`)
      const additions: LocalPhoto[] = [],
        blobs: StoredPhoto[] = []
      for (const file of chosen) {
        const problem = photoProblem(file)
        if (problem) {
          skipped.push(`${file.name} — ${problem}`)
          continue
        }
        let photo
        try {
          photo = await preparePhoto(file)
        } catch {
          skipped.push(`${file.name} — 사진을 읽지 못했어요.`)
          continue
        }
        const id = crypto.randomUUID()
        additions.push({
          id,
          bytes: photo.byteSize,
          width: photo.width,
          height: photo.height,
          type: 'image/jpeg',
          hash: await digest(photo.blob)
        })
        blobs.push({ id, blob: photo.blob, thumbnail: await prepareThumbnail(photo.blob) })
      }
      setDraft((previous) => ({ ...previous, photos: [...previous.photos, ...additions] }))
      setPrepared((previous) => [...previous, ...blobs])
      if (skipped.length) setError(skipped.join(' '))
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
      if (input.current) input.current.value = ''
    }
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    if (!canSave) return
    setBusy(true)
    setError('')
    try {
      const now = new Date().toISOString(),
        id = record?.id ?? crypto.randomUUID(),
        pending = tagInput.trim().replace(/^#/, '').slice(0, MAX_TAG_LENGTH)
      const next = validateRecord({
        id,
        ...draft,
        // 입력창에 남은 태그도 사용자가 쓴 것이므로 저장에 넣는다.
        tags: pending && !draft.tags.includes(pending) ? [...draft.tags, pending] : draft.tags,
        revision: (record?.revision ?? -1) + 1,
        createdAt: record?.createdAt ?? now,
        updatedAt: now,
        author: record?.author ?? getState().name,
        ...(record?.originId ? { originId: record.originId } : {})
      })
      // 스펙 18 R-18·R-19: 축하 판정과 축하 기록은 이 저장 트랜잭션 안에서 최신 상태로 한다. 탭이 여러 개여도
      // 트랜잭션은 하나씩 차례로 확정되므로, 남이 채운 역을 이 저장의 완주로 세거나 표시를 덮어쓰지 않는다.
      let celebration: string | null = null
      await mutate((state) => {
        const target = state.maps.find((item) => item.id === map.id)
        if (!target || isReadOnly(target)) throw new Error('현재 맵에는 기록을 수정할 수 없어요.')
        const existing = target.records.find((item) => item.id === id)
        if (record && (!existing || existing.revision !== record.revision))
          throw new Error('다른 화면에서 기록이 바뀌었어요. 닫은 뒤 최신 기록을 다시 열어주세요.')
        const before = [...target.records]
        target.records = existing
          ? target.records.map((item) => (item.id === id ? next : item))
          : [...target.records, next]
        target.revision++
        celebration = celebrateInTransaction(state, map.id, id, !existing, before)
      }, prepared)
      setTagInput('')
      onDirtyChange(false)
      onSaved(id, celebration)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }
  const selected = stationByCode.get(draft.stationCode),
    results = searchStations(search)
  return (
    <Layer onClose={requestClose}>
      <form
        className="local-layer-form"
        onSubmit={(event) => void save(event)}
        onKeyDown={(event) => {
          // 입력칸의 Enter는 브라우저가 폼 제출로 바꿔, 일기·사진을 쓰기 전에 저장되고 화면이 닫힌다.
          // 저장은 위쪽 "저장" 버튼으로만 한다. 여러 줄 입력(textarea)의 줄바꿈은 그대로 둔다.
          // 한글 조합 중 Enter는 글자 확정에만 쓰이고 제출되지 않으니 막지 않는다.
          if (
            event.key === 'Enter' &&
            !event.nativeEvent.isComposing &&
            event.target instanceof HTMLInputElement
          )
            event.preventDefault()
        }}
      >
        <div className="local-layer-bar">
          <button type="button" className="local-icon-button" aria-label="닫기" onClick={requestClose}>
            ×
          </button>
          <Dialog.Title>{record ? '기록 수정' : '발자취 남기기'}</Dialog.Title>
          <Button type="submit" variant="default" disabled={!canSave} className="local-bar-action">
            {busy ? '저장 중…' : '저장'}
          </Button>
        </div>
        <div className="local-layer-body local-edit">
          <div className="local-edit-field">
            <span>
              사진 <small className="local-muted">{draft.photos.length}/10 · 첫 사진이 대표</small>
            </span>
            <div className="local-edit-photos">
              {draft.photos.map((photo, index) => (
                <div key={photo.id} className="local-edit-photo">
                  <Photo
                    id={photo.id}
                    blob={prepared.find((item) => item.id === photo.id)?.blob}
                    alt={`첨부 사진 ${index + 1}`}
                    actionLabel={`첨부 사진 ${index + 1}을 대표 사진으로 정하기`}
                    thumbnail={!prepared.some((item) => item.id === photo.id)}
                    onClick={
                      index
                        ? () =>
                            update({
                              photos: [photo, ...draft.photos.filter((item) => item.id !== photo.id)]
                            })
                        : undefined
                    }
                  />
                  {index === 0 && <span className="local-edit-badge">대표</span>}
                  <button
                    type="button"
                    className="local-edit-remove"
                    aria-label={`첨부 사진 ${index + 1} 삭제`}
                    disabled={busy}
                    onClick={() =>
                      update({ photos: draft.photos.filter((item) => item.id !== photo.id) })
                    }
                  >
                    ×
                  </button>
                </div>
              ))}
              {draft.photos.length < MAX_PHOTOS && (
                <label className="local-edit-add">
                  <span aria-hidden="true">＋</span>
                  <input
                    ref={input}
                    aria-label="사진 파일 선택"
                    className="local-sr"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    onChange={(event) => void addPhotos(event.target.files)}
                    disabled={busy}
                  />
                </label>
              )}
            </div>
            <small className="local-muted">
              {draft.photos.length > 1 && '다른 사진을 누르면 대표로 바뀌어요. '}기기에 복사해
              보관해요. JPG·PNG·WebP, 원본 10MB 이하.
            </small>
          </div>
          <div className="local-edit-field">
            <span>역</span>
            <p className="local-edit-station">
              {selected ? (
                <>
                  <i
                    style={{ background: lineGroupsOf(selected.lineCodes)[0]?.color }}
                    aria-hidden="true"
                  />
                  {stationLabel(selected.name)}
                </>
              ) : (
                '역을 선택해주세요'
              )}
            </p>
            <label className="local-sr" htmlFor="local-edit-station-search">
              기록할 역 검색
            </label>
            <input
              id="local-edit-station-search"
              value={search}
              placeholder={selected ? '다른 역으로 바꾸기' : '역 이름 검색'}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={(event) => {
                // Enter는 첫 검색 결과를 고른다. 한글 조합 중 Enter는 글자 확정이라 건너뛴다.
                if (event.key !== 'Enter' || event.nativeEvent.isComposing || !results[0]) return
                update({ stationCode: results[0].code })
                setSearch('')
              }}
              disabled={busy}
              autoComplete="off"
              enterKeyHint="search"
            />
            {search && (
              <ul className="local-results">
                {results.map((item) => (
                  <li key={item.code}>
                    <button
                      type="button"
                      onClick={() => {
                        update({ stationCode: item.code })
                        setSearch('')
                      }}
                    >
                      {item.name}
                      <span>
                        {lineGroupsOf(item.lineCodes)
                          .map((group) => group.name)
                          .join(' · ')}
                      </span>
                    </button>
                  </li>
                ))}
                {!results.length && <li className="local-results-empty">일치하는 역이 없어요</li>}
              </ul>
            )}
          </div>
          <label className="local-edit-field">
            <span>방문 날짜</span>
            <input
              type="date"
              required
              value={draft.date}
              max={todayKst()}
              onChange={(event) => update({ date: event.target.value })}
              disabled={busy}
            />
          </label>
          <label className="local-edit-field">
            <span>
              장소 이름 <small className="local-muted">선택 · {draft.place.length}/{MAX_PLACE}</small>
            </span>
            <input
              maxLength={MAX_PLACE}
              value={draft.place}
              placeholder="카페, 공원, 동네 이름"
              onChange={(event) => update({ place: event.target.value })}
              disabled={busy}
            />
          </label>
          <label className="local-edit-field">
            <span>
              기억할 이야기 <small className="local-muted">선택 · {draft.note.length}/{MAX_NOTE}</small>
            </span>
            <textarea
              rows={6}
              maxLength={MAX_NOTE}
              value={draft.note}
              placeholder="오늘의 한 장면을 남겨보세요."
              onChange={(event) => update({ note: event.target.value })}
              disabled={busy}
            />
          </label>
          <Choices
            label="기분"
            options={MOODS}
            value={draft.mood}
            onChange={(mood) => update({ mood })}
            disabled={busy}
          />
          <Choices
            label="날씨"
            options={WEATHERS}
            value={draft.weather}
            onChange={(weather) => update({ weather })}
            disabled={busy}
          />
          <div className="local-edit-field">
            <span>
              태그 <small className="local-muted">Enter로 추가</small>
            </span>
            <div className="local-edit-tags">
              {draft.tags.map((tag) => (
                <span key={tag} className="local-tag">
                  #{tag}
                  <button
                    type="button"
                    aria-label={`${tag} 태그 삭제`}
                    disabled={busy}
                    onClick={() => update({ tags: draft.tags.filter((item) => item !== tag) })}
                  >
                    ×
                  </button>
                </span>
              ))}
              {draft.tags.length < MAX_TAGS && (
                <input
                  aria-label="태그 추가"
                  value={tagInput}
                  maxLength={MAX_TAG_LENGTH}
                  placeholder="태그 추가"
                  disabled={busy}
                  onChange={(event) => setTagInput(event.target.value)}
                  onKeyDown={(event) => {
                    // 한글 조합 중 Enter는 글자 확정이므로 태그로 넣지 않는다.
                    if ((event.key === 'Enter' || event.key === ',') && !event.nativeEvent.isComposing) {
                      event.preventDefault()
                      addTag(tagInput)
                    }
                  }}
                />
              )}
            </div>
          </div>
          {error && (
            <p role="alert" className="local-error">
              {error}
            </p>
          )}
          {record && (
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={() => setAsk('delete')}
            >
              이 발자취 삭제
            </Button>
          )}
        </div>
      </form>
      {ask === 'leave' && (
        <ConfirmDialog
          title={record ? '수정한 내용이 사라져요' : '쓰던 내용이 사라져요'}
          body="저장하지 않고 나갈까요?"
          confirmLabel="나가기"
          cancelLabel="계속 쓰기"
          danger
          onCancel={() => setAsk(null)}
          onConfirm={() => {
            setAsk(null)
            onDirtyChange(false)
            onClose()
          }}
        />
      )}
      {ask === 'delete' && record && (
        <ConfirmDialog
          title="이 발자취를 삭제할까요?"
          body="사진과 일기가 함께 삭제되고, 되돌릴 수 없어요."
          confirmLabel="삭제"
          danger
          onCancel={() => setAsk(null)}
          onConfirm={() => {
            setAsk(null)
            onDirtyChange(false)
            onDelete(record)
          }}
        />
      )}
    </Layer>
  )
}
