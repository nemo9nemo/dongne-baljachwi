import { useEffect, useState } from 'react'
import { getPhoto } from './storage'

/**
 * 기기 저장소의 사진을 object URL로 읽고, 화면에서 사라지면 바로 해제해 메모리를 돌려준다.
 * 읽는 중과 읽지 못함을 나눠 돌려준다. 둘을 같이 '없음'으로 다루면 Android에서 기록이 많을 때
 * 사진을 읽는 1초 남짓 동안 모든 칸에 '사진을 읽을 수 없어요'가 떠, 사진이 사라진 것처럼 보였다
 * (2026-12-22 에뮬레이터 확인, 기록 40개).
 */
export function usePhotoUrl(id: string | undefined, thumbnail: boolean, blob?: Blob) {
  const [state, setState] = useState<{ url: string | null; failed: boolean }>({ url: null, failed: false })
  useEffect(() => {
    let alive = true,
      owned: string | undefined
    setState({ url: null, failed: false })
    void (blob ? Promise.resolve(blob) : id ? getPhoto(id, thumbnail) : Promise.resolve(null))
      .then((value) => {
        if (!alive) return
        if (!value) return setState({ url: null, failed: true })
        owned = URL.createObjectURL(value)
        setState({ url: owned, failed: false })
      })
      .catch(() => {
        if (alive) setState({ url: null, failed: true })
      })
    return () => {
      alive = false
      if (owned) URL.revokeObjectURL(owned)
    }
  }, [id, blob, thumbnail])
  return state
}
