import { Capacitor } from '@capacitor/core'

export const isNativeDevice = Capacitor.isNativePlatform()
/**
 * 공유 기능 노출 여부. 운영 공유 서버 없이 만든 출시 빌드는 공유가 동작하지 않으므로
 * scripts/build-android.mjs가 VITE_SHARING=off로 빌드해 메뉴를 숨긴다(첫 출시는 기록·백업만,
 * docs/RELEASE-QA-2026-12-22.md). 개발·테스트 빌드는 기본으로 켜 둔다.
 */
export const sharingEnabled = import.meta.env.VITE_SHARING !== 'off'

export async function exportBackup(blob: Blob, fileName: string): Promise<void> {
  if (isNativeDevice) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([
      import('@capacitor/filesystem'),
      import('@capacitor/share')
    ])
    // 받는 앱(메일 등)이 공유가 끝난 뒤에 파일을 읽을 수도 있어 바로 지우지 않고, 다음 백업 때 이전
    // 사본을 지운다. 수백 MB가 될 수 있는 사본이 캐시에 쌓이지 않게 한다.
    await Filesystem.rmdir({ directory: Directory.Cache, path: 'backups', recursive: true }).catch(
      () => undefined
    )
    const path = 'backups/' + crypto.randomUUID() + '-' + fileName
    await Filesystem.writeFile({ directory: Directory.Cache, path, data: '', recursive: true })
    // 조각마다 base64로 브리지를 건넌다. 에뮬레이터 실측(72MB)에서 512KB·1MB는 약 31초로 같고, 4MB는 49초,
    // 256KB 이하는 53초 이상으로 오히려 느렸다(QA #4).
    const CHUNK = 512 * 1024
    for (let offset = 0; offset < blob.size; offset += CHUNK) {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve((reader.result as string).split(',')[1]!)
        reader.onerror = () => reject(new Error('백업 파일을 준비하지 못했어요.'))
        reader.readAsDataURL(blob.slice(offset, offset + CHUNK))
      })
      await Filesystem.appendFile({ directory: Directory.Cache, path, data })
    }
    const file = await Filesystem.getUri({ directory: Directory.Cache, path })
    try {
      await Share.share({
        title: '동네 발자취 백업',
        files: [file.uri],
        dialogTitle: '백업 파일을 기기 밖에 보관해주세요'
      })
    } catch (error) {
      // 공유 시트를 닫으면 플러그인이 영문 "Share canceled"로 거절한다. 사용자가 고른 동작이라 우리 말로 바꾼다.
      if (error instanceof Error && /cancel/i.test(error.message))
        throw new Error('백업 파일을 보관하지 않고 닫았어요. 다시 만들어 저장할 곳을 골라 주세요.')
      throw error
    }
    return
  }
  const url = URL.createObjectURL(blob),
    anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
