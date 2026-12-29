import {
  CapacitorSQLite,
  SQLiteConnection,
  type SQLiteDBConnection
} from '@capacitor-community/sqlite'
import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { initialState, photoIds, safeId, upgradeState, type LocalState, type StoredPhoto } from './model'

const sqlite = new SQLiteConnection(CapacitorSQLite)
let connection: Promise<SQLiteDBConnection> | null = null
let pending: Promise<unknown> = Promise.resolve()

/*
 * WebView가 페이지를 다시 불러온 직후 첫 네이티브 호출의 응답이 가끔 사라진다(에뮬레이터에서 4회 중 1회
 * 재현). 그러면 "불러오고 있어요"에서 영원히 멈추므로, 이 호출만 시간 제한을 두고 다시 묻는다.
 * 플러그인은 살아 있어 두 번째 호출은 바로 응답한다.
 */
async function checkConsistency() {
  for (let attempt = 1; ; attempt++) {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), 3000)
    })
    const result = await Promise.race([sqlite.checkConnectionsConsistency(), timeout])
    clearTimeout(timer)
    if (result) return result
    if (attempt === 3) throw new Error('기기 저장소가 응답하지 않아요. 앱을 완전히 닫았다가 다시 열어 주세요.')
  }
}

async function database(): Promise<SQLiteDBConnection> {
  connection ??= (async () => {
    const consistent = await checkConsistency()
    const existing = await sqlite.isConnection('baljachwi_device', false)
    const db =
      consistent.result && existing.result
        ? await sqlite.retrieveConnection('baljachwi_device', false)
        : await sqlite.createConnection('baljachwi_device', false, 'no-encryption', 1, false)
    await db.open()
    // Android SQL 파서는 한 줄의 여러 DDL을 모두 실행하지 않으므로 테이블별로 확정한다.
    for (const statement of [
      'CREATE TABLE IF NOT EXISTS device_state (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL);',
      'CREATE TABLE IF NOT EXISTS device_photos (id TEXT PRIMARY KEY, path TEXT NOT NULL, thumbnail TEXT);'
    ]) await db.execute(statement, false)
    const columns = await db.query('PRAGMA table_info(device_photos);')
    if (!columns.values?.some((column: { name: string }) => column.name === 'thumbnail'))
      await db.execute('ALTER TABLE device_photos ADD COLUMN thumbnail TEXT;', false)
    await sweepOrphans(db)
    return db
  })().catch((error) => {
    connection = null
    throw error
  })
  return connection
}
function serial<T>(action: () => Promise<T>): Promise<T> {
  const result = pending.then(action, action)
  pending = result.catch(() => {})
  return result
}
async function read(db: SQLiteDBConnection): Promise<LocalState> {
  const rows = await db.query('SELECT value FROM device_state WHERE id=1;')
  const row = rows.values?.[0] as { value: string } | undefined
  if (!row) {
    const state = initialState()
    await db.run('INSERT INTO device_state(id,value) VALUES(1,?);', [JSON.stringify(state)])
    return state
  }
  const state = JSON.parse(row.value) as LocalState
  if (state.schema !== 1 || !Array.isArray(state.maps) || !state.maps.length)
    throw new Error('기기 DB의 버전을 확인해주세요. 기존 데이터를 삭제하지 마세요.')
  return state
}
export function nativeReadState(): Promise<LocalState> {
  return serial(async () => {
    const db = await database(),
      state = await read(db)
    // 스펙 18 §4.2: 맞춘 형식(이전 설정 값 옮기기 포함)은 첫 로드에서 버전을 올리지 않고 저장한다. 실패하면
    // 맞춘 상태로 앱을 열고, 다음 쓰기(nativeMutate)가 최신 상태를 다시 읽어 맞춘다.
    if (upgradeState(state))
      await db.run('UPDATE device_state SET value=? WHERE id=1;', [JSON.stringify(state)]).catch(() => undefined)
    return state
  })
}
async function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve((reader.result as string).split(',')[1]!)
    reader.onerror = () => reject(new Error('사진 파일을 준비하지 못했어요.'))
    reader.readAsDataURL(blob)
  })
}
async function remove(path: string): Promise<void> {
  if (/^photos\/[a-f0-9-]{36}\.jpg$/.test(path))
    await Filesystem.deleteFile({ directory: Directory.Library, path }).catch(() => {})
}
/*
 * 저장 도중 앱이 꺼지면 DB에 확정되지 않은 사진 파일이나, 확정 뒤 지우지 못한 옛 파일이 남는다(QA #12).
 * 연결을 여는 동안에는 어떤 저장도 파일을 쓰기 전이므로(모두 이 연결을 기다림), 이때 DB가 가리키지 않는
 * 파일만 지워도 쓰는 중인 파일을 건드릴 일이 없다. 실패해도 앱 사용에는 지장이 없어 조용히 넘긴다.
 */
async function sweepOrphans(db: SQLiteDBConnection) {
  try {
    const rows = await db.query('SELECT path,thumbnail FROM device_photos;'),
      used = new Set<string>()
    for (const row of (rows.values ?? []) as { path: string; thumbnail: string | null }[]) {
      used.add(row.path)
      if (row.thumbnail) used.add(row.thumbnail)
    }
    const listing = await Filesystem.readdir({ directory: Directory.Library, path: 'photos' })
    for (const file of listing.files) {
      const path = 'photos/' + file.name
      if (!used.has(path)) await remove(path)
    }
  } catch {
    // 사진 폴더가 아직 없거나 목록을 못 읽으면 다음 실행 때 다시 정리한다.
  }
}
/** 사진을 새 경로에 먼저 쓴 뒤 DB 참조를 확정한다. 롤백하면 새 파일만 정리한다. */
export function nativeMutate(
  change: (state: LocalState) => void,
  photos: StoredPhoto[],
  keepVersion: boolean
): Promise<LocalState> {
  return serial(async () => {
    const db = await database(),
      state = await read(db),
      oldIds = photoIds(state)
    change(state)
    if (!keepVersion) state.version++
    const keep = photoIds(state),
      created: { id: string; path: string; thumbnail: string | null }[] = [],
      garbage: string[] = []
    let transaction = false
    try {
      for (const photo of photos)
        if (keep.has(photo.id)) {
          safeId(photo.id)
          const path = 'photos/' + crypto.randomUUID() + '.jpg'
          await Filesystem.writeFile({
            directory: Directory.Library,
            path,
            data: await base64(photo.blob),
            recursive: true
          })
          const saved = { id: photo.id, path, thumbnail: null as string | null }
          created.push(saved)
          if (photo.thumbnail) {
            saved.thumbnail = 'photos/' + crypto.randomUUID() + '.jpg'
            await Filesystem.writeFile({
              directory: Directory.Library,
              path: saved.thumbnail,
              data: await base64(photo.thumbnail),
              recursive: true
            })
          }
        }
      await db.beginTransaction()
      transaction = true
      for (const photo of created) {
        const existing = await db.query('SELECT path,thumbnail FROM device_photos WHERE id=?;', [
          photo.id
        ])
        const row = existing.values?.[0] as { path: string; thumbnail: string | null } | undefined
        if (row) {
          garbage.push(row.path)
          if (row.thumbnail) garbage.push(row.thumbnail)
        }
        await db.run(
          'INSERT OR REPLACE INTO device_photos(id,path,thumbnail) VALUES(?,?,?);',
          [photo.id, photo.path, photo.thumbnail],
          false
        )
      }
      for (const id of oldIds)
        if (!keep.has(id)) {
          const existing = await db.query('SELECT path,thumbnail FROM device_photos WHERE id=?;', [
            id
          ])
          const row = existing.values?.[0] as { path: string; thumbnail: string | null } | undefined
          if (row) {
            garbage.push(row.path)
            if (row.thumbnail) garbage.push(row.thumbnail)
          }
          await db.run('DELETE FROM device_photos WHERE id=?;', [id], false)
        }
      await db.run('UPDATE device_state SET value=? WHERE id=1;', [JSON.stringify(state)], false)
      await db.commitTransaction()
      transaction = false
    } catch (error) {
      if (transaction) await db.rollbackTransaction().catch(() => {})
      for (const item of created) {
        await remove(item.path)
        if (item.thumbnail) await remove(item.thumbnail)
      }
      throw error
    }
    for (const path of garbage) await remove(path)
    return state
  })
}
// 사진 폴더의 실제 file:// 위치는 실행 중 바뀌지 않으므로 한 번만 묻는다.
let photoBase: Promise<string> | null = null
async function photoUri(path: string): Promise<string> {
  photoBase ??= Filesystem.getUri({ directory: Directory.Library, path: 'photos' })
    .then((result) => result.uri.replace(/\/?$/, '/'))
    .catch((error) => {
      photoBase = null
      throw error
    })
  return (await photoBase) + path.slice('photos/'.length)
}
export async function nativeGetPhoto(id: string, thumbnail = false): Promise<Blob | null> {
  safeId(id)
  const db = await database(),
    rows = await db.query('SELECT path,thumbnail FROM device_photos WHERE id=?;', [id])
  const row = rows.values?.[0] as { path: string; thumbnail: string | null } | undefined
  const path = thumbnail ? (row?.thumbnail ?? row?.path) : row?.path
  if (!path || !/^photos\/[a-f0-9-]{36}\.jpg$/.test(path)) return null
  // readFile은 사진을 base64 문자열로 브리지에 실어 보내 느리고 메모리를 크게 쓴다(QA #4 실측: 백업 시간의
  // 절반). WebView 로컬 서버로 파일을 바로 받으면 바이트 그대로 Blob이 된다. 실패하면 예전 길로 읽는다.
  try {
    const response = await fetch(Capacitor.convertFileSrc(await photoUri(path)))
    if (response.ok) return new Blob([await response.blob()], { type: 'image/jpeg' })
  } catch {
    // 아래 readFile로 다시 시도한다.
  }
  try {
    const file = await Filesystem.readFile({ directory: Directory.Library, path })
    if (typeof file.data !== 'string') return file.data
    const value = atob(file.data),
      bytes = new Uint8Array(value.length)
    for (let i = 0; i < value.length; i++) bytes[i] = value.charCodeAt(i)
    return new Blob([bytes], { type: 'image/jpeg' })
  } catch {
    return null
  }
}
