import { stationByCode } from './catalog'
import { todayKst } from '../lib/format-date'
import { STORAGE_PREFIX } from '../lib/app-storage'
import {
  emptyCelebrations,
  markExistingUser,
  mergeLegacyMarks,
  parseCelebrations,
  parseRevisitMarks,
  type RevisitMarks
} from './progress'

export const SCHEMA = 1
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024
export const MAX_TRANSFER_BYTES = 256 * 1024 * 1024
export type LocalPhoto = {
  id: string
  bytes: number
  width: number
  height: number
  hash: string
  type: 'image/jpeg'
}
export type LocalRecord = {
  id: string
  stationCode: string
  date: string
  place: string
  note: string
  tags: string[]
  mood: string
  weather: string
  photos: LocalPhoto[]
  revision: number
  createdAt: string
  updatedAt: string
  author: string
  originId?: string
}
export type ShareLink = {
  roomId: string
  token: string
  role: 'host' | 'guest'
  code: string
  server: string
  remoteMapId: string | null
  sourceRevision: number
  lastSync: string | null
}
export type LocalMap = {
  id: string
  title: string
  records: LocalRecord[]
  revision: number
  share: ShareLink | null
  source?: {
    mapId: string
    disconnectedAt: string
    lastSync: string | null
    kind?: 'share' | 'backup'
  }
}
export type PendingRevocation = { server: string; roomId: string; token: string }
export type LocalState = {
  schema: 1
  version: number
  deviceId: string
  name: string
  selectedMapId: string
  maps: LocalMap[]
  revocations: PendingRevocation[]
  lastBackup: string | null
  backupVersion: number | null
  /** 스펙 18 §4.2: 축하·지난 오늘 카드 표시. 기록과 같은 트랜잭션으로 읽고 써서 탭이 여러 개여도 꼬이지 않는다. */
  revisit: RevisitMarks
}
export type StoredPhoto = { id: string; blob: Blob; thumbnail?: Blob }
export type SharedSnapshot = {
  schema: 1
  title: string
  mapId: string
  revision: number
  records: LocalRecord[]
}

export function newMap(title = '내 발자취'): LocalMap {
  return { id: crypto.randomUUID(), title, records: [], revision: 0, share: null }
}
export function initialState(): LocalState {
  const map = newMap()
  return {
    schema: 1,
    version: 0,
    deviceId: crypto.randomUUID(),
    name: '나',
    selectedMapId: map.id,
    maps: [map],
    revocations: [],
    lastBackup: null,
    backupVersion: null,
    revisit: { celebrations: emptyCelebrations(), memoriesHiddenOn: null }
  }
}

/*
 * 스펙 18 §4.2: 이 칸이 생기기 전에는 표시를 기기 설정(localStorage)에 두었다. 칸이 없는 상태를 처음 읽을 때
 * 그 값을 가져온다. 키가 없는 것과 읽기가 실패한 것을 구분한다 — 실패했으면 null을 돌려주고, 옮기기를 미뤄 둔다.
 */
// 이전 버전은 이 값을 더는 쓰지 않으므로 한 번 읽은 값은 실행 내내 같다. 첫 로드에서 읽고 이어지는 옮기기 저장에서
// 읽기가 실패해도, 읽어 둔 값으로 옮긴다(빈 값으로 덮어 오늘 닫은 카드가 다시 뜨지 않게).
let legacyRead: { rawCelebrations: string | null; hiddenOn: string | null } | null = null
function legacyMarks(): RevisitMarks | null {
  try {
    legacyRead = {
      rawCelebrations: window.localStorage.getItem(`${STORAGE_PREFIX}celebrations`),
      hiddenOn: window.localStorage.getItem(`${STORAGE_PREFIX}memories-hidden-on`)
    }
  } catch {
    if (!legacyRead) return null
  }
  const { rawCelebrations, hiddenOn } = legacyRead
  let celebrations: unknown = null
  try {
    celebrations = JSON.parse(rawCelebrations ?? 'null') as unknown
  } catch {
    // 형식이 틀린 값은 이전 버전에서도 빈 값으로 봤다.
    celebrations = null
  }
  return { celebrations: parseCelebrations(celebrations), memoriesHiddenOn: hiddenOn }
}

/**
 * 저장소에서 읽은 상태를 현재 형식으로 맞춘다. 바뀐 것이 있으면 true — 호출하는 쪽이 다시 저장할지 정한다.
 * R-18: 내 기록이 2개 이상이면 첫 기록 축하 대상에서 뺀다. 기록을 다 지운 뒤에는 기존 사용자였는지 알 수
 * 없으므로, 상태를 쓸 때마다(복원 포함) 이 규칙을 같은 트랜잭션 안에서 적용한다.
 */
export function upgradeState(state: LocalState): boolean {
  const stored = parseRevisitMarks((state as { revisit?: unknown }).revisit)
  let moved = false
  if (!stored || stored.legacyPending) {
    const legacy = legacyMarks()
    const base = stored ?? { celebrations: emptyCelebrations(), memoriesHiddenOn: null }
    // 이전 값을 읽지 못했으면 지금까지의 표시로 계속하되, 나중에 읽히면 합치도록 표시를 남긴다.
    state.revisit = legacy ? mergeLegacyMarks(base, legacy) : { ...base, legacyPending: true }
    moved = !stored || !!legacy
  } else state.revisit = stored
  return settleRevisitMarks(state) || moved
}
export function settleRevisitMarks(state: LocalState): boolean {
  const next = markExistingUser(state.revisit.celebrations, ownRecordCount(state))
  if (!next) return false
  state.revisit.celebrations = next
  return true
}
export function currentMap(state: LocalState): LocalMap {
  const map = state.maps.find((item) => item.id === state.selectedMapId)
  if (!map) throw new Error('선택한 맵을 찾을 수 없어요.')
  return map
}
export function isReadOnly(map: LocalMap): boolean {
  return map.share?.role === 'guest'
}
/**
 * 이 기기의 내 기록 수. 받은 공유 맵은 상대의 원본이라 뺀다. 백업 알림과 첫 기록 축하(스펙 18 R-18)가
 * 같은 셈법이어야 해서 한 곳에 둔다.
 */
export function ownRecordCount(state: LocalState): number {
  return state.maps.filter((map) => !isReadOnly(map)).reduce((sum, map) => sum + map.records.length, 0)
}
export function photoIds(state: LocalState): Set<string> {
  return new Set(
    state.maps.flatMap((map) =>
      map.records.flatMap((record) => record.photos.map((photo) => photo.id))
    )
  )
}
export function disconnectMap(map: LocalMap): void {
  if (!map.share) return
  map.source = {
    mapId: map.share.remoteMapId ?? map.id,
    disconnectedAt: new Date().toISOString(),
    lastSync: map.share.lastSync,
    kind: 'share'
  }
  map.share = null
  map.revision++
}

const idPattern = /^[a-zA-Z0-9_-]{1,100}$/
const hashPattern = /^[a-f0-9]{64}$/
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('기록 형식이 올바르지 않아요.')
  return value as Record<string, unknown>
}
export function safeId(value: unknown): string {
  if (typeof value !== 'string' || !idPattern.test(value))
    throw new Error('기록 식별자가 올바르지 않아요.')
  return value
}
function string(value: unknown, max: number): string {
  if (typeof value !== 'string' || [...value].length > max)
    throw new Error('기록의 글자 수나 형식이 올바르지 않아요.')
  return value.normalize('NFC')
}
function integer(value: unknown, max: number): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0 || (value as number) > max)
    throw new Error('기록의 크기나 버전이 올바르지 않아요.')
  return value as number
}
export function validDate(value: string): boolean {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value
  )
}
export function validateRecord(value: unknown, imported = false): LocalRecord {
  const item = object(value)
  const date = string(item.date, 10)
  if (!validDate(date) || (!imported && date > todayKst()))
    throw new Error('방문 날짜는 오늘까지 선택할 수 있어요.')
  const stationCode = string(item.stationCode, 100)
  if (!stationByCode.has(stationCode))
    throw new Error('지원하지 않는 역이에요. 앱을 업데이트하고 다시 시도해주세요.')
  if (
    !Array.isArray(item.tags) ||
    item.tags.length > 20 ||
    !Array.isArray(item.photos) ||
    item.photos.length > 10
  )
    throw new Error('태그나 사진 개수가 너무 많아요.')
  const photos = item.photos.map((value) => {
    const photo = object(value)
    if (
      photo.type !== 'image/jpeg' ||
      typeof photo.hash !== 'string' ||
      !hashPattern.test(photo.hash)
    )
      throw new Error('사진 정보가 올바르지 않아요.')
    return {
      id: safeId(photo.id),
      bytes: integer(photo.bytes, MAX_PHOTO_BYTES),
      width: integer(photo.width, 20000),
      height: integer(photo.height, 20000),
      hash: photo.hash,
      type: 'image/jpeg' as const
    }
  })
  if (
    new Set(photos.map((photo) => photo.id)).size !== photos.length ||
    photos.some((photo) => !photo.bytes || !photo.width || !photo.height)
  )
    throw new Error('사진 정보가 중복되거나 비어 있어요.')
  const createdAt = string(item.createdAt, 32),
    updatedAt = string(item.updatedAt, 32)
  if (Number.isNaN(Date.parse(createdAt)) || Number.isNaN(Date.parse(updatedAt)))
    throw new Error('기록 시각이 올바르지 않아요.')
  return {
    id: safeId(item.id),
    stationCode,
    date,
    place: string(item.place, 80).trim(),
    note: string(item.note, 1000),
    tags: [...new Set(item.tags.map((tag) => string(tag, 30).trim()).filter(Boolean))],
    mood: string(item.mood, 20),
    weather: string(item.weather, 20),
    photos,
    revision: integer(item.revision, Number.MAX_SAFE_INTEGER),
    createdAt,
    updatedAt,
    author: string(item.author, 40),
    ...(item.originId === undefined ? {} : { originId: safeId(item.originId) })
  }
}
export function validateSnapshot(value: unknown): SharedSnapshot {
  const snapshot = object(value)
  if (
    snapshot.schema !== SCHEMA ||
    !Array.isArray(snapshot.records) ||
    snapshot.records.length > 5000
  )
    throw new Error('맵 형식이나 기록 수를 확인해주세요.')
  const records = snapshot.records.map((item) => validateRecord(item, true))
  if (new Set(records.map((record) => record.id)).size !== records.length)
    throw new Error('중복된 기록이 있어요.')
  const photos = new Map<string, LocalPhoto>()
  for (const record of records)
    for (const photo of record.photos) {
      const previous = photos.get(photo.id)
      if (previous && (previous.hash !== photo.hash || previous.bytes !== photo.bytes))
        throw new Error('사진 정보가 충돌해요.')
      photos.set(photo.id, photo)
    }
  if ([...photos.values()].reduce((sum, photo) => sum + photo.bytes, 0) > MAX_TRANSFER_BYTES)
    throw new Error('맵은 사진 포함 256MB까지 한 번에 전달할 수 있어요.')
  return {
    schema: 1,
    title: string(snapshot.title, 60).trim() || '받은 발자취',
    mapId: safeId(snapshot.mapId),
    revision: integer(snapshot.revision, Number.MAX_SAFE_INTEGER),
    records
  }
}
export async function digest(blob: Blob): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  return [...new Uint8Array(hash)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}
