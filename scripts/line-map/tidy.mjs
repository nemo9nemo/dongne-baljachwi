/**
 * 노선도 도식 정돈 단계 (docs/specs/15, docs/UI-REDESIGN-PLAN-2026-12-21.md 2단계).
 *
 * 지리 좌표를 그대로 쓰면 33개 노선이 엉켜 읽히지 않는다. 가장 많이 쓰는 2호선·3호선(+일산선)을
 * 실제 지하철 노선도처럼 수평·수직·45°로 다시 놓고, 나머지 역은 정돈된 역들의 이동량을 따라가게 한다.
 * 노선별 구간 설계가 필요한 나머지 노선의 정돈은 별도 트랙이다(계획 7단계).
 *
 * 입력은 build-line-map.mjs가 만든 지리 기반 좌표이고, 출력은 역별 새 좌표와 2호선 고리의 꺾임점이다.
 * 폴리라인 조립과 반올림은 호출자가 한다 — 꺾임점이 역 좌표와 같은 평행이동·반올림을 받아야 하기 때문이다.
 */

const S2 = Math.SQRT1_2

/** 설계 상수. 값을 바꾸면 도식이 달라지므로 build 산출물 재생성이 필요하다. */
export const TIDY = {
  // 2호선 팔각 고리: 중심, 반폭, 반높이, 모서리 사선 길이
  loop: { cx: 1385, cy: 1180, a: 540, b: 400, c: 160 },
  // 시청이 정북에서 1.25칸 왼쪽에 오도록 잡으면 을지로3가(위)와 교대(아래)가 같은 x에 놓여 3호선이 곧은 세로선이 된다.
  loopPhase: -1.25,
  // 3호선 간격: 남쪽·일반 구간 역 간격 / 북쪽 구간 역 간격
  gap: 60,
  northGap: 44,
  // 정돈하지 않은 역이 따라가는 범위(도식 단위)
  warpRadius: 650,
}

/** 정돈 대상 노선 id. 순서·이름이 소스와 어긋나면 조용히 틀린 도식이 나오지 않도록 아래에서 검사한다. */
export const TIDY_ROUTES = ['L-S1102', 'L-I1103', 'L-I4106']

/**
 * @typedef {[number, number]} Point
 * @param {{ stationCode: string, x: number, y: number }[]} stations 지리 기반 좌표(정돈 전)
 * @param {(routeId: string) => string[]} codesOf 경로 id → 운행 순서의 역 코드
 * @param {(code: string) => string} nameOf 역 코드 → 역명(소스 변경 감지용)
 * @returns {{ positions: Map<string, Point>, corners: Map<string, Map<string, Point[]>> }}
 *   positions: 모든 역의 새 좌표(반올림 전), corners: 경로 id → (이 역 다음에 끼울 꺾임점들)
 */
export function tidyLayout(stations, codesOf, nameOf) {
  const old = new Map(stations.map(s => [s.stationCode, s]))
  /** @template T @param {T[]} list @param {number} i @returns {T} */
  const nth = (list, i) => { const v = list[i]; if (v === undefined) throw new Error(`정돈 입력 범위 밖: ${i}`); return v }
  const loop = codesOf('L-S1102'), l3 = codesOf('L-I1103'), il = codesOf('L-I4106')
  /** @param {string[]} codes @param {number} index @param {string} name */
  const expect = (codes, index, name) => {
    if (nameOf(nth(codes, index)) !== name) throw new Error(`정돈 기준 역이 달라졌습니다: ${index}번째가 ${name}이어야 하는데 ${nameOf(nth(codes, index))}`)
  }
  expect(loop, 0, '시청'); expect(l3, 12, '교대'); expect(l3, 22, '을지로3가')
  expect(l3, 33, '지축'); expect(il, 0, '지축'); expect(il, 10, '대화역')
  if (loop.length !== 43 || l3.length !== 34 || il.length !== 11) throw new Error('2·3호선·일산선 역 수가 설계와 다릅니다.')

  /** @type {Map<string, Point>} */
  const pos = new Map()
  /** @param {string} code @returns {Point} */
  const get = code => { const p = pos.get(code); if (!p) throw new Error(`정돈 좌표 없음: ${code}`); return p }

  /* ── 2호선: 팔각 고리 ─────────────────────────────── */
  const { cx, cy, a, b, c } = TIDY.loop
  /** @type {Point[]} 정북에서 시계 방향으로 한 바퀴 */
  const V = [
    [cx, cy - b], [cx + a - c, cy - b], [cx + a, cy - b + c], [cx + a, cy + b - c], [cx + a - c, cy + b],
    [cx - (a - c), cy + b], [cx - a, cy + b - c], [cx - a, cy - b + c], [cx - (a - c), cy - b], [cx, cy - b],
  ]
  const seg = V.slice(1).map((p, i) => Math.hypot(p[0] - V[i][0], p[1] - V[i][1]))
  const P = seg.reduce((x, y) => x + y, 0)
  const lam = P / loop.length
  /** @param {number} u 정북부터의 호 길이 @returns {Point} */
  const at = u => {
    u = ((u % P) + P) % P
    for (let i = 0; i < seg.length; i++) {
      if (u <= seg[i]) { const t = u / seg[i]; return [V[i][0] + (V[i + 1][0] - V[i][0]) * t, V[i][1] + (V[i + 1][1] - V[i][1]) * t] }
      u -= seg[i]
    }
    return nth(V, 0)
  }
  loop.forEach((code, i) => pos.set(code, at((i + TIDY.loopPhase) * lam)))

  // 꺾임점(모서리)은 역이 아니므로 폴리라인에 따로 끼워야 한다. 역 간격보다 모서리 간 거리가 길어 한 구간에 많아야 하나다.
  /** @type {Map<string, Point[]>} */
  const loopCorners = new Map()
  let arc = 0
  for (let k = 1; k < V.length - 1; k++) {
    arc += seg[k - 1]
    const t = arc / lam - TIDY.loopPhase
    const index = ((Math.floor(t) % loop.length) + loop.length) % loop.length
    // 모서리가 역과 사실상 같은 자리면 그 역이 꺾임점이므로 끼우지 않는다.
    const near = get(nth(loop, index)), corner = nth(V, k)
    if (Math.hypot(corner[0] - near[0], corner[1] - near[1]) < 0.3) continue
    const list = loopCorners.get(nth(loop, index)) ?? []
    list.push([corner[0], corner[1]])
    loopCorners.set(nth(loop, index), list)
  }

  /* ── 3호선 + 일산선 ───────────────────────────────── */
  const { gap: g, northGap: h } = TIDY
  const x3 = get(nth(l3, 22))[0]
  const yTop = cy - b, yBot = cy + b
  // 교대(고리 아래)에서 을지로3가(고리 위)까지 곧은 세로선, 사이 9역은 같은 간격
  const ds = (yBot - yTop) / 10
  for (let k = 1; k <= 9; k++) pos.set(nth(l3, 22 - k), [x3, yTop + ds * k])
  // 남쪽: 교대 다음 남동 사선 → 수평(동쪽) → 수서 이후 북동 사선으로 오금
  pos.set(nth(l3, 11), [x3 + g * S2, yBot + g * S2])
  /** @type {Point} */
  const yang = [x3 + 2 * g * S2, yBot + 2 * g * S2]
  pos.set(nth(l3, 10), yang)
  for (let idx = 9; idx >= 3; idx--) pos.set(nth(l3, idx), [yang[0] + g * (10 - idx), yang[1]])
  const suseo = get(nth(l3, 3))
  for (let k = 1; k <= 3; k++) pos.set(nth(l3, 3 - k), [suseo[0] + g * S2 * k, suseo[1] - g * S2 * k])
  // 북쪽: 세로 3역 → 북서 사선 5역 → 서쪽 수평(지축까지)
  for (let k = 1; k <= 3; k++) pos.set(nth(l3, 22 + k), [x3, yTop - h * k])
  const gyeong = get(nth(l3, 25))
  for (let k = 1; k <= 5; k++) pos.set(nth(l3, 25 + k), [gyeong[0] - h * S2 * k, gyeong[1] - h * S2 * k])
  const bul = get(nth(l3, 30))
  for (let k = 1; k <= 3; k++) pos.set(nth(l3, 30 + k), [bul[0] - h * k, bul[1]])
  // 일산선: 지축에서 서쪽 수평 → 북서 사선 → 서쪽 수평으로 대화
  const jic = get(nth(l3, 33))
  for (let k = 1; k <= 3; k++) pos.set(nth(il, k), [jic[0] - h * k, jic[1]])
  const w3 = get(nth(il, 3))
  for (let k = 1; k <= 4; k++) pos.set(nth(il, 3 + k), [w3[0] - h * S2 * k, w3[1] - h * S2 * k])
  const w7 = get(nth(il, 7))
  for (let k = 1; k <= 3; k++) pos.set(nth(il, 7 + k), [w7[0] - h * k, w7[1]])

  /* ── 나머지는 이동량 보간 ─────────────────────────── */
  // Franke-Little 가중으로 가까운 정돈 역의 이동량을 따르게 하고, 반경 끝에서 부드럽게 0이 되도록 감쇠한다.
  const ctrl = [...pos].map(([code, [x, y]]) => { const o = old.get(code); if (!o) throw new Error(`원본 좌표 없음: ${code}`); return { x: o.x, y: o.y, dx: x - o.x, dy: y - o.y } })
  const R = TIDY.warpRadius
  /** @param {Point} p @returns {Point} */
  const warp = ([x, y]) => {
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
  for (const s of stations) if (!pos.has(s.stationCode)) pos.set(s.stationCode, warp([s.x, s.y]))

  return { positions: pos, corners: new Map([['L-S1102', loopCorners]]) }
}
