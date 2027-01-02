import { initialState, photoIds, settleRevisitMarks, upgradeState, type LocalState, type StoredPhoto } from './model'
import { isNativeDevice } from './platform'

const DB_NAME = 'dongne-baljachwi-device-v1'
let database: Promise<IDBDatabase> | null = null
let cached: LocalState | null = null
const listeners = new Set<() => void>()
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(DB_NAME)

function open(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore('state')
      request.result.createObjectStore('photos', { keyPath: 'id' })
    }
    request.onerror = () => {
      database = null
      reject(new Error('기기 저장소를 열지 못했어요. 브라우저의 저장 공간 허용을 확인해주세요.'))
    }
    request.onblocked = () => reject(new Error('다른 탭을 닫고 다시 시도해주세요.'))
    request.onsuccess = () => {
      request.result.onversionchange = () => {
        request.result.close()
        database = null
      }
      resolve(request.result)
    }
  })
  return database
}
function notify(state: LocalState, broadcast: boolean): void {
  if (cached && state.version < cached.version) return
  cached = state
  for (const listener of listeners) listener()
  if (broadcast) channel?.postMessage(state.version)
}
channel?.addEventListener('message', () => {
  void loadState().catch(() => {
    /* 기존 화면 데이터를 보존한다. */
  })
})

export async function loadState(): Promise<LocalState> {
  if (isNativeDevice) {
    const state = await (await import('./native-storage')).nativeReadState()
    notify(state, false)
    return state
  }
  const db = await open()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('state', 'readwrite')
    const store = transaction.objectStore('state')
    const request = store.get('current')
    let state: LocalState,
      upgraded = false
    request.onsuccess = () => {
      state = request.result ?? initialState()
      upgraded = upgradeState(state)
      if (!request.result) store.put(state, 'current')
    }
    transaction.oncomplete = () => {
      notify(state, false)
      resolve(state)
      // 스펙 18 §4.2: 맞춘 형식은 따로 저장한다. 읽기와 한 트랜잭션에서 쓰면, 쓰기만 실패하는 기기(용량 초과)에서
      // 읽은 기록까지 못 열게 된다. 실패하면 다음 쓰기 트랜잭션이 최신 상태를 다시 읽어 맞춘다.
      if (upgraded) persistUpgrade(db)
    }
    transaction.onabort = () =>
      reject(new Error('저장소를 읽지 못했어요. 데이터를 삭제하지 말고 다시 시도해주세요.'))
  })
}
/*
 * 스펙 18 §4.2: 옮기기 쓰기가 실패해도(용량 초과) 그사이 읽힌 이전 표시는 열린 화면에 반영한다. DB 옮기기는 다음 쓰기
 * 트랜잭션이 다시 맞춘다. 그사이 사용자가 새로 닫은 날짜는 합칠 때 남은 값이 우선이라 지켜진다.
 */
function keepLegacyInMemory() {
  if (!cached?.revisit.legacyPending) return
  const next: LocalState = { ...cached, revisit: { ...cached.revisit } }
  if (upgradeState(next)) notify(next, false)
}
function persistUpgrade(db: IDBDatabase) {
  try {
    const transaction = db.transaction('state', 'readwrite')
    const store = transaction.objectStore('state')
    const request = store.get('current')
    let written: LocalState | null = null
    request.onsuccess = () => {
      // 그사이 다른 탭이 저장했을 수 있으므로 최신 값을 다시 맞춰, 바뀐 것이 있을 때만 쓴다. 버전은 그대로 둔다.
      const latest = request.result as LocalState | undefined
      try {
        if (latest && upgradeState(latest)) {
          store.put(latest, 'current')
          written = latest
        }
      } catch {
        /* 아래와 같은 이유로 무시한다. 이벤트 처리 안의 예외는 바깥 try로 잡히지 않는다. */
        keepLegacyInMemory()
      }
    }
    transaction.onabort = keepLegacyInMemory
    // 첫 읽기 때 못 옮긴 이전 표시(예: 오늘 닫은 카드)가 이 쓰기에서 합쳐졌을 수 있다. 확정된 값을 열린 화면에 전하고,
    // 이전 설정을 못 읽어 미뤄 둔 다른 탭도 다시 읽게 알린다. 그 탭은 이미 옮긴 상태를 읽으므로 다시 쓰지 않는다.
    transaction.oncomplete = () => {
      if (written) notify(written, true)
    }
  } catch {
    /* 표시 상태 형식 맞추기라, 못 써도 앱은 메모리에서 맞춘 상태로 계속한다. */
    keepLegacyInMemory()
  }
}
export function getState(): LocalState {
  if (!cached) throw new Error('저장소를 준비하고 있어요.')
  return cached
}
export function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 상태·사진은 한 IDB 트랜잭션으로 확정된다. 다른 탭도 읽은 버전이 아닌 최신 상태에 작업한다. */
/**
 * `keepVersion`: 기록·사진은 그대로이고 표시 상태만 바꾸는 쓰기(스펙 18 R-14 카드 닫기). 버전은 백업 알림·백업 완료
 * 판정의 기준이라, 이런 쓰기가 버전을 올리면 기록이 그대로인데 백업 알림이 다시 뜬다.
 */
export async function mutate(
  requested: (state: LocalState) => void,
  photos: StoredPhoto[] = [],
  { keepVersion = false }: { keepVersion?: boolean } = {}
): Promise<LocalState> {
  // 스펙 18 R-18: 기존 사용자 표시는 기록이 바뀌는 같은 트랜잭션에서 남긴다(복원·다른 탭 저장 포함).
  const change = (state: LocalState) => {
    upgradeState(state)
    requested(state)
    settleRevisitMarks(state)
  }
  if (isNativeDevice) {
    try {
      const state = await (await import('./native-storage')).nativeMutate(change, photos, keepVersion)
      notify(state, true)
      return state
    } catch (error) {
      keepLegacyInMemory()
      throw error
    }
  }
  const db = await open()
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(['state', 'photos'], 'readwrite')
    const store = transaction.objectStore('state')
    const request = store.get('current')
    let state: LocalState, failure: unknown
    request.onsuccess = () => {
      try {
        state = request.result ?? initialState()
        const oldPhotos = photoIds(state)
        change(state)
        if (!keepVersion) state.version++
        const keep = photoIds(state),
          blobs = transaction.objectStore('photos')
        for (const photo of photos) if (keep.has(photo.id)) blobs.put(photo)
        for (const id of oldPhotos) if (!keep.has(id)) blobs.delete(id)
        store.put(state, 'current')
      } catch (error) {
        failure = error
        transaction.abort()
      }
    }
    transaction.oncomplete = () => {
      notify(state, true)
      resolve(state)
    }
    transaction.onabort = () => {
      // 스펙 18 §4.2: 옮기기를 미룬 상태에서 이 저장이 이전 표시를 읽었을 수 있다. 실패한 기록·사진 변경은 버리되,
      // 읽힌 표시(예: 오늘 닫은 카드)는 열린 화면에 반영한다. DB 옮기기는 다음 쓰기가 다시 한다.
      keepLegacyInMemory()
      reject(
        failure ??
          new Error('저장하지 못했어요. 기기 저장 공간을 확인해주세요. 기존 기록은 그대로 있어요.')
      )
    }
  })
}
export async function getPhoto(id: string, thumbnail = false): Promise<Blob | null> {
  if (isNativeDevice) return (await import('./native-storage')).nativeGetPhoto(id, thumbnail)
  const db = await open()
  return new Promise((resolve, reject) => {
    const request = db.transaction('photos').objectStore('photos').get(id)
    request.onsuccess = () =>
      resolve(
        (thumbnail ? (request.result?.thumbnail ?? request.result?.blob) : request.result?.blob) ??
          null
      )
    request.onerror = () => reject(new Error('사진을 읽지 못했어요.'))
  })
}
export async function requestPersistence(): Promise<boolean> {
  if (isNativeDevice) return true
  return navigator.storage?.persist ? navigator.storage.persist() : false
}
