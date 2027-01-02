import { useEffect, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Button } from '../components/ui/button'
import { todayKst } from '../lib/format-date'
import { newMap, type LocalMap, type LocalState } from './model'
import { getState, mutate, requestPersistence } from './storage'
import { BACKUP_LIMIT_BYTES, createBackup, restoreBackup } from './backup'
import { createShare, DeviceShare, disconnectShare, joinShare, type ShareStatus } from './sharing'
import { ConfirmDialog, Layer, Modal } from './components'
import { catalog, lineGroups } from './catalog'
import { progressOf } from './revisit'
import { localTime } from './ui-utils'
import { exportBackup, isNativeDevice, sharingEnabled } from './platform'
import { readTheme, saveTheme, type ThemeMode } from '../lib/theme'

const themeLabels: Record<ThemeMode, string> = { system: '시스템', light: '라이트', dark: '다크' }

type Props = {
  state: LocalState
  map: LocalMap
  status?: ShareStatus
  connection?: DeviceShare
  busy: boolean
  error: string
  perform: (action: () => Promise<void | string>, success?: string) => Promise<void>
  /** 기록 탭의 백업 알림에서 '지금 백업'을 누를 때마다 1씩 오른다. 오르면 백업 창을 연다. */
  backupRequest: number
}
export function Settings({ state, map, status, connection, busy, error, perform, backupRequest }: Props) {
  const [theme, setTheme] = useState<ThemeMode>(readTheme)
  const [server, setServer] = useState(import.meta.env.VITE_SHARE_SERVER ?? ''),
    [code, setCode] = useState(''),
    [title, setTitle] = useState(''),
    [name, setName] = useState(state.name)
  const [password, setPassword] = useState(''),
    [restoreFile, setRestoreFile] = useState<File | null>(null),
    [persisted, setPersisted] = useState<boolean | null>(null),
    [backupDialog, setBackupDialog] = useState(false),
    [policy, setPolicy] = useState(false)
  const [rename, setRename] = useState(map.title),
    [backupScope, setBackupScope] = useState('all'),
    [backupStart, setBackupStart] = useState(''),
    [backupEnd, setBackupEnd] = useState('')
  const [ask, setAsk] = useState<'delete-map' | 'disconnect' | null>(null)
  useEffect(() => setRename(map.title), [map.id, map.title])
  useEffect(() => {
    if (!backupRequest) return
    setPassword('')
    setRestoreFile(null)
    setBackupDialog(true)
  }, [backupRequest])
  useEffect(() => {
    if (isNativeDevice) setPersisted(true)
    else
      void navigator.storage
        ?.persisted?.()
        .then(setPersisted)
        .catch(() => {})
  }, [])
  const storageBytes = map.records.reduce(
    (total, record) => total + record.photos.reduce((sum, photo) => sum + photo.bytes, 0),
    0
  )
  const stations = new Set(map.records.map((record) => record.stationCode)).size
  const guest = map.share?.role === 'guest'
  return (
    <div className="local-me">
      <dl className="local-me-stats">
        <div>
          <dt>기록</dt>
          <dd>{map.records.length}</dd>
        </div>
        <div>
          <dt>다녀온 역</dt>
          <dd>{stations}</dd>
        </div>
        <div>
          <dt>노선도</dt>
          <dd>
            {((stations / catalog.length) * 100).toFixed(1)}
            <small>%</small>
          </dd>
        </div>
      </dl>

      <LineProgressSection records={map.records} />

      <section className="local-me-section" aria-labelledby="me-theme">
        <h2 id="me-theme">화면 모드</h2>
        <div className="local-me-card">
          <div className="local-segment local-theme" role="group" aria-label="화면 모드">
            {(Object.keys(themeLabels) as ThemeMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={theme === mode}
                onClick={() => {
                  saveTheme(mode)
                  setTheme(mode)
                }}
              >
                {themeLabels[mode]}
              </button>
            ))}
          </div>
          <p className="local-muted">기본은 기기 설정을 따라가요.</p>
        </div>
      </section>

      {/* 이미 공유 중인 맵은 끊을 수 있어야 하므로 공유 기능이 꺼진 빌드에서도 보여 준다. */}
      {(sharingEnabled || map.share) && (
        <section className="local-me-section" aria-labelledby="me-share">
          <h2 id="me-share">맵 공유</h2>
          <div className="local-me-card">
            <p className="local-muted">
              이 맵의 기록과 사진을 승인한 상대 기기에 복사해요. 두 앱을 열어두면 변경을 동기화해요.
            </p>
            {!map.share ? (
              <>
                <Button
                  type="button"
                  variant="default"
                  disabled={busy}
                  onClick={() => void perform(() => createShare(map.id, server))}
                >
                  이 맵의 공유 코드 만들기
                </Button>
                <form
                  className="local-inline-form"
                  onSubmit={(event) => {
                    event.preventDefault()
                    void perform(() => joinShare(code, server))
                  }}
                >
                  <label>
                    <span>초대받은 공유 코드</span>
                    <input
                      value={code}
                      autoCapitalize="characters"
                      maxLength={16}
                      placeholder="AAAA-BBBB-CCCC"
                      onChange={(event) => setCode(event.target.value)}
                    />
                  </label>
                  <Button type="submit" disabled={busy || !code.trim()}>
                    코드로 연결 요청
                  </Button>
                </form>
              </>
            ) : (
              <>
                {map.share.role === 'host' && (
                  <div className="local-me-code">
                    <span className="local-muted">연결 코드</span>
                    <output aria-label="공유 코드" className="local-code">
                      {map.share.code.match(/.{1,4}/g)?.join('-')}
                    </output>
                  </div>
                )}
                <p role="status">{status?.message ?? '연결 준비 중…'}</p>
                {status?.phrase && (
                  <p>
                    두 화면의 확인 문자 <strong data-testid="pair-phrase">{status.phrase}</strong>
                  </p>
                )}
                {status?.stage === 'approval' && (
                  <Button
                    type="button"
                    variant="default"
                    disabled={busy}
                    onClick={() =>
                      void perform(async () => {
                        await connection?.approve()
                      })
                    }
                  >
                    이 기기 연결 허용
                  </Button>
                )}
                <p className="local-muted">마지막 동기화: {localTime(map.share.lastSync)}</p>
                <div className="local-me-actions">
                  <Button type="button" disabled={busy} onClick={() => connection?.retry()}>
                    연결 다시 시도
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={busy}
                    onClick={() => setAsk('disconnect')}
                  >
                    연결 끊고 개인 맵으로
                  </Button>
                </div>
              </>
            )}
            {state.revocations.length > 0 && (
              <p className="local-muted">
                이 기기에서는 연결이 해제됐어요. 상대에게 해제 사실을 전달하려면 연결 서버에 다시
                접속해야 해요.
              </p>
            )}
            <label className="local-me-field">
              <span>
                연결 서버 <small className="local-muted">현재 서버를 쓰면 비워두세요</small>
              </span>
              <input
                aria-label="공유 연결 서버"
                placeholder="https://share.example.com"
                value={server}
                onChange={(event) => setServer(event.target.value)}
                disabled={Boolean(map.share)}
              />
            </label>
          </div>
        </section>
      )}

      <section className="local-me-section" aria-labelledby="me-backup">
        <h2 id="me-backup">백업·복원</h2>
        <div className="local-me-card">
          <p className="local-muted">
            기기를 잃거나 {isNativeDevice ? '앱을 지우기' : '브라우저 데이터를 지우기'} 전에 사진까지
            포함한 백업을 기기 밖에 보관해주세요.
          </p>
          <p className="local-muted">
            이 맵 사진 약 {(storageBytes / 1024 / 1024).toFixed(1)}MB · 마지막 파일 생성{' '}
            {localTime(state.lastBackup)}
          </p>
          <Button
            type="button"
            onClick={() => {
              setPassword('')
              setRestoreFile(null)
              setBackupDialog(true)
            }}
          >
            암호화 백업·복원 열기
          </Button>
        </div>
      </section>

      <section className="local-me-section" aria-labelledby="me-maps">
        <h2 id="me-maps">맵 관리</h2>
        <div className="local-me-card">
          <form
            className="local-inline-form"
            onSubmit={(event) => {
              event.preventDefault()
              void perform(() =>
                mutate((state) => {
                  const target = state.maps.find((item) => item.id === map.id)
                  if (!target || target.share?.role === 'guest')
                    throw new Error('받은 공유 맵은 연결을 끊은 뒤 수정할 수 있어요.')
                  target.title = rename.trim() || '내 발자취'
                  target.revision++
                }).then(() => {})
              )
            }}
          >
            <label>
              <span>현재 맵 이름</span>
              <input
                maxLength={60}
                value={rename}
                onChange={(event) => setRename(event.target.value)}
                disabled={guest}
              />
            </label>
            <Button type="submit" disabled={busy || guest}>
              맵 이름 변경
            </Button>
          </form>
          <form
            className="local-inline-form"
            onSubmit={(event) => {
              event.preventDefault()
              void perform(() =>
                mutate((state) => {
                  if (state.maps.length >= 30) throw new Error('맵은 최대 30개까지 만들 수 있어요.')
                  const map = newMap(title.trim() || '새 발자취')
                  state.maps.push(map)
                  state.selectedMapId = map.id
                }).then(() => setTitle(''))
              )
            }}
          >
            <label>
              <span>새 맵 이름</span>
              <input
                maxLength={60}
                value={title}
                placeholder="예: 여행 기록"
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            <Button type="submit" disabled={busy}>
              개인 맵 만들기
            </Button>
          </form>
          <form
            className="local-inline-form"
            onSubmit={(event) => {
              event.preventDefault()
              void perform(
                () =>
                  mutate((state) => {
                    state.name = name.trim() || '나'
                  }).then(() => {}),
                '앞으로 남기는 기록의 작성자 이름에 반영해요.'
              )
            }}
          >
            <label>
              <span>내 이름</span>
              <input maxLength={40} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <Button type="submit" disabled={busy}>
              이름 저장
            </Button>
          </form>
          {!map.share && (
            <Button
              type="button"
              variant="destructive"
              disabled={busy}
              onClick={() => setAsk('delete-map')}
            >
              현재 개인 맵 삭제
            </Button>
          )}
        </div>
      </section>

      <section className="local-me-section" aria-labelledby="me-device">
        <h2 id="me-device">기기 저장</h2>
        <div className="local-me-card">
          <p className="local-muted">
            {isNativeDevice
              ? '기록은 앱 내부 SQLite에, 사진은 앱 전용 파일에 보관해요. 앱 삭제·기기 분실 시 없어질 수 있어요.'
              : '기록과 사진은 이 브라우저의 저장소에 보관해요. 브라우저 데이터 삭제·앱 삭제·기기 분실 시 없어질 수 있어요.'}{' '}
            백업 파일로 다른 기기에 복원할 수 있어요.
          </p>
          {/* 앱은 SQLite·앱 전용 파일에 저장해 브라우저 저장소 정리 대상이 아니므로 보호 요청은 웹에서만 의미가 있다. */}
          {!isNativeDevice && (
            <div className="local-me-row">
              <span>
                영구 저장 허용{' '}
                <strong>
                  {persisted === null ? '확인 중' : persisted ? '허용됨' : '아직 허용되지 않음'}
                </strong>
              </span>
              <Button
                type="button"
                disabled={busy || persisted === true}
                onClick={() =>
                  void perform(async () => {
                    setPersisted(await requestPersistence())
                  })
                }
              >
                기기 저장 보호 요청
              </Button>
            </div>
          )}
          <p className="local-muted">
            {isNativeDevice ? '' : '허용되어도 '}앱을 지우거나 저장 데이터를 지우면 기록이 삭제돼요. 휴대폰을 바꿀 때는
            암호화 백업 파일로 옮겨 주세요.{sharingEnabled && ' 공유는 승인한 맵만 전송해요.'}
          </p>
        </div>
      </section>
      <section className="local-me-section" aria-labelledby="me-about">
        <h2 id="me-about">앱 정보</h2>
        <div className="local-me-card">
          {/* 빌드에 함께 들어가는 페이지라 Android에서도 오프라인으로 열린다(스토어 심사의 앱 내 진입점 요건).
              페이지를 이동하지 않고 앱 위 층에서 연다: Android에서 앱 페이지를 떠났다 돌아오면 이전 페이지가 연
              SQLite 연결이 남아 앱이 '불러오고 있어요'에서 멈춘다. */}
          <a
            className="local-me-link"
            href="/privacy.html"
            onClick={(event) => {
              event.preventDefault()
              setPolicy(true)
            }}
          >
            개인정보 처리방침
          </a>
        </div>
      </section>
      {ask === 'disconnect' && (
        <ConfirmDialog
          title="연결을 끊을까요?"
          body="이 기기에 받은 기록과 사진은 개인 맵으로 남아요. 아직 받지 못한 기록과 사진은 포함되지 않아요."
          confirmLabel="연결 끊기"
          danger
          onCancel={() => setAsk(null)}
          onConfirm={() => {
            setAsk(null)
            void perform(
              () => disconnectShare(map.id),
              '연결을 끊었어요. 이제 이 맵을 개인 맵으로 수정할 수 있어요.'
            )
          }}
        />
      )}
      {ask === 'delete-map' && (
        <ConfirmDialog
          title="이 맵을 삭제할까요?"
          body="이 맵의 기록과 사진이 모두 삭제돼요. 백업하지 않은 기록은 복구할 수 없어요."
          confirmLabel="맵 삭제"
          danger
          onCancel={() => setAsk(null)}
          onConfirm={() => {
            setAsk(null)
            void perform(
              () =>
                mutate((state) => {
                  const target = state.maps.find((item) => item.id === map.id)
                  if (target?.share) throw new Error('공유 연결을 먼저 끊어주세요.')
                  state.maps = state.maps.filter((item) => item.id !== map.id)
                  if (!state.maps.length) state.maps.push(newMap())
                  state.selectedMapId = state.maps[0]!.id
                }).then(() => {}),
              '맵을 삭제했어요.'
            )
          }}
        />
      )}
      {policy && (
        <Layer onClose={() => setPolicy(false)}>
          <div className="local-layer-bar">
            <button
              type="button"
              className="local-icon-button"
              aria-label="닫기"
              onClick={() => setPolicy(false)}
            >
              ←
            </button>
            <Dialog.Title className="local-layer-name">개인정보 처리방침</Dialog.Title>
          </div>
          <iframe className="local-policy-frame" src="/privacy.html" title="개인정보 처리방침 본문" />
        </Layer>
      )}
      {backupDialog && (
        <Modal
          title="암호화 백업·복원"
          onClose={() => {
            if (!busy) {
              setBackupDialog(false)
              setPassword('')
            }
          }}
        >
          <div className="local-form">
            <p>
              암호는 파일을 복원할 때 필요해요. 암호를 잊으면 복원할 수 없으니 안전하게
              보관해주세요. 연결 권한은 백업에 포함되지 않으며 복원한 맵은 독립 개인 맵이 돼요.
            </p>
            <label>
              백업 암호
              <input
                type="password"
                autoComplete="new-password"
                minLength={8}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <label>
              백업 범위
              <select value={backupScope} onChange={(event) => setBackupScope(event.target.value)}>
                <option value="all">전체 맵</option>
                <option value="current">현재 맵</option>
              </select>
            </label>
            <div className="local-filters">
              <label>
                백업 시작일
                <input
                  type="date"
                  value={backupStart}
                  onChange={(event) => setBackupStart(event.target.value)}
                />
              </label>
              <label>
                백업 종료일
                <input
                  type="date"
                  value={backupEnd}
                  onChange={(event) => setBackupEnd(event.target.value)}
                />
              </label>
            </div>
            <p className="local-muted">
              파일 하나에 사진 합계 {BACKUP_LIMIT_BYTES / 1024 / 1024}MB까지 담을 수 있어요. 기록이
              많으면 기간을 나눠 백업해주세요. 나눈 파일은 복원할 때 한 맵으로 합쳐져요. 날짜를 비워두면 전체
              기간을 담아요.
            </p>
            <Button
              type="button"
              variant="default"
              disabled={busy || password.length < 8}
              onClick={() =>
                void perform(async () => {
                  if (backupStart && backupEnd && backupStart > backupEnd)
                    throw new Error('백업 시작일이 종료일보다 늦어요.')
                  const snapshot = structuredClone(getState())
                  snapshot.maps = snapshot.maps
                    .filter((item) => backupScope === 'all' || item.id === map.id)
                    .map((item) => ({
                      ...item,
                      records: item.records.filter(
                        (record) =>
                          (!backupStart || record.date >= backupStart) &&
                          (!backupEnd || record.date <= backupEnd)
                      )
                    }))
                  const blob = await createBackup(snapshot, password)
                  await exportBackup(blob, `동네발자취-${todayKst()}.baljachwi`)
                  await mutate((state) => {
                    state.lastBackup = new Date().toISOString()
                    // 이 저장 자체가 version을 하나 올리므로 그 값을 기준으로 둔다. 백업을 만드는 사이
                    // 다른 변경이 끼었으면 그 변경은 백업에 없으니 기준을 비운다(백업 알림 조건).
                    state.backupVersion =
                      backupScope === 'all' &&
                      !backupStart &&
                      !backupEnd &&
                      state.version === snapshot.version
                        ? state.version + 1
                        : null
                  })
                  setBackupDialog(false)
                  setPassword('')
                }, isNativeDevice
                  ? '암호화 백업 파일을 만들었어요. 고른 곳(드라이브·메일 등)에 잘 저장됐는지 확인해 주세요.'
                  : '암호화 백업 파일을 만들었어요. 다운로드된 파일을 기기 밖의 안전한 곳에 보관해주세요.')
              }
            >
              {backupScope === 'all' ? '전체 맵' : '현재 맵'}
              {backupStart || backupEnd ? ' 기간' : ''}·사진 백업 파일 만들기
            </Button>
            <hr />
            {/* 기본 파일 칸은 WebView 언어와 상관없이 "Choose File"로 나와서, 입력은 숨기고 우리 말 버튼으로 연다. */}
            <label>
              복원할 백업 파일
              <span className="local-file-pick">
                <span className="local-file-pick-button" aria-hidden="true">
                  파일 고르기
                </span>
                <span className="local-file-pick-name" aria-hidden="true">
                  {restoreFile?.name ?? '고른 파일 없음'}
                </span>
                {/* accept로 확장자를 걸지 않는다. Capacitor 파일 선택기는 MIME이 없는 ".baljachwi"를 받으면 빈 형식
                    목록을 쓰다 앱이 꺼질 수 있다(일부 WebView). 파일 형식은 복원 때 표지·암호로 검증한다. */}
                <input
                  aria-label="복원할 백업 파일"
                  className="local-sr"
                  type="file"
                  onChange={(event) => setRestoreFile(event.target.files?.[0] ?? null)}
                />
              </span>
            </label>
            <p className="local-muted">
              같은 맵의 백업은 그 맵에 합치고, 이미 있는 기록은 덮어쓰지 않아요. 나눠 만든 백업도 차례로
              복원하면 한 맵으로 모여요.
            </p>
            <Button
              type="button"
              disabled={busy || password.length < 8 || !restoreFile}
              onClick={() =>
                void perform(async () => {
                  const { added, skipped } = await restoreBackup(restoreFile!, password)
                  setBackupDialog(false)
                  setPassword('')
                  setRestoreFile(null)
                  return (
                    `기록 ${added}개를 복원했어요.` +
                    (skipped ? ` 이미 있는 기록 ${skipped}개는 그대로 두었어요.` : '')
                  )
                })
              }
            >
              백업에서 복원
            </Button>
            {busy && <p role="status">사진과 백업을 처리하고 있어요. 잠시만 기다려주세요.</p>}
            {error && (
              <p role="alert" className="local-error">
                {error}
              </p>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}

/**
 * 스펙 18 R-07: 다녀온 역이 있는 노선만 칩 순서로 한 줄씩, 나머지는 개수만. 진행 막대는 같은 정보를
 * 두 번 읽지 않도록 숨기고 줄 전체를 한 문장으로 읽게 한다.
 */
function LineProgressSection({ records }: { records: LocalMap['records'] }) {
  const progress = progressOf(records),
    started = progress.filter((item) => item.visited > 0)
  const colorOf = (id: string) => lineGroups.find((group) => group.id === id)?.color
  return (
    <section className="local-me-section" aria-labelledby="me-progress">
      <h2 id="me-progress">노선별 진척</h2>
      <div className="local-me-card">
        {started.length ? (
          <>
            <ul className="local-progress">
              {started.map((item) => (
                <li
                  key={item.id}
                  aria-label={`${item.name}, ${item.total}역 중 ${item.visited}역${item.complete ? ', 완주' : ''}`}
                >
                  <i style={{ background: colorOf(item.id) }} aria-hidden="true" />
                  <span aria-hidden="true">{item.name}</span>
                  <span className="local-progress-bar" aria-hidden="true">
                    <span style={{ width: `${(item.visited / item.total) * 100}%` }} />
                  </span>
                  <span className="local-progress-count" aria-hidden="true">
                    {item.visited} / {item.total}
                    {item.complete && <b> 완주</b>}
                  </span>
                </li>
              ))}
            </ul>
            {started.length < progress.length && (
              <p className="local-muted">아직 안 가 본 노선 {progress.length - started.length}개</p>
            )}
          </>
        ) : (
          <p className="local-muted">역을 기록하면 노선별로 얼마나 채웠는지 보여요.</p>
        )}
      </div>
    </section>
  )
}
