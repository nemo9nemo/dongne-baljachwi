// 시안용 노선도 정돈 생성기: 2호선(팔각 고리)·3호선(세로 관통 + 일산선)만 수평·수직·45°로 재배치한다.
// 나머지 노선은 정돈된 역 이동량을 보간(Franke-Little 가중 + 감쇠)해 자연스럽게 따라가게 한다.
// 실행: node design/tidy-layout.mjs  →  design/tidy-metro.json (원본 metro-seoul.json 은 건드리지 않는다)
import { readFileSync, writeFileSync } from 'node:fs'

const src = JSON.parse(readFileSync(new URL('../src/data/line-map/metro-seoul.json', import.meta.url), 'utf8'))
const old = new Map(src.stations.map((s) => [s.stationCode, s]))
const line = (id) => src.lines.find((l) => l.id === id)
const r1 = (n) => Math.round(n * 10) / 10
const S2 = Math.SQRT1_2

/* ── 2호선: 팔각 고리 ───────────────────────────────────── */
const loop = line('L-S1102')
const N = loop.stationCodes.length // 43
const cx = 1385, cy = 1180, a = 540, b = 400, c = 160
const V = [
  [cx, cy - b], [cx + a - c, cy - b], [cx + a, cy - b + c], [cx + a, cy + b - c], [cx + a - c, cy + b],
  [cx - (a - c), cy + b], [cx - a, cy + b - c], [cx - a, cy - b + c], [cx - (a - c), cy - b], [cx, cy - b],
]
const seg = V.slice(1).map((p, i) => Math.hypot(p[0] - V[i][0], p[1] - V[i][1]))
const P = seg.reduce((x, y) => x + y, 0)
const lam = P / N
const at = (u) => {
  u = ((u % P) + P) % P
  for (let i = 0; i < seg.length; i++) {
    if (u <= seg[i]) { const t = u / seg[i]; return [V[i][0] + (V[i + 1][0] - V[i][0]) * t, V[i][1] + (V[i + 1][1] - V[i][1]) * t] }
    u -= seg[i]
  }
  return V[0]
}
// 시청이 정북에서 1.25칸 왼쪽에 오도록 시작 위상을 잡으면 을지로3가(위)와 교대(아래)가 같은 x에 놓여 3호선이 곧은 세로선이 된다.
const phase = -1.25
const pos = new Map()
loop.stationCodes.forEach((code, i) => pos.set(code, at((i + phase) * lam)))

/* ── 3호선 + 일산선 ─────────────────────────────────────── */
const l3 = line('L-I1103'), il = line('L-I4106')
const x3 = pos.get(l3.stationCodes[22])[0]
const yTop = cy - b, yBot = cy + b
const ds = (yBot - yTop) / 10
for (let k = 1; k <= 9; k++) pos.set(l3.stationCodes[22 - k], [x3, yTop + ds * k])
const g = 60, h = 44
const exit = [x3 + (g * S2), yBot + g * S2] // 교대 다음: 남동 대각선
pos.set(l3.stationCodes[11], exit)
const yang = [x3 + 2 * g * S2, yBot + 2 * g * S2]
pos.set(l3.stationCodes[10], yang)
for (let idx = 9; idx >= 3; idx--) pos.set(l3.stationCodes[idx], [yang[0] + g * (10 - idx), yang[1]])
const suseo = pos.get(l3.stationCodes[3])
for (let k = 1; k <= 3; k++) pos.set(l3.stationCodes[3 - k], [suseo[0] + g * S2 * k, suseo[1] - g * S2 * k])
for (let k = 1; k <= 3; k++) pos.set(l3.stationCodes[22 + k], [x3, yTop - h * k])
const gyeong = pos.get(l3.stationCodes[25])
for (let k = 1; k <= 5; k++) pos.set(l3.stationCodes[25 + k], [gyeong[0] - h * S2 * k, gyeong[1] - h * S2 * k])
const bul = pos.get(l3.stationCodes[30])
for (let k = 1; k <= 3; k++) pos.set(l3.stationCodes[30 + k], [bul[0] - h * k, bul[1]])
const jic = pos.get(l3.stationCodes[33])
for (let k = 1; k <= 3; k++) pos.set(il.stationCodes[k], [jic[0] - h * k, jic[1]])
const w3 = pos.get(il.stationCodes[3])
for (let k = 1; k <= 4; k++) pos.set(il.stationCodes[3 + k], [w3[0] - h * S2 * k, w3[1] - h * S2 * k])
const w7 = pos.get(il.stationCodes[7])
for (let k = 1; k <= 3; k++) pos.set(il.stationCodes[7 + k], [w7[0] - h * k, w7[1]])
pos.set(il.stationCodes[0], jic)

const P3 = (i) => pos.get(l3.stationCodes[i])
const tidyLines = {
  'L-S1102': V.map((p) => [...p]),
  'L-I1103': [P3(0), P3(3), P3(10), P3(12), P3(25), P3(30), P3(33)],
  'L-I4106': [pos.get(il.stationCodes[0]), pos.get(il.stationCodes[3]), pos.get(il.stationCodes[7]), pos.get(il.stationCodes[10])],
}

/* ── 나머지는 이동량 보간 ───────────────────────────────── */
const ctrl = [...pos].map(([code, [x, y]]) => { const o = old.get(code); return { x: o.x, y: o.y, dx: x - o.x, dy: y - o.y } })
const R = 650
function warp([x, y]) {
  let sw = 0, sx = 0, sy = 0, dmin = Infinity
  for (const k of ctrl) {
    const d = Math.hypot(x - k.x, y - k.y)
    if (d < 1e-6) return [x + k.dx, y + k.dy]
    if (d >= R) continue
    dmin = Math.min(dmin, d)
    const w = ((R - d) / (R * d)) ** 2
    sw += w; sx += w * k.dx; sy += w * k.dy
  }
  if (!sw) return [x, y]
  const t = 1 - dmin / R
  const f = t * t * (3 - 2 * t)
  return [x + (sx / sw) * f, y + (sy / sw) * f]
}

const lines = src.lines.map((l) => ({ ...l, polyline: (tidyLines[l.id] ?? l.polyline.map(warp)).map(([x, y]) => [r1(x), r1(y)]) }))
const stations = src.stations.map((s) => {
  const [x, y] = pos.get(s.stationCode) ?? warp([s.x, s.y])
  return { ...s, x: r1(x), y: r1(y) }
})
const bounds = (xs) => [Math.min(...xs), Math.max(...xs)]
const out = { ...src, revision: 'proposal-tidy-2-3', lines, stations }
writeFileSync(new URL('./tidy-metro.json', import.meta.url), JSON.stringify(out))
console.log('loop λ=%s P=%s', r1(lam), r1(P), 'x3=', r1(x3), 'x', bounds(stations.map((s) => s.x)), 'y', bounds(stations.map((s) => s.y)))
