import { isNativeDevice } from './platform'

/**
 * Android 하드웨어 뒤로가기를 화면 안의 '닫기'로 잇는다.
 * Capacitor는 @capacitor/app 없이 뒤로가기를 받으면 액티비티를 끝내 버려, 쓰던 기록이 확인 없이
 * 사라지고 앱이 꺼졌다(2026-12-22 에뮬레이터 확인). 열린 창이 있으면 Esc와 같은 길로 닫아
 * 편집 중 이탈 확인·시트 닫기 규칙을 그대로 타게 하고, 닫을 것이 없으면 이전 탭으로 돌아간다.
 * 맨 처음 화면에서는 앱을 끝내지 않고 내려서(Android 12+ 기본 동작과 같게) 다시 열면 그대로 이어진다.
 */
export function listenAndroidBack(): () => void {
  if (!isNativeDevice) return () => {}
  let remove: (() => void) | null = null
  let cancelled = false
  void import('@capacitor/app').then(async ({ App }) => {
    const handle = await App.addListener('backButton', ({ canGoBack }) => {
      // 첫 사용 카드(.local-start)는 닫는 창이 아니라 지도 화면의 일부다.
      const open = document.querySelector('[role="dialog"],[role="alertdialog"],.local-sheet:not(.local-start)')
      if (open) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
        return
      }
      if (canGoBack) history.back()
      else void App.minimizeApp()
    })
    if (cancelled) void handle.remove()
    else remove = () => void handle.remove()
  })
  return () => {
    cancelled = true
    remove?.()
  }
}
