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
    const path = 'backups/' + crypto.randomUUID() + '-' + fileName
    await Filesystem.writeFile({ directory: Directory.Cache, path, data: '', recursive: true })
    for (let offset = 0; offset < blob.size; offset += 512 * 1024) {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve((reader.result as string).split(',')[1]!)
        reader.onerror = () => reject(new Error('백업 파일을 준비하지 못했어요.'))
        reader.readAsDataURL(blob.slice(offset, offset + 512 * 1024))
      })
      await Filesystem.appendFile({ directory: Directory.Cache, path, data })
    }
    const file = await Filesystem.getUri({ directory: Directory.Cache, path })
    await Share.share({
      title: '동네 발자취 백업',
      files: [file.uri],
      dialogTitle: '백업 파일을 기기 밖에 보관해주세요'
    })
    return
  }
  const url = URL.createObjectURL(blob),
    anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
