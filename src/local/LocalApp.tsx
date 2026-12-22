import { Component, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { currentMap, isReadOnly, type LocalRecord, type LocalState } from './model'
import { getState, loadState, mutate, subscribe } from './storage'
import { Button } from '../components/ui/button'
import { RecordForm } from './components'
import { Settings } from './Settings'
import { errorMessage, localTime } from './ui-utils'
import { useSharing } from './use-sharing'
import { AppShell, type Tab } from './AppShell'
import { MapScreen } from './MapScreen'
import { RecordsScreen } from './RecordsScreen'
import { RecordDetail } from './RecordDetail'
import './local.css'

const tabFromHash = (): Tab =>
  location.hash === '#timeline' ? 'timeline' : location.hash === '#settings' ? 'settings' : 'map'
const pageTitles: Record<Exclude<Tab, 'map'>, string> = { timeline: '기록', settings: '내 정보' }

function DeviceApp({ state }: { state: LocalState }) {
  const map = currentMap(state),
    readonly = isReadOnly(map)
  const [tab, setTab] = useState<Tab>(tabFromHash)
  const [editor, setEditor] = useState<{ record: LocalRecord | null; station: string } | null>(
      null
    ),
    [detail, setDetail] = useState<string | null>(null)
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false)
  const { statuses, connections } = useSharing(state),
    status = statuses[map.id]
  const detailed = map.records.find((record) => record.id === detail)
  useEffect(() => {
    setDetail(null)
    setEditor(null)
  }, [map.id])
  useEffect(() => {
    const change = () => setTab(tabFromHash())
    addEventListener('hashchange', change)
    return () => removeEventListener('hashchange', change)
  }, [])
  async function perform(action: () => Promise<void>, success = '') {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
      if (success) setNotice(success)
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
        onChange={(event) =>
          void perform(() =>
            mutate((state) => {
              state.selectedMapId = event.target.value
            }).then(() => {})
          )
        }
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
  const messages = (
    <>
      {error && (
        <p role="alert" className="local-error">
          {error}
          <button type="button" aria-label="알림 닫기" onClick={() => setError('')}>
            ×
          </button>
        </p>
      )}
      {notice && (
        <p role="status" className="local-notice">
          {notice}
          <button type="button" aria-label="알림 닫기" onClick={() => setNotice('')}>
            ×
          </button>
        </p>
      )}
    </>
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
          onOpenRecord={setDetail}
          onCreate={(station) => setEditor({ record: null, station })}
        />
      ) : (
        <div className="local-page">
          <header className="local-page-head">
            <div>
              <span className="local-eyebrow">
                {map.share ? (readonly ? '받은 공유 맵' : '공유 중인 맵') : '개인 맵'}
              </span>
              <h1>{pageTitles[tab]}</h1>
            </div>
            {mapSelect}
          </header>
          {messages}
          {banner}
          {tab === 'timeline' ? (
            <RecordsScreen
              key={map.id}
              title={map.title}
              readonly={readonly}
              records={sorted}
              onOpenRecord={setDetail}
              onCreate={() => setEditor({ record: null, station: '' })}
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
            />
          )}
        </div>
      )}
      {editor && (
        <RecordForm
          key={editor.record?.id ?? 'new'}
          map={map}
          record={editor.record}
          station={editor.station}
          onClose={() => setEditor(null)}
          onSaved={(id) => {
            setEditor(null)
            setDetail(id)
            setNotice('기록과 사진을 기기에 저장했어요.')
          }}
        />
      )}
      {detailed && !editor && (
        <RecordDetail
          key={detailed.id}
          mapId={map.id}
          record={detailed}
          readonly={readonly}
          perform={perform}
          onEdit={() => setEditor({ record: detailed, station: detailed.stationCode })}
          onClose={() => setDetail(null)}
        />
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
      if (alive) setState(getState())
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
