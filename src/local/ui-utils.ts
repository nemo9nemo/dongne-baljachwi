export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : '처리하지 못했어요. 다시 시도해주세요.'
}
export function localTime(value: string | null): string {
  return value ? new Date(value).toLocaleString('ko-KR') : '아직 없음'
}
/** 날짜 문자열(YYYY-MM-DD)의 요일. 기기 시간대와 무관하게 같은 날로 읽으려고 UTC로 계산한다. */
export function weekdayOf(date: string): string {
  return '일월화수목금토'[new Date(date + 'T00:00:00Z').getUTCDay()] ?? ''
}
