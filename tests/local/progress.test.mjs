import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

// 스펙 18 §8의 계산 항목을 실제 TS 소스(src/local/progress.ts)로 검사한다. 복제 구현은 만들지 않는다.
function tsModuleUrl(path) {
  const text = readFileSync(new URL(path, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } })
  return `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`
}
const progressUrl = tsModuleUrl('../../src/local/progress.ts')
const { groupStationSets, lineProgress, memoriesOn, localDateKey, decideCelebration, parseCelebrations, emptyCelebrations, markExistingUser, mergeLegacyMarks, parseRevisitMarks } =
  await import(progressUrl)

const doc = JSON.parse(readFileSync(new URL('../../src/data/line-map/metro-seoul.json', import.meta.url), 'utf8'))
const source = JSON.parse(readFileSync(new URL('../../scripts/line-map/metro-seoul-source.json', import.meta.url), 'utf8'))
const lineCodesOf = new Map()
for (const line of doc.lines) for (const code of line.stationCodes) lineCodesOf.set(code, new Set([...(lineCodesOf.get(code) ?? []), line.lineCode]))
const stations = doc.stations.map((s) => ({ code: s.stationCode, lineCodes: [...(lineCodesOf.get(s.stationCode) ?? [])] }))
const tokens = [...new Set(source.lines.map((l) => l.colorToken))]
const groups = tokens.map((token) => ({ id: token, name: token, lineCodes: source.lines.filter((l) => l.colorToken === token).map((l) => l.lineCode) }))
const sets = groupStationSets(groups, stations)
const code = (name) => source.stations.find((s) => s.name === name).stationCode
const of = (list, id) => list.find((p) => p.id === id)

test('AC-01: 2호선 전체 역은 칩 선택 시 흐려지지 않는 역과 같고, 본선·지선 공통 역은 한 번', () => {
  const line2 = groups.find((g) => g.id === 'line-2')
  const undimmed = stations.filter((s) => s.lineCodes.some((c) => line2.lineCodes.includes(c))).length
  assert.equal(sets.get('line-2').size, undimmed)
  for (const name of ['성수', '신도림', '용답', '까치산']) assert.ok(sets.get('line-2').has(code(name)), name)
  assert.equal(new Set(doc.lines.filter((l) => line2.lineCodes.includes(l.lineCode)).flatMap((l) => l.stationCodes)).size, sets.get('line-2').size)
})
test('AC-02·03·04: 환승역은 소속 묶음마다 1역, 같은 역 여러 기록은 1역, 노선도에 없는 역은 무시', () => {
  const p = lineProgress(groups, sets, [code('홍대입구'), code('홍대입구'), code('홍대입구'), 'S-UNKNOWN-0000'])
  for (const id of ['line-2', 'line-gyeongui', 'line-airport']) assert.equal(of(p, id).visited, 1, id)
  assert.equal(p.reduce((sum, x) => sum + x.visited, 0), 3)
})
test('AC-05: 모든 역을 다녀오면 완주, 하나 빠지면 미완주', () => {
  const all = [...sets.get('line-sillim')]
  assert.equal(of(lineProgress(groups, sets, all), 'line-sillim').complete, true)
  assert.equal(of(lineProgress(groups, sets, all.slice(1)), 'line-sillim').complete, false)
  assert.equal(of(lineProgress(groups, sets, []), 'line-sillim').complete, false)
})

const rec = (date, id = date, createdAt = date + 'T00:00:00Z') => ({ date, id, createdAt })
test('AC-12: 같은 월·일, 1년 이상 전만 가까운 해부터', () => {
  const list = memoriesOn([rec('2025-12-23'), rec('2023-12-23'), rec('2026-12-23'), rec('2025-12-22')], '2026-12-23')
  assert.deepEqual(list.map((m) => [m.record.date, m.yearsAgo, m.leapAdjusted]), [['2025-12-23', 1, false], ['2023-12-23', 3, false]])
})
test('AC-13·14: 평년 2/28에만 2/29 기록을 보정해 보여 준다', () => {
  const list = memoriesOn([rec('2024-02-29'), rec('2026-02-28')], '2027-02-28')
  assert.deepEqual(list.map((m) => [m.record.date, m.leapAdjusted]), [['2026-02-28', false], ['2024-02-29', true]])
  assert.equal(memoriesOn([rec('2024-02-29')], '2028-02-28').length, 0)
  assert.deepEqual(memoriesOn([rec('2024-02-29')], '2028-02-29').map((m) => [m.yearsAgo, m.leapAdjusted]), [[4, false]])
  assert.equal(memoriesOn([rec('2024-02-29')], '2027-03-01').length, 0)
})
test('R-13: 같은 해 안에서는 createdAt·id 내림차순, 날짜 형식이 틀린 기록은 무시', () => {
  const list = memoriesOn([rec('2025-12-23', 'a', '2025-12-23T01:00:00Z'), rec('2025-12-23', 'b', '2025-12-23T09:00:00Z'), rec('bad')], '2026-12-23')
  assert.deepEqual(list.map((m) => m.record.id), ['b', 'a'])
})
test('AC-15: 오늘은 기기 로컬 날짜(Date의 로컬 필드)로 정한다', () => {
  const at = new Date(2026, 11, 22, 23, 30)
  assert.equal(localDateKey(at), '2026-12-22')
})
test('AC-15: 기기 시간대가 UTC−8이면 한국이 12-23이어도 그곳의 12-22와 같은 월·일 기록이 나온다', () => {
  // 시간대(TZ)는 프로세스 전체 설정이라 다른 테스트에 번지지 않게 자식 프로세스에서 계산한다.
  const script = `
    const { localDateKey, memoriesOn } = await import(process.env.PROGRESS_URL)
    // 한국 2026-12-23 12:00 = 로스앤젤레스 2026-12-22 19:00
    const today = localDateKey(new Date('2026-12-23T03:00:00Z'))
    const records = ['2025-12-22', '2025-12-23'].map((date) => ({ date, id: date, createdAt: date }))
    console.log(JSON.stringify({ today, dates: memoriesOn(records, today).map((m) => m.record.date) }))`
  const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, TZ: 'America/Los_Angeles', PROGRESS_URL: progressUrl },
    encoding: 'utf8'
  })
  assert.deepEqual(JSON.parse(output), { today: '2026-12-22', dates: ['2025-12-22'] })
})

const progress = (visited) => lineProgress(groups, sets, visited)
test('AC-22·23·24: 첫 기록 축하는 새 저장으로 내 기록이 정확히 1개가 될 때 한 번', () => {
  const first = decideCelebration({ isNew: true, ownCountAfter: 1, before: progress([]), after: progress([code('성수')]), primaryLine: 'line-2', stored: emptyCelebrations() })
  assert.match(first.text, /^첫 발자취를 남겼어요 · line-2 1\/\d+역$/)
  assert.equal(first.next.firstRecord, true)
  assert.equal(decideCelebration({ isNew: true, ownCountAfter: 2, before: progress([code('성수')]), after: progress([code('성수'), code('강남')]), primaryLine: 'line-2', stored: first.next }).text, null)
  assert.equal(decideCelebration({ isNew: true, ownCountAfter: 6, before: progress([]), after: progress([code('강남')]), primaryLine: 'line-2', stored: emptyCelebrations() }).text, null)
  assert.equal(decideCelebration({ isNew: true, ownCountAfter: 1, before: progress([]), after: progress([code('강남')]), primaryLine: 'line-2', stored: first.next }).text, null)
  assert.equal(decideCelebration({ isNew: false, ownCountAfter: 1, before: progress([]), after: progress([code('강남')]), primaryLine: 'line-2', stored: emptyCelebrations() }).text, null)
})
test('R-18: 기록 2개 이상인 기존 사용자는 미리 첫 기록 축하 대상에서 뺀다', () => {
  assert.deepEqual(markExistingUser(emptyCelebrations(), 2), { v: 1, firstRecord: true, lines: [] })
  assert.deepEqual(markExistingUser({ v: 1, firstRecord: false, lines: ['line-2'] }, 5), { v: 1, firstRecord: true, lines: ['line-2'] })
  assert.equal(markExistingUser(emptyCelebrations(), 1), null)
  assert.equal(markExistingUser(emptyCelebrations(), 0), null)
  assert.equal(markExistingUser({ v: 1, firstRecord: true, lines: [] }, 9), null)
})
test('§4.2: 미룬 이전 설정 값은 이미 남은 표시와 합치고, 미룸 표시는 저장 형식에서 읽어 낸다', () => {
  const stored = { celebrations: { v: 1, firstRecord: false, lines: ['line-2'] }, memoriesHiddenOn: '2026-12-29', legacyPending: true }
  const legacy = { celebrations: { v: 1, firstRecord: true, lines: ['line-2', 'line-sillim'] }, memoriesHiddenOn: '2026-12-01' }
  assert.deepEqual(mergeLegacyMarks(stored, legacy), {
    celebrations: { v: 1, firstRecord: true, lines: ['line-2', 'line-sillim'] },
    memoriesHiddenOn: '2026-12-29'
  })
  assert.equal(mergeLegacyMarks({ ...stored, memoriesHiddenOn: null }, legacy).memoriesHiddenOn, '2026-12-01')
  assert.equal(parseRevisitMarks(stored).legacyPending, true)
  assert.equal('legacyPending' in parseRevisitMarks({ ...stored, legacyPending: 'yes' }), false)
  assert.equal(parseRevisitMarks({ memoriesHiddenOn: null }), null)
})
test('AC-25·29: 새로 완주한 묶음을 한 번만 축하하고, 축하한 묶음은 다시 띄우지 않는다', () => {
  const all = [...sets.get('line-sillim')]
  const done = decideCelebration({ isNew: true, ownCountAfter: 30, before: progress(all.slice(1)), after: progress(all), primaryLine: 'line-sillim', stored: emptyCelebrations() })
  assert.equal(done.text, `line-sillim 완주! ${all.length}역을 모두 다녀왔어요`)
  assert.deepEqual(done.next.lines, ['line-sillim'])
  assert.equal(decideCelebration({ isNew: true, ownCountAfter: 31, before: progress(all.slice(1)), after: progress(all), primaryLine: 'line-sillim', stored: done.next }).text, null)
})
test('AC-26: 다른 역 기록을 남은 역으로 바꾼 수정은 완주 축하, 날짜·내용만 바꾼 수정은 축하하지 않는다', () => {
  const all = [...sets.get('line-sillim')]
  // 기록 수는 그대로(수정)이고, 강남 기록이 신림선의 마지막 남은 역으로 옮겨 갔다.
  const moved = decideCelebration({ isNew: false, ownCountAfter: 30, before: progress([...all.slice(1), code('강남')]), after: progress(all), primaryLine: 'line-sillim', stored: emptyCelebrations() })
  assert.equal(moved.text, `line-sillim 완주! ${all.length}역을 모두 다녀왔어요`)
  assert.deepEqual(moved.next, { v: 1, firstRecord: false, lines: ['line-sillim'] })
  assert.equal(decideCelebration({ isNew: false, ownCountAfter: 30, before: progress(all), after: progress(all), primaryLine: 'line-sillim', stored: emptyCelebrations() }).text, null)
})
test('AC-27·R-21: 한 저장으로 여러 묶음 완주는 토스트 하나, 3개 이상은 줄여 쓴다', () => {
  const two = [{ id: 'a', name: '2호선', visited: 1, total: 1, complete: true }, { id: 'b', name: '경의중앙', visited: 1, total: 1, complete: true }]
  const before = two.map((p) => ({ ...p, visited: 0, complete: false }))
  assert.equal(decideCelebration({ isNew: true, ownCountAfter: 9, before, after: two, primaryLine: 'a', stored: emptyCelebrations() }).text, '2호선·경의중앙 완주! 모두 다녀왔어요')
  const three = [...two, { id: 'c', name: '공항철도', visited: 1, total: 1, complete: true }]
  assert.equal(decideCelebration({ isNew: true, ownCountAfter: 9, before: three.map((p) => ({ ...p, complete: false })), after: three, primaryLine: 'a', stored: emptyCelebrations() }).text, '2호선 외 2개 노선 완주!')
  // R-21 b: 첫 기록과 완주가 겹치면 완주 문구만, 둘 다 기록한다.
  const both = decideCelebration({ isNew: true, ownCountAfter: 1, before, after: two.slice(0, 1), primaryLine: 'a', stored: emptyCelebrations() })
  assert.equal(both.text, '2호선 완주! 1역을 모두 다녀왔어요')
  assert.equal(both.next.firstRecord, true)
})
test('§4.2: 저장된 축하 값은 형식이 틀리면 빈 값으로 본다', () => {
  assert.deepEqual(parseCelebrations({ v: 1, firstRecord: true, lines: ['line-2', 3] }), { v: 1, firstRecord: true, lines: ['line-2'] })
  assert.deepEqual(parseCelebrations({ v: 2, firstRecord: true, lines: [] }), emptyCelebrations())
  assert.deepEqual(parseCelebrations('x'), emptyCelebrations())
})
