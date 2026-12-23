import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'
import { validateGeometry } from '../../scripts/line-map/validate.mjs'
import { TIDY_ROUTES } from '../../scripts/line-map/tidy.mjs'

// 순수 UI 계산을 실제 TS 소스로 검사한다. 테스트용 복제 구현은 만들지 않는다.
async function loadTs(path) {
  const text = readFileSync(new URL(path, import.meta.url), 'utf8')
  const { outputText } = ts.transpileModule(text, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext } })
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`)
}
const { maxZoom, clampTransform, stationCandidates, placeLabels } = await loadTs('../../src/screens/lines/line-map-layout.ts')
const { searchStations } = await loadTs('../../src/lib/station-search.ts')
const doc = JSON.parse(readFileSync(new URL('../../src/data/line-map/metro-seoul.json', import.meta.url), 'utf8'))
const source = JSON.parse(readFileSync(new URL('../../scripts/line-map/metro-seoul-source.json', import.meta.url), 'utf8'))
const code = name => source.stations.find(s => s.name === name).stationCode
function hasEdge(lineCode, a, b) {
  return doc.lines.filter(l => l.lineCode === lineCode).some(l => {
    const seq = l.closed ? [...l.stationCodes, l.stationCodes[0]] : l.stationCodes
    return seq.some((c, i) => c === code(a) && seq[i + 1] === code(b) || c === code(b) && seq[i + 1] === code(a))
  })
}

test('전체 도식 계약과 기존 역 코드 보존', () => {
  assert.deepEqual(validateGeometry(doc), [])
  assert.deepEqual(new Set(doc.stations.map(s => s.stationCode)), new Set(source.stations.map(s => s.stationCode)))
  assert.equal(doc.stations.length, source.stations.length)
  assert.ok(doc.lines.length > source.lines.length, '본선과 지선이 별도 경로여야 함')
})
test('분기·순환의 실제 접점과 잘못된 직결 회귀', () => {
  for (const [line, a, b] of [
    ['L-S1121', '성수', '용답'], ['L-S1122', '신도림', '도림천'], ['L-S1122', '신정네거리', '까치산'],
    ['L-I4101', '금천구청역', '광명역'], ['L-I4101', '병점역', '서동탄역'],
    ['L-S1105', '강동', '둔촌동'], ['L-S1105', '강동', '길동'], ['L-S1106', '구산', '응암'],
    ['L-I4108', '가좌역', '신촌역'], ['L-I4108', '신촌역', '서울'],
  ]) assert.ok(hasEdge(line, a, b), `${a} → ${b}`)
  for (const [line, a, b] of [['L-I4101', '광명역', '관악역'], ['L-I4101', '서동탄역', '세마역'], ['L-S1105', '마천', '천호']]) {
    assert.equal(hasEdge(line, a, b), false, `${a} → ${b} 허위 직결`)
  }
  assert.equal(doc.lines.find(l => l.lineCode === 'L-S1102').closed, true)
})
test('2호선은 닫힌 팔각 고리이고 역 사이 호 길이가 같다', () => {
  const loop = doc.lines.find(l => l.lineCode === 'L-S1102')
  assert.equal(loop.closed, true)
  // 역 43개 + 모서리 8개 + 닫힘점 1개. 모서리는 역이 아니라 꺾임점이므로 역 좌표와 겹치지 않아야 한다.
  assert.equal(loop.polyline.length, loop.stationCodes.length + 8 + 1)
  const stationAt = new Map(doc.stations.map(s => [s.stationCode, s]))
  const arc = []
  let length = 0
  let last = loop.polyline[0]
  const order = loop.stationCodes.map(c => stationAt.get(c))
  let next = 1
  for (const p of loop.polyline.slice(1)) {
    length += Math.hypot(p[0] - last[0], p[1] - last[1]); last = p
    if (next < order.length && Math.hypot(p[0] - order[next].x, p[1] - order[next].y) < .11) { arc.push(length); next++ }
  }
  assert.equal(arc.length, order.length - 1, '역 순서대로 고리를 따라야 함')
  const gaps = arc.map((v, i) => v - (arc[i - 1] ?? 0))
  assert.ok(Math.max(...gaps) - Math.min(...gaps) < 1, `역 간격 편차: ${Math.max(...gaps) - Math.min(...gaps)}`)
})
test('3호선은 고리를 곧은 세로선으로 관통하고 일산선은 지축에서 이어진다', () => {
  const at = name => doc.stations.find(s => s.stationCode === code(name))
  const l3 = doc.lines.find(l => l.lineCode === 'L-I1103')
  const from = l3.stationCodes.indexOf(code('교대')), to = l3.stationCodes.indexOf(code('을지로3가'))
  assert.equal(to - from, 10)
  const xs = l3.stationCodes.slice(from, to + 1).map(c => doc.stations.find(s => s.stationCode === c).x)
  assert.ok(Math.max(...xs) - Math.min(...xs) < .11, '교대~을지로3가 사이 11역이 한 세로선 위에 있어야 함')
  assert.ok(at('교대').y > at('을지로3가').y)
  const ilsan = doc.lines.find(l => l.id === 'L-I4106')
  assert.equal(ilsan.stationCodes[0], code('지축'))
  assert.equal(ilsan.stationCodes.at(-1), code('대화역'))
  assert.ok(at('대화역').x < at('지축').x, '일산선은 지축에서 서쪽으로 뻗어야 함')
})
// ── 1~9호선 정돈 회귀 (스펙 15 §3.4) ─────────────────────────────
const station = name => { const s = doc.stations.find(x => x.stationCode === code(name)); assert.ok(s, name); return s }
const route = id => { const l = doc.lines.find(x => x.id === id); assert.ok(l, id); return l }
// 8방향 중 몇 번 방향이 바뀌는지. 0.1 반올림 오차로 생기는 1 미만 조각은 무시한다.
function turns(points) {
  let count = 0, prev = null
  for (let i = 1; i < points.length; i++) {
    const dx = points[i][0] - points[i - 1][0], dy = points[i][1] - points[i - 1][1]
    if (Math.hypot(dx, dy) < 1) continue
    const dir = Math.round(Math.atan2(dy, dx) / (Math.PI / 4))
    if (prev !== null && dir !== prev) count++
    prev = dir
  }
  return count
}
// 경로 위 두 역 사이(운행 순서) 폴리라인의 꺾임 수
function turnsBetween(id, a, b) {
  const l = route(id), near = s => p => Math.hypot(p[0] - s.x, p[1] - s.y) < .11
  const i = l.polyline.findIndex(near(station(a))), j = l.polyline.findIndex(near(station(b)))
  assert.ok(i >= 0 && j >= 0, `${id}: ${a}~${b}`)
  return turns(l.polyline.slice(Math.min(i, j), Math.max(i, j) + 1))
}
const south = (a, b) => assert.ok(station(b).y > station(a).y, `${b}는 ${a}의 남쪽`)
const east = (a, b) => assert.ok(station(b).x > station(a).x, `${b}는 ${a}의 동쪽`)
const sameX = (...names) => assert.ok(Math.max(...names.map(n => station(n).x)) - Math.min(...names.map(n => station(n).x)) < .11, `${names.join('·')} 세로 정렬`)
const sameY = (...names) => assert.ok(Math.max(...names.map(n => station(n).y)) - Math.min(...names.map(n => station(n).y)) < .11, `${names.join('·')} 가로 정렬`)

test('정돈 노선의 꺾임 수가 설계 상한을 넘지 않는다', () => {
  // 현재 설계의 꺾임 수. 정돈 규칙을 바꿔 늘어나면 의도를 확인하고 이 표를 고친다.
  const limits = {
    'L-S1121-0': 2, 'L-S1122-0': 2, 'L-I1103': 5, 'L-I4106': 2,
    'L-I1104-0': 9, 'L-I4103-0': 5, 'L-I4104-0': 0,
    'L-I4101-0': 7, 'L-I4101-1': 0, 'L-I4101-2': 0, 'L-I4102-0': 0, 'L-I1101-0': 2,
    'L-S1105-0': 18, 'L-S1105-1': 3, 'L-S1106-0': 10, 'L-S1106-1': 3,
    'L-S1107': 12, 'L-S1108': 3, 'L-S4108-0': 0, 'L-S1109': 11,
  }
  for (const [id, limit] of Object.entries(limits)) assert.ok(turns(route(id).polyline) <= limit, `${id} 꺾임 ${turns(route(id).polyline)} > ${limit}`)
})
test('도심 기준 역의 상대 위치가 실제와 같다', () => {
  south('시청', '서울'); east('서울', '시청'); east('홍대입구', '시청'); east('시청', '청량리'); sameY('종각', '청량리')
  south('서울', '용산역'); south('용산역', '노량진'); east('여의도', '서울'); south('서울', '여의도'); south('홍대입구', '여의도')
  east('교대', '강남'); east('강남', '잠실'); south('을지로3가', '교대'); south('교대', '양재'); east('신도림', '여의도')
})
test('4호선: 서울역~충무로 수평, 사당까지 남하, 성신여대입구~창동 한 사선, 금정에서 1호선과 교차', () => {
  sameY('서울', '회현', '명동', '충무로'); east('서울', '충무로')
  south('서울', '사당'); south('삼각지', '동작'); south('동작', '총신대입구')
  sameX('동대문', '혜화', '한성대입구', '성신여대입구')
  assert.equal(turnsBetween('L-I1104-0', '성신여대입구', '창동'), 0)
  east('성신여대입구', '창동'); south('창동', '성신여대입구'); sameY('창동', '노원')
  // 금정: 4호선은 동(범계)에서 들어와 남서(산본)로, 1호선은 북서(명학)에서 들어와 남동(군포)으로 지난다.
  east('금정역', '범계역'); south('금정역', '산본역'); east('산본역', '금정역')
  south('명학역', '금정역'); east('명학역', '금정역'); south('금정역', '군포역'); east('금정역', '군포역')
  south('사당', '남태령'); east('오이도역', '금정역')
})
test('5호선: 여의도는 신길 위, 김포공항·방화는 서쪽 끝, 마천 갈래는 강동에서 오금으로', () => {
  sameX('신길', '여의도'); south('여의도', '신길')
  east('김포공항', '까치산'); south('김포공항', '까치산'); south('방화', '김포공항')
  east('왕십리', '군자'); east('군자', '천호'); east('천호', '강동'); east('강동', '하남검단산')
  south('강동', '올림픽공원'); south('올림픽공원', '오금'); east('오금', '마천')
  assert.ok(hasEdge('L-S1105', '강동', '둔촌동') && hasEdge('L-S1105', '오금', '개롱'))
})
test('7호선: 군자~노원 한 세로선, 고속터미널~자양 한 사선, 대림 서쪽은 온수를 지나 석남', () => {
  sameX('군자', '상봉', '태릉입구', '노원')
  assert.equal(turnsBetween('L-S1107', '군자', '노원'), 0)
  assert.equal(turnsBetween('L-S1107', '고속터미널', '자양'), 0)
  east('고속터미널', '건대입구'); south('건대입구', '고속터미널')
  assert.ok(turnsBetween('L-S1107', '대림', '총신대입구') <= 1)
  east('석남', '온수'); east('온수', '대림'); south('도봉산', '노원')
})
test('1호선: 종로 수평선·경원 세로선, 경부는 남쪽, 경인은 서쪽, 지선은 분기역에서', () => {
  sameY('종각', '종로3가', '종로5가', '동대문', '동묘앞', '신설동', '제기동', '청량리')
  sameX('청량리', '석계', '창동', '도봉산', '의정부역', '소요산역')
  assert.equal(turns(route('L-I4102-0').polyline), 0)
  sameY('신길', '영등포역', '신도림', '구로역'); east('구로역', '신도림')
  south('구로역', '가산디지털단지'); south('가산디지털단지', '수원역'); south('수원역', '평택역')
  east('인천역', '부평'); east('부평', '구로역')
  south('금천구청역', '광명역'); east('광명역', '금천구청역'); east('병점역', '서동탄역')
})
test('6호선: 약수를 지나는 사선, 석계~신내 수평, 응암 순환', () => {
  assert.equal(turnsBetween('L-S1106-0', '버티고개', '약수'), 0)
  east('공덕', '효창공원앞'); east('효창공원앞', '삼각지'); east('삼각지', '약수')
  sameY('석계', '태릉입구', '화랑대', '봉화산', '신내')
  sameX('동묘앞', '창신', '보문')
  const ring = route('L-S1106-1')
  assert.equal(ring.closed, true); assert.equal(ring.stationCodes.length, 6)
  for (const name of ['불광', '연신내']) assert.ok(ring.stationCodes.includes(code(name)), `${name}은 3호선과 공유`)
})
test('8·9호선: 9호선은 동서로 길게, 8호선은 잠실·천호 사선과 가락시장 남쪽 세로', () => {
  sameY('여의도', '샛강', '노량진'); assert.equal(turnsBetween('L-S1109', '동작', '고속터미널'), 0)
  east('김포공항', '당산'); east('고속터미널', '종합운동장'); east('종합운동장', '석촌'); east('석촌', '중앙보훈병원')
  assert.equal(turnsBetween('L-S1108', '잠실', '천호'), 0); east('잠실', '천호'); south('천호', '잠실')
  sameX('가락시장', '문정', '복정', '모란'); south('가락시장', '모란')
  sameX('구리', '동구릉', '별내역'); south('별내역', '구리')
})
test('2호선 지선: 성수지선은 성수에서 신설동으로 북상, 신정지선은 신도림에서 까치산으로', () => {
  south('신설동', '성수'); east('성수', '신답')
  east('까치산', '신도림'); south('까치산', '신정네거리')
})
test('외곽 노선: 인천 1·2호선 세로축, 서해선·김포골드라인은 김포공항에서, 에버라인·경춘선은 접점에서 곧게', () => {
  sameX('부평', '인천시청', '원인재'); sameX('석남', '검암', '완정'); sameX('계양', '부평구청', '검단호수공원')
  sameY('계양', '검암'); south('석남', '주안'); south('주안', '인천시청')
  south('김포공항', '부천종합운동장'); south('소사역', '초지역'); east('양촌역', '김포공항'); south('양촌역', '김포공항')
  sameY('기흥', '강남대'); east('기흥', '전대·에버랜드'); sameY('별내역', '마석역'); east('별내역', '춘천역')
  // 수인분당선 인천 구간은 인천역~원인재~오이도~수원을, 서해선은 일산~대곡~김포공항~원시를 잇느라 꺾임이 많다.
  const limits = { 'L-S2801': 6, 'L-S2802': 6, 'L-S28M1': 0, 'L-I28K1-0': 7, 'L-I41WS': 10, 'L-L41G1': 2, 'L-L41E1': 2, 'L-I41K2': 6 }
  for (const [id, limit] of Object.entries(limits)) assert.ok(turns(route(id).polyline) <= limit, `${id} 꺾임 ${turns(route(id).polyline)} > ${limit}`)
})
test('남은 노선: 판교는 이매 서쪽 수평선, 신분당 판교~정자 한 사선, 신림선 세로축, 경의중앙선 옥수 수평 통과', () => {
  sameY('판교', '성남역', '이매역', '경기광주역'); east('판교', '이매역')
  const pg = station('판교'), jj = station('정자')
  assert.ok(Math.abs((jj.x - pg.x) - (jj.y - pg.y)) < .11, '판교~정자 남동 45°')
  sameX('보라매', '보라매공원', '당곡'); sameX('신림', '서원', '관악산'); south('보라매', '신림')
  sameY('옥수', '한남역', '서빙고역'); east('용산역', '옥수'); south('왕십리', '옥수')
  for (const [id, limit] of Object.entries({ 'L-L11SL': 6, 'L-I41K5': 6 })) assert.ok(turns(route(id).polyline) <= limit, `${id} 꺾임 ${turns(route(id).polyline)} > ${limit}`)
})
test('역 점끼리 이름표가 포개질 만큼 붙지 않는다', () => {
  let min = Infinity
  for (let i = 0; i < doc.stations.length; i++) for (let j = i + 1; j < doc.stations.length; j++) {
    const a = doc.stations[i], b = doc.stations[j]
    min = Math.min(min, Math.hypot(a.x - b.x, a.y - b.y))
  }
  // build의 겹침 해소 기준(22)에서 0.1 반올림 오차만 허용한다.
  assert.ok(min >= 21.9, `최소 역 간격 ${min}`)
})
test('환승역의 모든 노선 소속을 유지', () => {
  const hongdae = doc.lines.filter(l => l.stationCodes.includes(code('홍대입구'))).map(l => l.lineCode)
  for (const line of ['L-S1102', 'L-I28A1', 'L-I4108']) assert.ok(hongdae.includes(line))
})
test('잘못된 좌표·경로·코드·순환은 정합성 실패', () => {
  for (const change of [
    d => { d.stations[0].x = NaN },
    d => { d.lines[0].stationCodes[0] = 'missing' },
    d => { d.lines[1].id = d.lines[0].id },
    d => { d.lines[0].polyline.at(-1)[0] += 20 },
    d => { d.stations[0].labelOffset = { x: Infinity, y: 0 } },
  ]) { const broken = structuredClone(doc); change(broken); assert.ok(validateGeometry(broken).length) }
})
test('360/390/480/1280px에서 상세 역명 배율까지 확대 가능', () => {
  for (const width of [360, 390, 480, 1280]) {
    const base = Math.min(width / doc.viewBox.width, 500 / doc.viewBox.height)
    assert.ok(Math.abs(base * maxZoom(base) - 3) < 1e-9)
    const transform = { k: 1000, tx: -1e9, ty: 1e9 }
    clampTransform(transform, doc.viewBox.width, doc.viewBox.height, maxZoom(base))
    assert.equal(transform.k, maxZoom(base))
    assert.ok(transform.tx > -1e9 && transform.ty < 1e9)
  }
})
test('터치 후보는 화면의 22px 기준이며 밀집 역을 모두 반환', () => {
  const stations = [{ id: 'a', x: 0, y: 0 }, { id: 'b', x: 10, y: 0 }, { id: 'c', x: 30, y: 0 }]
  assert.deepEqual(stationCandidates(stations, 0, 0, 1).map(c => c.station.id), ['a', 'b'])
  assert.deepEqual(stationCandidates(stations, 0, 0, 3).map(c => c.station.id), ['a'])
  assert.equal(stationCandidates(stations, 100, 100, 1).length, 0)
})
test('초성·혼합 입력·공백·역 접미사 및 비활성 역 검색', () => {
  const stations = ['홍대입구', '홍제', '서울', '역삼', '강남'].map(name => ({ name, name_short: name, is_active: name !== '홍제' }))
  for (const query of ['ㅎㄷ', '홍ㄷ', ' 홍 대 ', '홍대입구역']) assert.equal(searchStations(stations, query)[0].name, '홍대입구')
  assert.equal(searchStations(stations, '서울역')[0].name, '서울')
  assert.equal(searchStations(stations, '역삼')[0].name, '역삼')
  assert.equal(searchStations(stations, '홍제').length, 0)
  assert.equal(searchStations(stations, ' ').length, 0)
})
test('전체 보기 주요 역·선택 역, 상세 보기 일반 역 라벨과 충돌 처리', () => {
  const stations = ['주요', '일반', '선택'].map((name, i) => ({ code: name, name, x: 100 + i * 160, y: 150,
    labelLines: [name], labelAnchor: 'right', dimmed: false, labelPriority: i === 0 ? 2 : 0, isTransfer: false }))
  const viewport = { width: 600, height: 400, offsetX: 0, offsetY: 0 }
  const transform = { k: 1, tx: 0, ty: 0 }
  assert.deepEqual(placeLabels(stations, transform, .5, viewport, null).map(l => l.code), ['주요'])
  assert.ok(placeLabels(stations, transform, .5, viewport, '선택').some(l => l.code === '선택'))
  assert.equal(placeLabels(stations, transform, 1, viewport, null).length, 3)
  const overlap = [...stations, { ...stations[0], code: '겹침', labelLines: ['겹침'] }]
  const labels = placeLabels(overlap, transform, 1, viewport, null)
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
    const a = labels[i], b = labels[j], sa = overlap.find(s => s.code === a.code), sb = overlap.find(s => s.code === b.code)
    assert.ok(sa.x + a.x + a.width <= sb.x + b.x || sb.x + b.x + b.width <= sa.x + a.x || sa.y + a.y + 5 <= sb.y + b.y - 13 || sb.y + b.y + 5 <= sa.y + a.y - 13)
  }
})

test('이미 출시된 역 코드는 노선도 갱신 뒤에도 모두 남아 있음', () => {
  // 기록은 역 코드로 역을 가리킨다. 코드가 빠지면 그 역 기록 하나 때문에 백업·수정·복원이 막힌다(QA 2026-12-23 #8).
  // 역을 추가하는 것은 괜찮지만 지우거나 코드를 바꾸면 안 된다. 새 출시 때 이 목록에 새 코드를 더한다.
  const released = JSON.parse(readFileSync(new URL('./released-station-codes.json', import.meta.url), 'utf8'))
  const current = new Set(doc.stations.map(s => s.stationCode))
  assert.deepEqual(released.filter(code => !current.has(code)), [])
})
test('지도 화면의 진하게 보일 노선 목록이 정돈 대상 목록과 같음', () => {
  const source = readFileSync(new URL('../../src/local/MapScreen.tsx', import.meta.url), 'utf8')
  const block = source.match(/const TIDY_PATHS = new Set\(\[([^\]]*)\]\)/)
  assert.ok(block, 'MapScreen.tsx에서 TIDY_PATHS를 찾지 못함')
  const ids = [...block[1].matchAll(/'([^']+)'/g)].map(m => m[1]).sort()
  assert.deepEqual(ids, Object.keys(TIDY_ROUTES).sort())
})
