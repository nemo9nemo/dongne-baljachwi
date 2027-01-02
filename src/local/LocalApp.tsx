import { Component, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { currentMap, isReadOnly, type LocalRecord, type LocalState } from './model'
import { getState, loadState, mutate, subscribe } from './storage'
import { Button } from '../components/ui/button'
import { Settings } from './Settings'
import { errorMessage, localTime } from './ui-utils'
import { useSharing } from './use-sharing'
import { AppShell, type Tab } from './AppShell'
import { MapScreen } from './MapScreen'
import { RecordsScreen } from './RecordsScreen'
import { RecordDetail } from './RecordDetail'
import { RecordEditor } from './RecordEditor'
import { listenAndroidBack } from './back-button'
import { BackupReminder } from './BackupReminder'
import { hideMemoriesOn } from './revisit'
import './local.css'

const tabFromHash = (): Tab =>
  location.hash === '#timeline' ? 'timeline' : location.hash === '#settings' ? 'settings' : 'map'
const pageTitles: Record<Exclude<Tab, 'map'>, string> = { timeline: '기록', settings: '내 정보' }
// 저장·삭제 알림은 잠깐 보였다 사라진다. 오류는 사용자가 닫을 때까지 남긴다.
const TOAST_MS = 3500

type Layer =
  | { kind: 'detail'; id: string }
  | { kind: 'editor'; record: LocalRecord | null; station: string }
/** 히스토리 항목에 남기는 열린 층 수. Android 뒤로가기(WebView goBack)가 앱을 끄기 전에 층부터 닫게 한다. */
const layerDepth = (state: unknown) =>
  typeof state === 'object' && state && 'dbjLayers' in state && typeof state.dbjLayers === 'number'
    ? state.dbjLayers
    : 0

function DeviceApp({ state }: { state: LocalState }) {
  const map = currentMap(state),
    readonly = isReadOnly(map)
  const [tab, setTab] = useState<Tab>(tabFromHash)
  const [layers, setLayers] = useState<Layer[]>([]),
    [leaveRequest, setLeaveRequest] = useState(0),
    [mapFocus, setMapFocus] = useState<string | null>(null),
    [backupRequest, setBackupRequest] = useState(0)
  const [error, setError] = useState(''),
    [notice, setNotice] = useState<{ text: string; id: number } | null>(null),
    [busy, setBusy] = useState(false),
    // 스펙 18 R-14·§5: 기록 탭·검색·맵이 바뀌어도 이번 실행에서 닫은 카드는 숨긴 채 둔다(저장이 실패해도).
    [memoriesClosedOn, setMemoriesClosedOn] = useState<string | null>(null)
  const closeMemories = useCallback((today: string) => {
    setMemoriesClosedOn(today)
    // 표시 상태라 저장에 실패해도 기록에는 영향이 없다. 이 실행에서는 위 값으로 숨긴다.
    hideMemoriesOn(today).catch(() => undefined)
  }, [])
  const layersRef = useRef(layers),
    editorDirty = useRef(false),
    afterClose = useRef<(() => void) | null>(null)
  const { statuses, connections } = useSharing(state),
    status = statuses[map.id]
  useEffect(() => {
    layersRef.current = layers
  }, [layers])
  useEffect(() => {
    // 새로고침 전에 열려 있던 층은 복원하지 않으므로 히스토리의 층 수도 비운다.
    if (layerDepth(history.state)) history.replaceState(null, '')
    const change = () => setTab(tabFromHash())
    const pop = (event: PopStateEvent) => {
      const target = layerDepth(event.state),
        current = layersRef.current
      // 브라우저 '앞으로'로 이미 닫은 층의 기록에 돌아오면 층은 다시 열지 않는다. 그 기록의 깊이를
      // 지금 층 수로 고쳐 두지 않으면 다음 층을 닫을 때 깊이가 하나씩 어긋나 닫히지 않는다(QA #12).
      if (current.length < target) history.replaceState({ dbjLayers: current.length }, '')
      if (current.length <= target) return
      if (current.at(-1)?.kind === 'editor' && editorDirty.current && target === current.length - 1) {
        // 쓰던 내용이 있으면 뒤로가기를 되돌리고 편집 화면에 나갈지 묻게 한다.
        history.pushState({ dbjLayers: current.length }, '')
        setLeaveRequest((value) => value + 1)
        return
      }
      setLayers(current.slice(0, target))
      if (target === 0 && afterClose.current) {
        const next = afterClose.current
        afterClose.current = null
        next()
      }
    }
    addEventListener('hashchange', change)
    addEventListener('popstate', pop)
    return () => {
      removeEventListener('hashchange', change)
      removeEventListener('popstate', pop)
    }
  }, [])
  useEffect(listenAndroidBack, [])
  // 같은 문구가 연달아 와도(예: 새 기록 저장 직후 수정 저장) 새 알림으로 다시 띄우고
  // 타이머도 다시 잰다. 문구만 상태로 두면 값이 같아 갱신이 일어나지 않는다.
  const noticeId = useRef(0)
  const notify = useCallback((text: string) => setNotice({ text, id: ++noticeId.current }), [])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), TOAST_MS)
    return () => clearTimeout(timer)
  }, [notice])
  function pushLayer(layer: Layer) {
    const next = [...layersRef.current, layer]
    layersRef.current = next
    setLayers(next)
    history.pushState({ dbjLayers: next.length }, '')
  }
  /** 층 닫기는 언제나 히스토리를 되돌려서 한다. 실제 상태 변경은 popstate가 맡아 뒤로가기와 같은 길을 탄다. */
  const closeTop = () => history.back()
  function closeAll(then?: () => void) {
    const depth = layersRef.current.length
    if (!depth) return then?.()
    afterClose.current = then ?? null
    history.go(-depth)
  }
  useEffect(() => {
    // 맵을 바꾸면 다른 맵의 기록을 띄운 층은 의미가 없다.
    if (layersRef.current.length) closeAll()
  }, [map.id])
  /** 작업이 문구를 돌려주면 결과에 따라 달라지는 알림(예: 복원한 기록 수)으로 그 문구를 쓴다. */
  async function perform(action: () => Promise<void | string>, success = '') {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice(null)
    try {
      const message = (await action()) || success
      if (message) notify(message)
    } catch (error) {
      setError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }
  function navigate(next: Tab) {
    location.hash = next
    setTab(next)
  }
  function removeRecord(record: LocalRecord) {
    void perform(
      () =>
        mutate((state) => {
          const target = state.maps.find((item) => item.id === map.id)
          if (!target || isReadOnly(target)) throw new Error('기록을 삭제할 수 없어요.')
          const current = target.records.find((item) => item.id === record.id)
          if (current?.revision !== record.revision)
            throw new Error('기록이 변경됐어요. 다시 열어주세요.')
          target.records = target.records.filter((item) => item.id !== record.id)
          target.revision++
        }).then(() => closeAll()),
      '삭제했어요'
    )
  }
  const markDirty = useCallback((dirty: boolean) => {
    editorDirty.current = dirty
  }, [])
  const clearFocus = useCallback(() => setMapFocus(null), [])
  const counts = useMemo(() => {
    const result = new Map<string, number>()
    for (const record of map.records)
      result.set(record.stationCode, (result.get(record.stationCode) ?? 0) + 1)
    return result
  }, [map.records])
  const sorted = useMemo(
    () =>
      [...map.records].sort(
        (a, b) =>
          b.date.localeCompare(a.date) ||
          b.createdAt.localeCompare(a.createdAt) ||
          b.id.localeCompare(a.id)
      ),
    [map.records]
  )
  const mapSelect = (
    <label className="local-map-select">
      <span className="local-sr">현재 맵</span>
      <select
        aria-label="현재 맵"
        value={map.id}
        onChange={(event) => {
          // 고른 값은 지금 바로 읽어 둔다. 저장은 비동기라 콜백이 도는 시점에는 React가 제어 컴포넌트를
          // 현재 맵 값으로 되돌려 놓아, event.target.value를 그때 읽으면 원래 맵이 다시 저장된다.
          const id = event.target.value
          void perform(() =>
            mutate((state) => {
              // 다른 탭이 방금 지운 맵을 고를 수 있다. 없는 맵을 선택으로 남기면 currentMap()이 계속 실패해
              // 다시 열어도 앱을 쓸 수 없으므로, 최신 상태에 있는 맵일 때만 바꾼다. 저장 뒤 알림으로 선택 상자도 최신 맵 목록이 된다.
              if (state.maps.some((item) => item.id === id)) state.selectedMapId = id
            }).then(() => {})
          )
        }}
      >
        {state.maps.map((item) => (
          <option key={item.id} value={item.id}>
            {item.title}
            {item.share ? ' · 공유' : ''}
          </option>
        ))}
      </select>
    </label>
  )
  const messages = error && (
    <p role="alert" className="local-error">
      {error}
      <button type="button" aria-label="알림 닫기" onClick={() => setError('')}>
        ×
      </button>
    </p>
  )
  const banner = map.share ? (
    <div className="local-share-banner">
      <p>
        {readonly
          ? '공유받은 기록은 읽기 전용이에요. 연결을 끊으면 이 기기의 개인 맵이 돼요.'
          : '이 맵의 기록과 사진을 연결된 상대 기기에 공유해요.'}
        <small>
          {status?.message ?? '공유 연결을 준비하고 있어요.'} · 마지막 동기화{' '}
          {localTime(map.share.lastSync)}
        </small>
      </p>
      <button type="button" onClick={() => navigate('settings')}>
        연결 관리 ↗
      </button>
    </div>
  ) : (
    map.source && (
      <p className="local-notice">
        {map.source.kind === 'backup'
          ? '백업에서 복원한 개인 맵이에요.'
          : '독립된 개인 맵이에요. 이 맵의 변경은 이전 상대에게 전달되지 않아요.'}
      </p>
    )
  )
  const openRecord = (id: string) => pushLayer({ kind: 'detail', id })
  const create = (station: string) => pushLayer({ kind: 'editor', record: null, station })
  return (
    <AppShell tab={tab} onNavigate={navigate}>
      {tab === 'map' ? (
        <MapScreen
          key={map.id}
          readonly={readonly}
          records={sorted}
          counts={counts}
          banner={banner}
          messages={messages}
          // 맵이 하나뿐이면 고를 것이 없으니 지도 위를 비워 둔다. 전환은 다른 탭에서도 할 수 있다.
          mapSelect={state.maps.length > 1 && mapSelect}
          focus={mapFocus}
          onFocusHandled={clearFocus}
          onOpenRecord={openRecord}
          onCreate={create}
        />
      ) : (
        <div className="local-page">
          <header className="local-page-head">
            <div>
              <span className="local-eyebrow">
                {map.title} · {map.share ? (readonly ? '받은 공유 맵' : '공유 중인 맵') : '개인 맵'}
              </span>
              <h1>{pageTitles[tab]}</h1>
            </div>
            {mapSelect}
          </header>
          {messages}
          {banner}
          {tab === 'timeline' && (
            <BackupReminder
              state={state}
              onBackup={() => {
                navigate('settings')
                setBackupRequest((value) => value + 1)
              }}
            />
          )}
          {tab === 'timeline' ? (
            <RecordsScreen
              key={map.id}
              readonly={readonly}
              records={sorted}
              memoriesHiddenOn={state.revisit.memoriesHiddenOn}
              memoriesClosedOn={memoriesClosedOn}
              onCloseMemories={closeMemories}
              onOpenRecord={openRecord}
              onCreate={() => create('')}
            />
          ) : (
            <Settings
              state={state}
              map={map}
              status={status}
              connection={connections.current.get(map.id)}
              busy={busy}
              error={error}
              perform={perform}
              backupRequest={backupRequest}
            />
          )}
        </div>
      )}
      {layers.map((layer, index) => {
        if (layer.kind === 'editor')
          return (
            <RecordEditor
              key={index}
              map={map}
              record={layer.record}
              station={layer.station}
              leaveRequest={index === layers.length - 1 ? leaveRequest : 0}
              onDirtyChange={markDirty}
              onClose={closeTop}
              onDelete={removeRecord}
              onSaved={(id, celebration) => {
                // 스펙 18 R-16·R-20: 저장 트랜잭션 안에서 정한 축하 문구가 있으면 같은 토스트의 문구만 바꾼다.
                notify(celebration ?? '저장했어요')
                // 상세에서 수정했다면 그 상세로 돌아가고, 새 기록이면 편집 층을 상세로 바꾼다.
                if (layers[index - 1]?.kind === 'detail') closeTop()
                else {
                  const next: Layer[] = [...layersRef.current.slice(0, -1), { kind: 'detail', id }]
                  layersRef.current = next
                  setLayers(next)
                }
              }}
            />
          )
        const record = map.records.find((item) => item.id === layer.id)
        // 다른 기기·탭에서 지워진 기록이면 층은 남기되 그리지 않는다. 뒤로가기는 그대로 동작한다.
        return (
          record && (
            <RecordDetail
              key={index}
              record={record}
              readonly={readonly}
              onEdit={() =>
                pushLayer({ kind: 'editor', record, station: record.stationCode })
              }
              onDelete={removeRecord}
              onShowOnMap={(code) =>
                closeAll(() => {
                  setMapFocus(code)
                  navigate('map')
                })
              }
              onClose={closeTop}
            />
          )
        )
      })}
      {/* 층(Radix 대화상자)이 열려 있으면 그 바깥은 aria-hidden이 되어 앱 안의 알림을
          스크린 리더가 듣지 못한다. 그래서 body에 따로 붙이고, 알림마다 새로 붙여
          이미 열린 층이 가린 뒤에 생긴 노드가 되게 한다. */}
      {notice &&
        createPortal(
          <p key={notice.id} role="status" className="local-toast">
            {notice.text}
          </p>,
          document.body
        )}
      {/* 같은 이유로, 상세·수정 층 위에서 난 오류(삭제 실패 등)는 본문 알림이 층에 가려 보이지 않는다. */}
      {error &&
        layers.length > 0 &&
        createPortal(
          <p role="alert" className="local-toast local-toast-error">
            {error}
            <button type="button" aria-label="알림 닫기" onClick={() => setError('')}>
              ×
            </button>
          </p>,
          document.body
        )}
    </AppShell>
  )
}
class LocalErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <div className="local-loading">
        <h1>화면을 다시 열어주세요</h1>
        <p>기기 기록을 삭제하지 말고 앱을 새로고침해주세요.</p>
        <Button onClick={() => location.reload()}>다시 열기</Button>
      </div>
    ) : (
      this.props.children
    )
  }
}
export default function LocalApp() {
  const [state, setState] = useState<LocalState | null>(null),
    [error, setError] = useState('')
  useEffect(() => {
    let alive = true
    const update = () => {
      if (!alive) return
      setState(getState())
    }
    const unsubscribe = subscribe(update)
    void loadState()
      .then(update)
      .catch((error) => {
        if (alive) setError(errorMessage(error))
      })
    return () => {
      alive = false
      unsubscribe()
    }
  }, [])
  if (error)
    return (
      <div className="local-loading">
        <h1>기기 저장소를 준비하지 못했어요</h1>
        <p role="alert">{error}</p>
        <Button onClick={() => location.reload()}>다시 시도</Button>
      </div>
    )
  if (!state)
    return (
      <div className="local-loading" role="status">
        나의 발자취를 불러오고 있어요…
      </div>
    )
  return (
    <LocalErrorBoundary>
      <DeviceApp state={state} />
    </LocalErrorBoundary>
  )
}
