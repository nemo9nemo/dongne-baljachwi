import {
  digest,
  MAX_TRANSFER_BYTES,
  newMap,
  validateSnapshot,
  type LocalMap,
  type LocalState,
  type SharedSnapshot,
  type StoredPhoto
} from './model'
import { getPhoto, mutate } from './storage'
import { isNativeDevice } from './platform'
import { prepareThumbnail } from '../lib/image-preparation'

const encoder = new TextEncoder(),
  decoder = new TextDecoder('utf-8', { fatal: true })
const plainMagic = encoder.encode('BALJ0001')
/*
 * 머리말 표식이 키 유도 반복 횟수를 정한다. 새 백업은 OWASP 2023 권고(PBKDF2-SHA256 60만 회)를 따르는 ENC2로 만들고,
 * 앞서 만든 ENC1(31만 회) 파일도 그대로 복원할 수 있어야 한다. 머리말 구조(표식 8 + 솔트 16 + IV 12)는 같다.
 */
const NEW_ITERATIONS = 600_000
const ENCRYPTED_FORMATS: Record<string, number> = { BALJENC1: 310_000, BALJENC2: NEW_ITERATIONS }
const encryptedMagic = encoder.encode('BALJENC2')
const MAX_MANIFEST = 12 * 1024 * 1024
/*
 * 백업은 사진 전체를 메모리에 올려 한 번에 암호화한다(AES-GCM은 나눠 암호화하지 않음). 에뮬레이터 실측에서
 * 72MB 백업에 WebView 렌더러 메모리가 145~250MB 늘었다(QA #4). 256MB면 0.5~0.9GB라 저사양 폰에서
 * 앱이 꺼질 수 있어, 앱에서는 파일 하나를 100MB로 묶는다. 넘으면 기간을 나눠 백업하고, 복원은 같은
 * 맵에 합쳐진다(QA #3).
 */
export const BACKUP_LIMIT_BYTES = isNativeDevice ? 100 * 1024 * 1024 : MAX_TRANSFER_BYTES
type BackupManifest = {
  schema: 1
  createdAt: string
  name: string
  maps: SharedSnapshot[]
  files: { id: string; bytes: number; hash: string }[]
}

async function keyFor(
  password: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number
): Promise<CryptoKey> {
  if (password.length < 8) throw new Error('백업 암호를 8자 이상 입력해주세요.')
  const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveKey'
  ])
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}
export async function createBackup(state: LocalState, password: string): Promise<Blob> {
  const files = new Map(
    state.maps.flatMap((map) =>
      map.records.flatMap((record) => record.photos.map((photo) => [photo.id, photo] as const))
    )
  )
  const blobs: Blob[] = []
  let bytes = 0
  for (const photo of files.values()) {
    bytes += photo.bytes
    if (bytes > BACKUP_LIMIT_BYTES)
      throw new Error(
        `백업 파일 하나에는 사진 ${BACKUP_LIMIT_BYTES / 1024 / 1024}MB까지 담을 수 있어요. 기간을 나눠 백업해주세요.`
      )
    const blob = await getPhoto(photo.id)
    if (!blob || blob.size !== photo.bytes || (await digest(blob)) !== photo.hash)
      throw new Error('일부 사진을 찾지 못했어요. 기록을 확인한 뒤 다시 백업해주세요.')
    blobs.push(blob)
  }
  const manifest: BackupManifest = {
    schema: 1,
    createdAt: new Date().toISOString(),
    name: state.name,
    maps: state.maps.map((map) => validateSnapshot({
      schema: 1,
      title: map.title,
      mapId: map.id,
      revision: map.revision,
      records: map.records
    })),
    files: [...files.values()].map((photo) => ({
      id: photo.id,
      bytes: photo.bytes,
      hash: photo.hash
    }))
  }
  const json = encoder.encode(JSON.stringify(manifest))
  if (json.length > MAX_MANIFEST) throw new Error('백업의 기록 정보가 너무 커요.')
  const length = new Uint8Array(4)
  new DataView(length.buffer).setUint32(0, json.length)
  const plain = new Blob([plainMagic, length, json, ...blobs])
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12))
  const header = new Uint8Array([...encryptedMagic, ...salt, ...iv])
  const key = await keyFor(password, salt, NEW_ITERATIONS)
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: header },
    key,
    await plain.arrayBuffer()
  )
  return new Blob([header, encrypted], { type: 'application/octet-stream' })
}
export async function readBackup(
  file: Blob,
  password: string
): Promise<{ maps: LocalMap[]; photos: StoredPhoto[] }> {
  if (file.size < 56 || file.size > MAX_TRANSFER_BYTES + MAX_MANIFEST + 56)
    throw new Error('백업 파일 크기를 확인해주세요.')
  const header = new Uint8Array(await file.slice(0, 36).arrayBuffer())
  const iterations = ENCRYPTED_FORMATS[new TextDecoder().decode(header.slice(0, 8))]
  if (!iterations) throw new Error('동네 발자취 백업 파일이 아니거나 지원하지 않는 버전이에요.')
  let decrypted: ArrayBuffer
  try {
    const key = await keyFor(password, header.slice(8, 24), iterations)
    decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: header.slice(24, 36), additionalData: header },
      key,
      await file.slice(36).arrayBuffer()
    )
  } catch {
    throw new Error('백업 암호가 다르거나 파일이 손상됐어요. 기존 기록은 그대로 있어요.')
  }
  const plain = new Blob([decrypted])
  if (decoder.decode(await plain.slice(0, 8).arrayBuffer()) !== 'BALJ0001')
    throw new Error('백업 형식이 올바르지 않아요.')
  const length = new DataView(await plain.slice(8, 12).arrayBuffer()).getUint32(0)
  if (!length || length > MAX_MANIFEST || length + 12 > plain.size)
    throw new Error('백업 목록이 손상됐어요.')
  const value: unknown = JSON.parse(
    decoder.decode(await plain.slice(12, 12 + length).arrayBuffer())
  )
  if (!value || typeof value !== 'object') throw new Error('백업 목록이 올바르지 않아요.')
  const manifest = value as Partial<BackupManifest>
  if (
    manifest.schema !== 1 ||
    !Array.isArray(manifest.maps) ||
    !manifest.maps.length ||
    manifest.maps.length > 30 ||
    !Array.isArray(manifest.files) ||
    manifest.files.length > 50000
  )
    throw new Error('지원하지 않는 백업이에요.')
  const snapshots = manifest.maps.map(validateSnapshot)
  const expected = new Map<
    string,
    (typeof snapshots)[number]['records'][number]['photos'][number]
  >()
  for (const map of snapshots)
    for (const record of map.records)
      for (const photo of record.photos) {
        const previous = expected.get(photo.id)
        if (previous && (previous.hash !== photo.hash || previous.bytes !== photo.bytes))
          throw new Error('백업의 맵 사이에서 사진 정보가 충돌해요.')
        expected.set(photo.id, photo)
      }
  if (manifest.files.length !== expected.size)
    throw new Error('백업의 사진 목록이 일치하지 않아요.')
  const seen = new Set<string>(),
    replacements = new Map<string, string>(),
    photos: StoredPhoto[] = []
  let offset = 12 + length
  for (const item of manifest.files) {
    if (!item || typeof item !== 'object') throw new Error('백업의 사진 목록이 올바르지 않아요.')
    const metadata = expected.get(item.id)
    if (
      !metadata ||
      seen.has(item.id) ||
      metadata.bytes !== item.bytes ||
      metadata.hash !== item.hash ||
      offset + item.bytes > plain.size
    )
      throw new Error('백업의 사진 크기나 목록이 일치하지 않아요.')
    seen.add(item.id)
    const blob = plain.slice(offset, offset + item.bytes, 'image/jpeg')
    if ((await digest(blob)) !== metadata.hash)
      throw new Error('손상된 사진이 있어 복원을 중단했어요.')
    offset += item.bytes
    const id = crypto.randomUUID()
    replacements.set(item.id, id)
    photos.push({ id, blob, thumbnail: await prepareThumbnail(blob) })
  }
  if (offset !== plain.size) throw new Error('백업에 알 수 없는 데이터가 있어요.')
  const maps = snapshots.map((snapshot) => {
    const map = newMap([...snapshot.title].slice(0, 54).join('') + ' · 복원')
    map.source = {
      mapId: snapshot.mapId,
      disconnectedAt: new Date().toISOString(),
      lastSync: null,
      kind: 'backup'
    }
    map.records = snapshot.records.map((record) => ({
      ...record,
      id: crypto.randomUUID(),
      originId: record.originId ?? record.id,
      photos: record.photos.map((photo) => ({ ...photo, id: replacements.get(photo.id)! }))
    }))
    return map
  })
  return { maps, photos }
}
/*
 * QA #3: 파일 하나의 상한을 넘는 맵은 기간을 나눠 여러 파일로 백업한다. 파일마다 새 맵을 만들면 복원 뒤 한 맵이
 * 여러 개로 쪼개지고, 같은 파일을 두 번 복원하면 기록이 두 벌 생긴다. 그래서 같은 원본 맵(이 기기의
 * 원본 맵이나 앞서 복원한 맵)이 있으면 그 맵에 합치고, 이미 있는 기록(원본 기록 ID가 같은 것)은 건너뛴다.
 * 이미 있는 기록은 이 기기에서 고쳤을 수 있으므로 백업 내용으로 덮어쓰지 않는다.
 * 받은 공유 맵은 상대의 맵을 비추는 사본이라 합치지 않고 새 맵으로 둔다.
 */
export async function restoreBackup(
  file: Blob,
  password: string
): Promise<{ added: number; skipped: number }> {
  const imported = await readBackup(file, password)
  let added = 0,
    skipped = 0
  await mutate((state) => {
    added = 0
    skipped = 0
    let selected: string | null = null
    for (const map of imported.maps) {
      const origin = map.source!.mapId
      const target = state.maps.find(
        (item) =>
          item.share?.role !== 'guest' &&
          (item.id === origin || (item.source?.kind === 'backup' && item.source.mapId === origin))
      )
      if (!target) {
        state.maps.push(map)
        added += map.records.length
        selected ??= map.id
        continue
      }
      const known = new Set(target.records.map((record) => record.originId ?? record.id))
      const fresh = map.records.filter((record) => !known.has(record.originId ?? record.id))
      if (target.records.length + fresh.length > 5000)
        throw new Error('한 맵에는 기록을 5000개까지 보관할 수 있어요.')
      skipped += map.records.length - fresh.length
      added += fresh.length
      if (fresh.length) {
        target.records.push(...fresh)
        target.revision++
      }
      selected ??= target.id
    }
    if (state.maps.length > 30) throw new Error('맵은 최대 30개까지 보관할 수 있어요.')
    state.selectedMapId = selected!
  }, imported.photos)
  return { added, skipped }
}
