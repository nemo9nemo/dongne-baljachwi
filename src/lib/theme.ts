import { STORAGE_PREFIX } from './app-storage'

/**
 * 화면 모드. 'system'은 OS 설정(prefers-color-scheme)을 따른다.
 * 기록이 아니라 이 기기의 표시 환경 설정이라 백업·공유 대상이 아니고 localStorage에만 둔다.
 */
export type ThemeMode = 'system' | 'light' | 'dark'

export const THEME_MODES: readonly ThemeMode[] = ['system', 'light', 'dark']

const KEY = `${STORAGE_PREFIX}theme`

function isThemeMode(value: unknown): value is ThemeMode {
  return value === 'system' || value === 'light' || value === 'dark'
}

/** 저장소가 막혀 있거나 값이 깨져 있으면 시스템 설정으로 돌아간다 — 화면이 안 뜨는 것보다 낫다. */
export function readTheme(): ThemeMode {
  try {
    const value: unknown = window.localStorage.getItem(KEY)
    return isThemeMode(value) ? value : 'system'
  } catch {
    return 'system'
  }
}

/**
 * <html>에 light/dark 클래스를 붙인다(tokens.css의 선택자와 짝). 'system'은 클래스를 떼서
 * @media 블록이 OS 설정을 따르게 한다. color-scheme도 맞춰야 스크롤바·폼 컨트롤이 같이 바뀐다.
 */
export function applyTheme(mode: ThemeMode): void {
  const root = document.documentElement
  root.classList.remove('light', 'dark')
  if (mode === 'system') root.style.removeProperty('color-scheme')
  else {
    root.classList.add(mode)
    root.style.colorScheme = mode
  }
}

export function saveTheme(mode: ThemeMode): void {
  try {
    if (mode === 'system') window.localStorage.removeItem(KEY)
    else window.localStorage.setItem(KEY, mode)
  } catch {
    /* 저장에 실패해도 이번 세션에는 적용된다. */
  }
  applyTheme(mode)
}
