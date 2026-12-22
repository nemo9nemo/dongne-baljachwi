import { useEffect, useState } from 'react'
import { getPhoto } from './storage'

/** 기기 저장소의 사진을 object URL로 읽고, 화면에서 사라지면 바로 해제해 메모리를 돌려준다. */
export function usePhotoUrl(id: string | undefined, thumbnail: boolean, blob?: Blob) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true,
      owned: string | undefined
    void (blob ? Promise.resolve(blob) : id ? getPhoto(id, thumbnail) : Promise.resolve(null))
      .then((value) => {
        if (!alive || !value) return
        owned = URL.createObjectURL(value)
        setUrl(owned)
      })
      .catch(() => {})
    return () => {
      alive = false
      if (owned) URL.revokeObjectURL(owned)
    }
  }, [id, blob, thumbnail])
  return url
}
