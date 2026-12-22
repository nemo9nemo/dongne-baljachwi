import { lineMap as geoMap, lineCodesByStationCode } from '../src/data/line-map'
import tidyJson from './tidy-metro.json'
import source from '../scripts/line-map/metro-seoul-source.json'
import '@fontsource/noto-sans-kr/400.css'
import '@fontsource/noto-sans-kr/500.css'
import '@fontsource/noto-sans-kr/700.css'
import '@fontsource/inter/700.css'
import '../src/styles/tokens.css'
import './proposal.css'

/* 시안 전용 데모. 실제 앱 데이터·저장소와 무관하다. */
const params = new URLSearchParams(location.search)
const emptyMode = params.get('empty') === '1'
// 시안: 2·3호선만 정돈한 좌표(tidy-metro.json)와 원본 지리 좌표를 비교할 수 있다. ?tidy=0 이면 원본.
const lineMap: typeof geoMap = params.get('tidy') === '0' ? geoMap : (tidyJson as unknown as typeof geoMap)
type Memory = { id: string; title: string; note: string; date: string; hue: number; mood?: string; tags?: string[]; photoHues?: number[] }
const demoSeed: Record<string, Omit<Memory, 'id'>[]> = {
  홍대입구: [{ title: '연남동 골목 산책', note: '골목을 걷다 발견한 작은 카페. 다음엔 창가에 앉아 책을 읽고 싶다.', date: '2026.10.18', hue: 14 }],
  성수: [{ title: '오래 머물고 싶은 오후', note: '커피 한 잔과 느긋한 대화. 익숙한 동네에도 새로운 장면이 있다.', date: '2026.10.12', hue: 36 }, { title: '팝업스토어 구경', note: '줄은 길었지만 기다린 보람이 있었다.', date: '2026.08.30', hue: 200 }],
  강남: [{ title: '비 오는 날의 약속', note: '우산 하나로 둘이 걸었던 저녁.', date: '2026.09.21', hue: 220 }],
  잠실: [{ title: '석촌호수 한 바퀴', note: '벚꽃 대신 초록을 보러 갔다.', date: '2026.06.02', hue: 130 }],
  서울: [{ title: '기차 타기 전 잠깐', note: '출발 40분 전, 역 안 빵집에서.', date: '2026.07.14', hue: 28 }],
  종로3가: [{ title: '익선동 저녁', note: '좁은 골목마다 불이 켜지는 시간.', date: '2026.05.11', hue: 350 }],
  이태원: [{ title: '낮술은 위험해', note: '해가 지기도 전에 얼굴이 빨개졌다.', date: '2026.04.19', hue: 300 }],
  건대입구: [{ title: '커먼그라운드', note: '컨테이너 사이를 천천히.', date: '2026.03.28', hue: 190 }],
  합정: [{ title: '망원 가는 길', note: '시장 닭강정을 사 들고 한강으로.', date: '2026.10.03', hue: 20 }],
  여의도: [{ title: '한강 피크닉', note: '돗자리 위에서 보낸 오후.', date: '2026.09.07', hue: 160 }],
  광화문: [{ title: '전시 보고 걷기', note: '서점에서 한 시간을 썼다.', date: '2026.11.02', hue: 45 }],
  판교: [{ title: '친구 회사 앞에서', note: '점심 시간에 잠깐 만난 날.', date: '2026.11.10', hue: 250 }],
}

const demoFull: Record<string, Memory[]> = Object.fromEntries(Object.entries(demoSeed).map(([st, ms]) => [st, ms.map((m, i) => ({ ...m, id: `${st}-${i}`, tags: i === 0 ? ['데이트', '주말'] : ['데이트'] }))]))
const demo: Record<string, Memory[]> = emptyMode ? {} : demoFull
type Station = { code: string; x: number; y: number; name: string; lines: string[]; visited: boolean; transfer: boolean }
const names = new Map(source.stations.map((s) => [s.stationCode, s.name]))
const lineInfo = new Map(source.lines.map((l) => [l.lineCode, { name: l.name, token: l.colorToken }]))
const tokenOf = (lineCode: string) => lineInfo.get(lineCode)?.token ?? 'line-default'
const NAME_TO_LABEL: Record<string, string> = { 'line-bundang': '수인분당', 'line-sinbundang': '신분당', 'line-gyeongui': '경의중앙', 'line-airport': '공항철도', 'line-gyeongchun': '경춘', 'line-seohae': '서해' }
const chipTokens = ['line-1', 'line-2', 'line-3', 'line-4', 'line-5', 'line-6', 'line-7', 'line-8', 'line-9', 'line-bundang', 'line-sinbundang', 'line-gyeongui', 'line-airport', 'line-gyeongchun', 'line-seohae']
const tokenLabel = (t: string) => (t.startsWith('line-') && /\d$/.test(t) ? t.slice(5) + '호선' : (NAME_TO_LABEL[t] ?? t))

const stations: Station[] = lineMap.stations.map((s) => {
  const name = names.get(s.stationCode) ?? ''
  const tokens = [...new Set((lineCodesByStationCode.get(s.stationCode) ?? []).map(tokenOf))]
  return { code: s.stationCode, x: s.x, y: s.y, name, lines: tokens, visited: name in demo, transfer: tokens.length > 1 }
})
const byName = new Map(stations.map((s) => [s.name, s]))
let visitedTokens = new Set(stations.filter((s) => s.visited).flatMap((s) => s.lines))
let visitedCount = stations.filter((s) => s.visited).length

const NS = 'http://www.w3.org/2000/svg'
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = '') => {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  if (html) e.innerHTML = html
  return e
}
const svg = (tag: string, attrs: Record<string, string> = {}) => {
  const e = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v)
  return e
}
const icon = {
  map: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
  me: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  search: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>',
}
const photo = (hue: number) => `background:linear-gradient(135deg,hsl(${hue} 45% 78%),hsl(${(hue + 30) % 360} 40% 62%))`

/* ───────── 뼈대 ───────── */
const root = document.getElementById('app')!
const app = el('div', 'app')
root.append(app)
const rail = el('aside', 'rail', '<div class="logo">동네<br>발자취</div>')
const main = el('div', 'screen')
const tabs = el('nav', 'tabs')
app.append(rail, main, tabs)

type Tab = 'map' | 'list' | 'me'
let tab: Tab = 'map'
const tabDefs: [Tab, string, string][] = [['map', '지도', icon.map], ['list', '기록', icon.list], ['me', '내 정보', icon.me]]
const fabBtn = (m = false) => { const b = el('button', m ? 'fab m' : 'fab', icon.plus); b.setAttribute('aria-label', '기록 남기기'); b.onclick = () => openCompose(selected?.name ?? ''); return b }
function mountTabs() {
  for (const host of [rail, tabs]) {
    host.querySelectorAll('.tab,.fab').forEach((n) => n.remove())
    app.querySelectorAll('.fab.m').forEach((n) => n.remove())
    const isRail = host === rail
    tabDefs.forEach(([id, label, ic], i) => {
      const b = el('button', 'tab', `${ic}<span>${label}</span>`)
      if (id === tab) b.setAttribute('aria-current', 'page')
      b.onclick = () => { tab = id; show() }
      if (!isRail && i === 1) host.append(b)
      else host.append(b)
    })
    if (isRail) host.append(fabBtn()); else app.append(fabBtn(true))
    if (isRail) { const f = rail.querySelector('.fab'); const second = rail.querySelectorAll('.tab')[0]; if (f && second) second.before(f) }
  }
}

/* ───────── 지도 ───────── */
const mapScreen = el('div', 'screen')
mapScreen.style.position = 'absolute'; mapScreen.style.inset = '0'
const mapEl = el('div', 'map')
const sv = svg('svg')
const world = svg('g')
sv.append(world)
const labels = el('div', 'labels')
mapEl.append(sv, labels)

const lineEls: { token: string; node: SVGElement }[] = []
for (const l of lineMap.lines) {
  const token = tokenOf(l.lineCode)
  const p = svg('polyline', { points: l.polyline.map((q) => q.join(',')).join(' '), class: 'ln' })
  p.style.color = `var(--${token})`
  world.append(p)
  lineEls.push({ token, node: p })
}
const stationEls = new Map<string, SVGElement>()
const sorted = [...stations].sort((a, b) => Number(a.visited) - Number(b.visited) || Number(a.transfer) - Number(b.transfer))
for (const s of sorted) {
  const c = svg('circle', { cx: String(s.x), cy: String(s.y) })
  world.append(c)
  stationEls.set(s.code, c)
}
const hitLayer = svg('g')
world.append(hitLayer)
for (const s of stations) {
  const h = svg('circle', { cx: String(s.x), cy: String(s.y), class: 'hit' })
  h.addEventListener('click', () => { if (!moved) select(s, true) })
  hitLayer.append(h)
}

let filter = ''
let selected: Station | null = null
function paint() {
  for (const { token, node } of lineEls) {
    const on = visitedTokens.has(token)
    const tidy = params.get('tidy') !== '0' && (token === 'line-2' || token === 'line-3')
    node.setAttribute('class', 'ln ' + (filter ? (token === filter ? 'hot' : 'dim') : tidy ? 'hot' : on ? 'on' : 'idle'))
    ;(node as SVGElement).style.stroke = !filter && !on && !(params.get('tidy') !== '0' && (token === 'line-2' || token === 'line-3')) ? '' : `var(--${token})`
  }
  for (const s of stations) {
    const n = stationEls.get(s.code)!
    const dim = filter !== '' && !s.lines.includes(filter)
    n.setAttribute('class', ['st', s.visited ? 'vis' : '', s.transfer ? 'tr' : '', dim ? 'dim' : '', selected?.code === s.code ? 'sel' : ''].join(' '))
  }
}

/* 뷰 변환: screen = world * k + (x, y) */
let view = { k: 0.3, x: 0, y: 0 }
let W = 360, H = 640, kMin = 0.1
const apply = () => {
  world.setAttribute('transform', `translate(${view.x} ${view.y}) scale(${view.k})`)
  sv.style.setProperty('--k', String(view.k))
  sv.classList.toggle('lo', view.k < 0.55)
  sv.classList.toggle('pins', view.k >= 0.9)
  labels.classList.toggle('pins', view.k >= 0.9)
  drawLabels()
}
function measure() {
  const r = mapEl.getBoundingClientRect()
  W = r.width; H = r.height
  kMin = Math.min(W / lineMap.viewBox.width, H / lineMap.viewBox.height) * 0.9
}
function zoomAt(cx: number, cy: number, factor: number) {
  const k = Math.min(10, Math.max(kMin, view.k * factor))
  const f = k / view.k
  view = { k, x: cx - (cx - view.x) * f, y: cy - (cy - view.y) * f }
  apply()
}
function fitTo(list: Station[], pad = 90, offsetBottom = 0) {
  const xs = list.map((s) => s.x), ys = list.map((s) => s.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const k = Math.min(10, Math.max(kMin, Math.min((W - pad * 0.8) / Math.max(40, x1 - x0), (H - offsetBottom - pad * 2.2) / Math.max(40, y1 - y0))))
  view = { k, x: W / 2 - ((x0 + x1) / 2) * k, y: (H - offsetBottom) / 2 + 40 - ((y0 + y1) / 2) * k }
  apply()
}
function flyTo(s: Station, k = 1.4) {
  const bottom = innerWidth >= 900 ? 0 : H * 0.34
  const kk = Math.max(view.k, k)
  view = { k: kk, x: (innerWidth >= 900 ? (W - 400) / 2 : W / 2) - s.x * kk, y: (H - bottom) / 2 + 20 - s.y * kk }
  apply()
}

/* 이름표: 화면 좌표에서 겹침을 피하며 우선순위대로 배치 */
function drawLabels() {
  const boxes: [number, number, number, number][] = []
  const out: string[] = []
  const margin = 10
  const rank = (s: Station) => (s === selected ? 0 : s.visited ? 1 : s.transfer ? 2 : 3)
  const lowestTier = view.k > 0.9 ? 3 : view.k > 0.45 || visitedCount === 0 ? 2 : 1
  const cands = stations.filter((s) => {
    if (filter && !s.lines.includes(filter)) return false
    const sx = s.x * view.k + view.x, sy = s.y * view.k + view.y
    if (sx < -40 || sx > W + 40 || sy < -20 || sy > H + 20) return false
    return rank(s) <= lowestTier
  }).sort((a, b) => rank(a) - rank(b))
  for (const s of cands) {
    const sx = s.x * view.k + view.x, sy = s.y * view.k + view.y
    const w = s.name.length * 11 + 8, h = 16
    const box: [number, number, number, number] = [sx + margin, sy - h / 2, sx + margin + w, sy + h / 2]
    if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue
    boxes.push(box)
    out.push(`<span class="lb ${s.visited ? 'v' : ''}" style="left:${sx}px;top:${sy}px">${s.name}</span>`)
  }
  if (view.k >= 0.9) {
    for (const s of stations) {
      if (!s.visited) continue
      const sx = s.x * view.k + view.x, sy = s.y * view.k + view.y
      if (sx < -30 || sx > W + 30 || sy < -30 || sy > H + 30) continue
      out.push(`<span class="pp" style="left:${sx}px;top:${sy}px;${photo(demo[s.name][0].hue)}"></span>`)
    }
  }
  labels.innerHTML = out.join('')
}

/* 제스처: 드래그 · 핀치 · 휠 */
const pointers = new Map<number, { x: number; y: number }>()
let moved = false, lastDist = 0
mapEl.addEventListener('pointerdown', (e) => { pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = false; lastDist = 0 })
mapEl.addEventListener('pointermove', (e) => {
  const p = pointers.get(e.pointerId); if (!p) return
  const r = mapEl.getBoundingClientRect()
  if (pointers.size === 1) {
    const dx = e.clientX - p.x, dy = e.clientY - p.y
    if (Math.abs(dx) + Math.abs(dy) > 2) moved = true
    view = { ...view, x: view.x + dx, y: view.y + dy }
    apply()
  } else if (pointers.size === 2) {
    moved = true
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const [a, b] = [...pointers.values()]
    const d = Math.hypot(a.x - b.x, a.y - b.y)
    if (lastDist) zoomAt((a.x + b.x) / 2 - r.left, (a.y + b.y) / 2 - r.top, d / lastDist)
    lastDist = d
  }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
})
const up = (e: PointerEvent) => { pointers.delete(e.pointerId); lastDist = 0; setTimeout(() => (moved = false), 0) }
mapEl.addEventListener('pointerup', up); mapEl.addEventListener('pointercancel', up)
mapEl.addEventListener('wheel', (e) => { e.preventDefault(); const r = mapEl.getBoundingClientRect(); zoomAt(e.clientX - r.left, e.clientY - r.top, e.deltaY < 0 ? 1.2 : 1 / 1.2) }, { passive: false })

/* 상단 오버레이 */
const top = el('div', 'top')
const bar = el('div', 'bar')
const search = el('label', 'search', `${icon.search}<input placeholder="역 이름 검색" aria-label="역 이름 검색">`)
const pct = ((visitedCount / stations.length) * 100).toFixed(1)
const pill = el('div', 'pill', `<b>${visitedCount}</b>곳<small>노선도 ${pct}%</small>`)
bar.append(search, pill)
const results = el('ul', 'results hidden')
const chips = el('div', 'chips')
const mkChip = (token: string, label: string) => {
  const b = el('button', 'chip', token ? `<i style="background:var(--${token})"></i>${label}` : label)
  b.setAttribute('aria-pressed', String(filter === token))
  b.onclick = () => { filter = filter === token ? '' : token; chipRefresh(); paint(); drawLabels() }
  return b
}
function chipRefresh() { chips.innerHTML = ''; chips.append(mkChip('', '전체')); for (const t of chipTokens) chips.append(mkChip(t, tokenLabel(t))); chips.firstElementChild?.setAttribute('aria-pressed', String(filter === '')) }
chipRefresh()
top.append(bar, results, chips)
const input = search.querySelector('input')!
input.addEventListener('input', () => {
  const q = input.value.trim()
  results.innerHTML = ''
  results.classList.toggle('hidden', !q)
  if (!q) return
  const seen = new Set<string>()
  stations.filter((s) => s.name.includes(q) && !seen.has(s.name) && seen.add(s.name)).slice(0, 5).forEach((s) => {
    const li = el('li'); const b = el('button', '', `<span>${s.name}</span><small>${s.lines.map(tokenLabel).join(' · ')}</small>`)
    b.onclick = () => { input.value = ''; results.classList.add('hidden'); select(s, true) }
    li.append(b); results.append(li)
  })
})

const zoom = el('div', 'zoom')
const zin = el('button', '', '+'); zin.setAttribute('aria-label', '확대'); zin.onclick = () => zoomAt(W / 2, H / 2, 1.5)
const zout = el('button', '', '−'); zout.setAttribute('aria-label', '축소'); zout.onclick = () => zoomAt(W / 2, H / 2, 1 / 1.5)
const zfit = el('button', '', '⌖'); zfit.setAttribute('aria-label', '내 발자취 보기'); zfit.onclick = () => fitTo(stations.filter((s) => (visitedCount ? s.visited : s.name === '시청')))
zoom.append(zfit, zin, zout)

/* 하단 시트 */
const sheet = el('div', 'sheet')
function select(s: Station | null, fly = false) {
  selected = s
  paint(); drawLabels()
  sheet.classList.toggle('open', !!s)
  app.classList.toggle('sel', !!s)
  start.classList.toggle('gone', !!s)
  zoom.classList.toggle('shift', !!s)
  if (!s) return
  if (fly) flyTo(s)
  const mems = demo[s.name] ?? []
  const lines = [...new Set(s.lines)].map((t) => `<span class="badge" style="background:var(--${t})">${tokenLabel(t)}</span>`).join('')
  const stampColor = `var(--${s.lines[0] ?? 'line-default'})`
  const stamp = `<div class="stamp ${mems.length ? '' : 'none'}" style="--c:${stampColor}"><b>${s.name.length > 4 ? s.name.slice(0, 4) : s.name}</b><small>${mems.length ? mems.length + '번 방문' : '미방문'}</small></div>`
  sheet.innerHTML = `<div class="grab"></div><div class="sh-head">${stamp}<div class="ttl"><h2>${s.name}</h2><div class="badges">${lines}</div></div><button class="x" aria-label="닫기">✕</button></div>` +
    (mems.length ? mems.map((m) => `<div class="mem" data-id="${m.id}" role="button" tabindex="0"><div class="ph" style="${photo(m.hue)}"></div><div><small>${m.date}</small><h3>${m.title}</h3><p>${m.note}</p></div></div>`).join('') : '<p class="empty">아직 이 역의 기록이 없어요.</p>') +
    `<button class="cta">${mems.length ? '이 역에 또 남기기' : '첫 발자취 남기기'}</button>`
  sheet.querySelector('.x')!.addEventListener('click', () => select(null))
  sheet.querySelectorAll<HTMLElement>('.mem[data-id]').forEach((n) => (n.onclick = () => openDetail(n.dataset.id ?? '')))
  sheet.querySelector('.cta')!.addEventListener('click', () => openCompose(s.name))
}
const start = el('div', 'start')
start.innerHTML = `<h3>어느 역에서 시작할까요?</h3><p>자주 가는 동네의 역을 골라 첫 발자취를 남겨보세요.</p><div class="sc"></div>`
for (const n of ['홍대입구', '성수', '강남', '서울', '잠실', '건대입구']) {
  const st = byName.get(n)
  if (!st) continue
  const b = el('button', '', n); b.onclick = () => select(st, true)
  start.querySelector('.sc')!.append(b)
}
if (visitedCount > 0) start.classList.add('hidden')
mapScreen.append(mapEl, top, zoom, start, sheet)

/* ───────── 기록 · 내 정보 ───────── */
const collect = () => Object.entries(demo).flatMap(([station, ms]) => ms.map((m) => ({ station, ...m }))).sort((a, b) => b.date.localeCompare(a.date))
let all = collect()
const listScreen = el('div', 'list')
let listMode: 'list' | 'grid' = 'list'
let listQuery = ''
const weekday = (d: string) => '일월화수목금토'[new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)).getDay()]
function renderList() {
  const q = listQuery.trim()
  const rows = all.filter((m) => !q || (m.station + m.title + m.note).includes(q))
  let body = ''
  if (!all.length) body = '<div class="blank"><b>아직 기록이 없어요</b><p>지도에서 역을 눌러 첫 발자취를 남겨보세요.</p></div>'
  else if (!rows.length) body = '<div class="blank"><b>찾는 기록이 없어요</b><p>다른 역 이름이나 단어로 검색해보세요.</p></div>'
  const months = [...new Set(rows.map((m) => m.date.slice(0, 7)))]
  for (const mo of months) {
    const items = rows.filter((m) => m.date.startsWith(mo))
    body += `<div class="month"><span>${mo.slice(0, 4)}년 ${+mo.slice(5)}월</span><small>${items.length}개</small></div>`
    if (listMode === 'grid') {
      body += '<div class="grid">' + items.map((m) => `<button class="gi" data-id="${m.id}" style="${photo(m.hue)}"><span>${m.station}</span></button>`).join('') + '</div>'
    } else {
      body += items.map((m) => {
        const tok = byName.get(m.station)?.lines[0] ?? 'line-default'
        return `<button class="it" data-id="${m.id}"><span class="dt"><b>${+m.date.slice(8)}</b><small>${weekday(m.date)}</small></span><span class="th" style="${photo(m.hue)}"></span><span class="tx"><small><i style="background:var(--${tok})"></i>${m.station}</small><strong>${m.title}</strong><em>${m.note}</em></span></button>`
      }).join('')
    }
  }
  const active = (m: string) => (listMode === m ? 'true' : 'false')
  listScreen.innerHTML = `<div class="lh"><h1>기록</h1><div class="seg" role="group" aria-label="보기 방식"><button data-m="list" aria-pressed="${active('list')}">목록</button><button data-m="grid" aria-pressed="${active('grid')}">사진</button></div></div>` +
    `<label class="search flat">${icon.search}<input id="lq" value="${listQuery}" placeholder="역, 제목, 내용 검색" aria-label="기록 검색"></label>` +
    `<p class="sub">${all.length}개의 기록 · ${visitedCount}개의 역</p>${body}`
  listScreen.querySelectorAll<HTMLButtonElement>('.seg button').forEach((b) => (b.onclick = () => { listMode = b.dataset.m as 'list' | 'grid'; renderList() }))
  listScreen.querySelectorAll<HTMLButtonElement>('[data-id]').forEach((b) => (b.onclick = () => openDetail(b.dataset.id ?? '')))
  const input = listScreen.querySelector<HTMLInputElement>('#lq')!
  input.oninput = () => { listQuery = input.value; const pos = input.selectionStart; renderList(); const n = listScreen.querySelector<HTMLInputElement>('#lq')!; n.focus(); n.setSelectionRange(pos, pos) }
}
renderList()
const meScreen = el('div', 'me', `<h1>내 정보</h1><div class="bigstat"><div><b>${all.length}</b><small>기록</small></div><div><b>${visitedCount}</b><small>다녀온 역</small></div><div><b>${pct}%</b><small>노선도</small></div></div><button class="row" id="theme"><span>화면 모드</span><span>시스템 설정</span></button><a class="row" href="?tidy=${params.get('tidy') === '0' ? '1' : '0'}"><span>노선도 비교 (정돈 ↔ 원본)</span><span>${params.get('tidy') === '0' ? '원본' : '정돈 시험'}</span></a><a class="row" href="?empty=${emptyMode ? '0' : '1'}"><span>첫 사용 화면 미리보기</span><span>${emptyMode ? '켜짐' : '꺼짐'}</span></a><div class="row"><span>백업·복원</span><span>›</span></div><div class="row"><span>맵 공유하기</span><span>›</span></div><div class="row"><span>맵 관리</span><span>내 발자취 ›</span></div>`)

const modes = ['시스템 설정', '라이트', '다크']
let mode = 0
meScreen.querySelector('#theme')!.addEventListener('click', (e) => {
  mode = (mode + 1) % 3
  document.documentElement.classList.toggle('dark', mode === 2)
  document.documentElement.classList.toggle('light', mode === 1)
  ;(e.currentTarget as HTMLElement).lastElementChild!.textContent = modes[mode]
})

/* 기록 작성 시트 */
function openCompose(station: string) {
  const c = el('div', 'compose')
  c.innerHTML = `<div class="panel"><div class="grab"></div><div class="sh-head"><h2>발자취 남기기</h2><button class="x" aria-label="닫기">✕</button></div>
  <label class="field">어느 역이었나요<input value="${station}" placeholder="역 이름"></label>
  <div class="photos"><div>＋</div><div></div><div></div><div></div></div>
  <label class="field">한 줄 기록<textarea rows="3" placeholder="그날의 기억을 적어보세요"></textarea></label>
  <div class="mood"><button aria-pressed="true">😊</button><button aria-pressed="false">😍</button><button aria-pressed="false">😌</button><button aria-pressed="false">😢</button></div>
  <button class="cta">저장</button></div>`
  c.addEventListener('click', (e) => { if (e.target === c || (e.target as HTMLElement).closest('.x') || (e.target as HTMLElement).closest('.cta')) c.remove() })
  document.body.append(c)
}

/* ───────── 기록 상세 · 수정 · 삭제 ───────── */
const moods = ['😊', '😍', '😆', '😌', '😢']
const layer = el('div', 'layer hidden')
document.body.append(layer)
const toastEl = el('div', 'toast hidden')
document.body.append(toastEl)
let toastTimer = 0
function toast(msg: string) {
  toastEl.textContent = msg
  toastEl.classList.remove('hidden')
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => toastEl.classList.add('hidden'), 2200)
}
function findMemory(id: string) {
  for (const [station, ms] of Object.entries(demo)) { const m = ms.find((x) => x.id === id); if (m) return { station, m } }
  return null
}
function syncVisited() {
  for (const s of stations) s.visited = (demo[s.name]?.length ?? 0) > 0
  visitedCount = stations.filter((s) => s.visited).length
  visitedTokens = new Set(stations.filter((s) => s.visited).flatMap((s) => s.lines))
  all = collect()
  pill.innerHTML = `<b>${visitedCount}</b>곳<small>노선도 ${((visitedCount / stations.length) * 100).toFixed(1)}%</small>`
  paint(); drawLabels(); renderList()
  if (selected) select(selected)
}
function confirmBox(title: string, body: string, ok: string, onOk: () => void, danger = false) {
  const d = el('div', 'dlg')
  d.innerHTML = `<div class="box" role="alertdialog" aria-label="${title}"><h3>${title}</h3><p>${body}</p><div class="btns"><button class="b0">취소</button><button class="b1 ${danger ? 'danger' : ''}">${ok}</button></div></div>`
  d.querySelector('.b0')!.addEventListener('click', () => d.remove())
  d.querySelector('.b1')!.addEventListener('click', () => { d.remove(); onOk() })
  d.addEventListener('click', (e) => { if (e.target === d) d.remove() })
  document.body.append(d)
}
const closeLayer = () => { layer.classList.add('hidden'); layer.innerHTML = '' }
const hues = (m: Memory) => (m.photoHues ??= [m.hue, (m.hue + 37) % 360, (m.hue + 74) % 360])

function openDetail(id: string) {
  const f = findMemory(id)
  if (!f) return closeLayer()
  const { station, m } = f
  const st = byName.get(station)
  const tok = st?.lines[0] ?? 'line-default'
  const ph = hues(m)
  layer.classList.remove('hidden')
  layer.innerHTML = `<div class="lp"><div class="lbar"><button class="x" id="back" aria-label="뒤로">←</button><span class="ltitle">기록</span><button class="txt" id="edit">수정</button><div class="mw"><button class="x" id="more" aria-label="더보기">⋯</button><div class="menu hidden"><button id="del">삭제</button></div></div></div>
  <div class="lbody"><div class="car">${ph.map((h) => `<div class="cp" style="${photo(h)}"></div>`).join('')}</div>${ph.length > 1 ? `<div class="cnt"><span id="ci">1</span> / ${ph.length}</div>` : ''}
  <div class="meta"><span class="stn"><i style="background:var(--${tok})"></i>${station}</span><span>${m.date}</span><span>${m.mood ?? '😊'}</span></div>
  <h1>${m.title}</h1><p class="note">${m.note}</p>${(m.tags ?? []).length ? `<div class="tags">${(m.tags ?? []).map((t) => `<span>#${t}</span>`).join('')}</div>` : ''}
  <button class="ghost" id="tomap">지도에서 보기</button></div></div>`
  const q = <T extends HTMLElement>(sel: string) => layer.querySelector<T>(sel)!
  q('#back').onclick = closeLayer
  q('#edit').onclick = () => openEditor(id)
  q('#more').onclick = () => q('.menu').classList.toggle('hidden')
  q('#del').onclick = () => { q('.menu').classList.add('hidden'); confirmBox('이 발자취를 삭제할까요?', '사진과 일기가 함께 삭제되고, 되돌릴 수 없어요.', '삭제', () => { demo[station] = demo[station].filter((x) => x.id !== id); if (!demo[station].length) delete demo[station]; closeLayer(); syncVisited(); toast('삭제했어요') }, true) }
  q('#tomap').onclick = () => { closeLayer(); tab = 'map'; show(); if (st) select(st, true) }
  const car = q('.car'); const ci = layer.querySelector<HTMLElement>('#ci')
  car.addEventListener('scroll', () => { if (ci) ci.textContent = String(Math.round(car.scrollLeft / car.clientWidth) + 1) })
}

function openEditor(id: string) {
  const f = findMemory(id)
  if (!f) return
  const { station, m } = f
  const draft = { station, title: m.title, note: m.note, date: m.date.replace(/\./g, '-'), mood: m.mood ?? '😊', tags: [...(m.tags ?? [])], photos: [...hues(m)] }
  const orig = JSON.stringify(draft)
  const dirty = () => JSON.stringify(draft) !== orig
  const names = [...new Set(stations.map((s) => s.name))]
  layer.classList.remove('hidden')
  const render = () => {
    layer.innerHTML = `<div class="lp"><div class="lbar"><button class="x" id="close" aria-label="닫기">✕</button><span class="ltitle">기록 수정</span><button class="save" id="save">저장</button></div>
    <div class="lbody form">
     <div class="fl">사진 <small>${draft.photos.length}장</small></div>
     <div class="ps">${draft.photos.map((h, i) => `<div class="pi" style="${photo(h)}">${i === 0 ? '<em>대표</em>' : ''}<button data-rm="${i}" aria-label="사진 삭제">✕</button></div>`).join('')}<button class="pa" id="padd" aria-label="사진 추가">＋</button></div>
     <label class="field">역<input id="st" list="stl" value="${draft.station}" autocomplete="off"><small class="err" id="sterr"></small></label><datalist id="stl">${names.map((n) => `<option value="${n}">`).join('')}</datalist>
     <label class="field">날짜<input id="dt" type="date" value="${draft.date}"></label>
     <label class="field"><span class="fl2">제목<small id="tc">${draft.title.length}/30</small></span><input id="ti" maxlength="30" value="${draft.title}" placeholder="한 줄로 이름 붙여보세요"></label>
     <label class="field"><span class="fl2">기록<small id="nc">${draft.note.length}/1000</small></span><textarea id="no" rows="6" maxlength="1000" placeholder="그날의 기억을 적어보세요">${draft.note}</textarea></label>
     <div class="field">기분<div class="mood">${moods.map((x) => `<button data-mood="${x}" aria-pressed="${x === draft.mood}">${x}</button>`).join('')}</div></div>
     <div class="field">태그<div class="tagrow">${draft.tags.map((t, i) => `<span class="tg">#${t}<button data-tg="${i}" aria-label="${t} 태그 삭제">✕</button></span>`).join('')}<input id="tgi" placeholder="태그 추가" maxlength="12"></div></div>
     <button class="dangerlink" id="del2">이 발자취 삭제</button>
    </div></div>`
    const q = <T extends HTMLElement>(sel: string) => layer.querySelector<T>(sel)!
    const saveBtn = q<HTMLButtonElement>('#save')
    const valid = () => !!draft.title.trim() && byName.has(draft.station) && !!draft.date
    const update = () => { saveBtn.disabled = !(dirty() && valid()); q('#sterr').textContent = byName.has(draft.station) ? '' : '목록에 있는 역 이름을 골라주세요' }
    update()
    q('#close').onclick = () => (dirty() ? confirmBox('수정한 내용이 사라져요', '저장하지 않고 나갈까요?', '나가기', () => openDetail(id), true) : openDetail(id))
    q<HTMLInputElement>('#st').oninput = (e) => { draft.station = (e.target as HTMLInputElement).value; update() }
    q<HTMLInputElement>('#dt').oninput = (e) => { draft.date = (e.target as HTMLInputElement).value; update() }
    q<HTMLInputElement>('#ti').oninput = (e) => { draft.title = (e.target as HTMLInputElement).value; q('#tc').textContent = `${draft.title.length}/30`; update() }
    q<HTMLTextAreaElement>('#no').oninput = (e) => { draft.note = (e.target as HTMLTextAreaElement).value; q('#nc').textContent = `${draft.note.length}/1000`; update() }
    layer.querySelectorAll<HTMLButtonElement>('[data-mood]').forEach((b) => (b.onclick = () => { draft.mood = b.dataset.mood ?? draft.mood; render() }))
    layer.querySelectorAll<HTMLButtonElement>('[data-rm]').forEach((b) => (b.onclick = () => { draft.photos.splice(+(b.dataset.rm ?? 0), 1); render() }))
    layer.querySelectorAll<HTMLButtonElement>('[data-tg]').forEach((b) => (b.onclick = () => { draft.tags.splice(+(b.dataset.tg ?? 0), 1); render() }))
    q('#padd').onclick = () => { draft.photos.push((draft.photos.length * 53 + 20) % 360); render() }
    q<HTMLInputElement>('#tgi').onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { const v = (e.target as HTMLInputElement).value.trim().replace(/^#/, ''); if (v && !draft.tags.includes(v) && draft.tags.length < 5) { draft.tags.push(v); render(); layer.querySelector<HTMLInputElement>('#tgi')!.focus() } } }
    q('#del2').onclick = () => confirmBox('이 발자취를 삭제할까요?', '사진과 일기가 함께 삭제되고, 되돌릴 수 없어요.', '삭제', () => { demo[station] = demo[station].filter((x) => x.id !== id); if (!demo[station].length) delete demo[station]; closeLayer(); syncVisited(); toast('삭제했어요') }, true)
    saveBtn.onclick = () => {
      if (saveBtn.disabled) return
      if (draft.station !== station) { demo[station] = demo[station].filter((x) => x.id !== id); if (!demo[station].length) delete demo[station]; (demo[draft.station] ??= []).push(m) }
      Object.assign(m, { title: draft.title.trim(), note: draft.note.trim(), date: draft.date.replace(/-/g, '.'), mood: draft.mood, tags: draft.tags, photoHues: draft.photos, hue: draft.photos[0] ?? m.hue })
      syncVisited(); openDetail(id); toast('저장했어요')
    }
  }
  render()
}

function show() {
  mountTabs()
  main.innerHTML = ''
  main.append(tab === 'map' ? mapScreen : tab === 'list' ? listScreen : meScreen)
  if (tab === 'map') { measure(); apply() }
}
addEventListener('resize', () => { measure(); apply() })
show()
paint()
fitTo(stations.filter((s) => (visitedCount ? s.visited : ['시청', '강남', '홍대입구', '성수', '잠실'].includes(s.name))), 90, visitedCount ? 0 : 150)
const q = new URLSearchParams(location.search).get('open')
if (q && byName.get(q)) select(byName.get(q)!, true)
