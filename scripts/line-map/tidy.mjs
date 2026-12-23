/**
 * 노선도 도식 정돈 단계 (docs/specs/15 §3.4, docs/UI-REDESIGN-PLAN-2026-12-21.md 2·7단계).
 *
 * 지리 좌표를 그대로 쓰면 33개 노선이 엉켜 읽히지 않는다. 수도권 1~9호선(지선·직결 연장 포함)을
 * 실제 지하철 노선도처럼 수평·수직·45°의 긴 직선으로 다시 놓고, 나머지 광역·경전철 역은
 * 정돈된 역들의 이동량을 따라가게 한다.
 *
 * 배치 방식: 기준 역(환승역·꺾이는 역)의 좌표를 먼저 정하고 `run()`으로 그 사이 역을 같은 간격으로
 * 채운다. 한 구간의 꺾임점은 역이 아니므로 폴리라인에 따로 끼운다. 환승역은 먼저 놓은 노선의 좌표를
 * 그대로 써서 모든 노선이 한 점을 공유한다. 좌표는 2호선 고리를 기준으로 한 절대 도식 단위다.
 *
 * 입력은 build-line-map.mjs가 만든 지리 기반 좌표이고, 출력은 역별 새 좌표와 경로별 꺾임점이다.
 * 폴리라인 조립과 반올림은 호출자가 한다 — 꺾임점이 역 좌표와 같은 평행이동·반올림을 받아야 하기 때문이다.
 */

const S2 = Math.SQRT1_2

/** 설계 상수. 값을 바꾸면 도식이 달라지므로 build 산출물 재생성이 필요하다. */
export const TIDY = {
  // 2호선 팔각 고리: 중심, 반폭, 반높이, 모서리 사선 길이
  loop: { cx: 1385, cy: 1180, a: 540, b: 400, c: 160 },
  // 시청이 정북에서 1.25칸 왼쪽에 오도록 잡으면 을지로3가(위)와 교대(아래)가 같은 x에 놓여 3호선이 곧은 세로선이 된다.
  loopPhase: -1.25,
  // 3호선 남쪽 구간 역 간격 / 3호선 북쪽·일산선·6호선 응암 순환 역 간격.
  // 북쪽 간격은 응암 순환(6역)이 3호선 불광·연신내 사이에 들어가야 해서 이름표가 겹치지 않을 만큼 잡는다.
  gap: 60,
  northGap: 52,
  // 7호선 세로축(군자~노원)의 x와 5호선 왕십리~군자 사선의 위치(x − y).
  // 성수지선 사선과 5호선 사선이 평행하게 붙지 않을 만큼 떨어뜨린 값이다.
  line7X: 2050,
  line5Diagonal: 1110,
  // 교외 구간 역 간격. 도심(2호선 역 간격 ≈ 79)보다 좁게 잡아 도식이 지나치게 커지지 않게 한다.
  suburb: 44,
  far: 36,
  // 정돈하지 않은 역이 따라가는 범위(도식 단위)
  warpRadius: 650,
  // 보간된 역끼리, 또는 보간된 역과 정돈된 역이 이보다 가까우면 보간된 역을 밀어낸다(build의 겹침 해소와 같은 값).
  minGap: 22,
}

/**
 * 정돈 대상 경로 id와 설계 당시 역 수. 소스 노선이 바뀌면 조용히 틀린 도식이 나오지 않도록 검사한다.
 * 경로 id는 build-line-map.mjs가 분기를 나눈 결과(`노선코드-순번`)다.
 */
export const TIDY_ROUTES = {
  'L-S1102': 43, 'L-S1121-0': 5, 'L-S1122-0': 5, // 2호선 순환·성수지선·신정지선
  'L-I1103': 34, 'L-I4106': 11, // 3호선·일산선
  'L-I1104-0': 26, 'L-I4103-0': 23, 'L-I4104-0': 4, // 4호선·안산과천선·진접선
  'L-I4101-0': 42, 'L-I4101-1': 2, 'L-I4101-2': 2, 'L-I4102-0': 25, 'L-I1101-0': 21, // 1호선(경부·광명·서동탄·경원·경인)
  'L-S1105-0': 49, 'L-S1105-1': 8, // 5호선 본선(하남)·마천 갈래
  'L-S1106-0': 34, 'L-S1106-1': 6, // 6호선·응암 순환
  'L-S1107': 54,
  'L-S1108': 22, 'L-S4108-0': 3, // 8호선·별내선
  'L-S1109': 38,
  // 외곽 노선(12-23): 인천 1·2호선, 수인분당선 인천~수원, 서해선, 김포골드라인, 에버라인, 경춘선
  'L-S2801': 33, 'L-S2802': 27, 'L-S28M1': 6, 'L-I28K1-0': 27, 'L-I41WS': 21, 'L-L41G1': 10, 'L-L41E1': 15, 'L-I41K2': 20,
  // 남은 경전철·광역 노선(12-23): 신림선, 경강선
  'L-L11SL': 11, 'L-I41K5': 12,
}

/**
 * @typedef {[number, number]} Point
 * @param {{ stationCode: string, x: number, y: number }[]} stations 지리 기반 좌표(정돈 전)
 * @param {(routeId: string) => string[]} codesOf 경로 id → 운행 순서의 역 코드
 * @param {(code: string) => string} nameOf 역 코드 → 역명(소스 변경 감지용)
 * @param {{ id: string, closed: boolean }[]} routes 모든 경로(정돈하지 않은 노선의 꺾는 순서를 고를 때 쓴다)
 * @returns {{ positions: Map<string, Point>, corners: Map<string, Map<string, Point[]>> }}
 *   positions: 모든 역의 새 좌표(반올림 전), corners: 경로 id → (이 역 다음에 끼울 꺾임점들)
 */
export function tidyLayout(stations, codesOf, nameOf, routes) {
  const old = new Map(stations.map(s => [s.stationCode, s]))
  const byName = new Map(stations.map(s => [nameOf(s.stationCode), s.stationCode]))
  /** @template T @param {T[]} list @param {number} i @returns {T} */
  const nth = (list, i) => { const v = list[i]; if (v === undefined) throw new Error(`정돈 입력 범위 밖: ${i}`); return v }
  /** @param {string} name */
  const code = name => { const c = byName.get(name); if (!c) throw new Error(`정돈 기준 역이 소스에 없습니다: ${name}`); return c }
  for (const [id, count] of Object.entries(TIDY_ROUTES)) {
    if (codesOf(id).length !== count) throw new Error(`정돈 대상 ${id}의 역 수가 설계(${count})와 다릅니다: ${codesOf(id).length}`)
  }

  /** @type {Map<string, Point>} */
  const pos = new Map()
  /** @param {string} name @returns {Point} */
  const at = name => { const p = pos.get(code(name)); if (!p) throw new Error(`아직 배치하지 않은 역: ${name}`); return p }
  /** @param {string} name @param {Point} p */
  const place = (name, p) => {
    const prev = pos.get(code(name))
    if (prev && Math.hypot(prev[0] - p[0], prev[1] - p[1]) > .01) throw new Error(`환승역 좌표가 노선마다 다릅니다: ${name}`)
    pos.set(code(name), p)
  }
  /** @type {Map<string, Map<string, Point[]>>} */
  const corners = new Map()
  /** @type {Set<string>} 정돈된 구간(경로 id + 인접 역 쌍). 빠진 구간이 기본 연결로 새지 않게 끝에서 검사한다. */
  const covered = new Set()
  /** @param {string} routeId @param {string} before @param {Point} p */
  const addCorner = (routeId, before, p) => {
    const byStation = corners.get(routeId) ?? new Map()
    corners.set(routeId, byStation)
    byStation.set(before, [...(byStation.get(before) ?? []), p])
  }

  /**
   * 경로 위 두 기준 역 사이의 역을 [from, ...bends, to] 폴리라인 위에 같은 간격으로 놓는다.
   * 모든 다리는 수평·수직·45°여야 하고, 사이 역은 아직 놓이지 않았어야 한다(환승역이면 기준 역으로 써야 한다).
   * @param {string} routeId @param {string} from @param {string} to @param {...Point} bends
   */
  function run(routeId, from, to, ...bends) {
    const codes = codesOf(routeId)
    const i = codes.indexOf(code(from)), j = codes.indexOf(code(to))
    if (i < 0 || j < 0 || i === j) throw new Error(`${routeId}에 ${from}~${to} 구간이 없습니다.`)
    /** @type {Point[]} */
    const legs = [at(from), ...bends, at(to)]
    const lengths = legs.slice(1).map((p, k) => {
      const q = nth(legs, k), dx = Math.abs(p[0] - q[0]), dy = Math.abs(p[1] - q[1])
      if (dx > .01 && dy > .01 && Math.abs(dx - dy) > .01) throw new Error(`${routeId} ${from}~${to}의 ${k + 1}번째 다리가 8방향이 아닙니다.`)
      return Math.hypot(dx, dy)
    })
    const total = lengths.reduce((x, y) => x + y, 0)
    const sign = Math.sign(j - i), n = Math.abs(j - i), step = total / n
    /** @param {number} s @returns {Point} */
    const pointAt = s => {
      for (let k = 0; k < lengths.length; k++) {
        const len = nth(lengths, k), a = nth(legs, k), b = nth(legs, k + 1)
        if (s <= len + 1e-9) { const t = len ? s / len : 0; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t] }
        s -= len
      }
      return nth(legs, legs.length - 1)
    }
    for (let k = 1; k < n; k++) {
      const c = nth(codes, i + sign * k)
      if (pos.has(c)) throw new Error(`${routeId} ${from}~${to} 사이의 ${nameOf(c)}은 이미 배치된 역입니다. 기준 역으로 나눠야 합니다.`)
      pos.set(c, pointAt(step * k))
    }
    for (let k = 0; k < n; k++) {
      const a = nth(codes, i + sign * k), b = nth(codes, i + sign * (k + 1))
      covered.add(`${routeId}|${sign > 0 ? a : b}|${sign > 0 ? b : a}`)
    }
    // 꺾임점이 놓인 역 사이에서, 운행 순서상 앞 역 다음에 끼운다. 역과 사실상 같은 자리면 그 역이 꺾이는 점이다.
    /** @type {{ before: string, p: Point }[]} */
    const found = []
    let acc = 0
    bends.forEach((p, b) => {
      acc += nth(lengths, b)
      const t = acc / step
      if (Math.abs(t - Math.round(t)) * step < .3) return
      const k = Math.floor(t)
      found.push({ before: nth(codes, sign > 0 ? i + k : i - k - 1), p })
    })
    if (sign < 0) found.reverse()
    for (const f of found) addCorner(routeId, f.before, f.p)
  }

  /**
   * 다른 노선이 이미 정돈한 같은 선로를 함께 쓰는 구간(예: 서해선 일산~대곡은 경의선 위). 역은 모두 놓여 있어야 하고,
   * 역 사이 꺾임은 미리 addCorner로 같은 점을 넣어 둔다. 좌표를 새로 정하지 않고 구간을 정돈된 것으로 표시만 한다.
   * @param {string} routeId @param {string} from @param {string} to
   */
  function trace(routeId, from, to) {
    const codes = codesOf(routeId)
    const i = codes.indexOf(code(from)), j = codes.indexOf(code(to))
    if (i < 0 || j < 0 || i === j) throw new Error(`${routeId}에 ${from}~${to} 구간이 없습니다.`)
    const sign = Math.sign(j - i)
    for (let k = i; k !== j; k += sign) {
      const a = nth(codes, k), b = nth(codes, k + sign)
      const p = pos.get(a), q = pos.get(b)
      if (!p || !q) throw new Error(`${routeId} ${from}~${to}에 아직 배치하지 않은 역이 있습니다.`)
      const before = sign > 0 ? a : b, bends = corners.get(routeId)?.get(before) ?? []
      const legs = sign > 0 ? [p, ...bends, q] : [q, ...bends, p]
      for (let m = 1; m < legs.length; m++) {
        const dx = Math.abs(nth(legs, m)[0] - nth(legs, m - 1)[0]), dy = Math.abs(nth(legs, m)[1] - nth(legs, m - 1)[1])
        if (dx > .01 && dy > .01 && Math.abs(dx - dy) > .01) throw new Error(`${routeId} ${nameOf(a)}~${nameOf(b)}가 8방향이 아닙니다.`)
      }
      covered.add(`${routeId}|${before}|${sign > 0 ? b : a}`)
    }
  }

  /* ── 2호선: 팔각 고리 ─────────────────────────────── */
  const loop = codesOf('L-S1102')
  if (nameOf(nth(loop, 0)) !== '시청') throw new Error('2호선 순환 경로는 시청에서 시작해야 합니다.')
  const { cx, cy, a, b, c } = TIDY.loop
  /** @type {Point[]} 정북에서 시계 방향으로 한 바퀴 */
  const V = [
    [cx, cy - b], [cx + a - c, cy - b], [cx + a, cy - b + c], [cx + a, cy + b - c], [cx + a - c, cy + b],
    [cx - (a - c), cy + b], [cx - a, cy + b - c], [cx - a, cy - b + c], [cx - (a - c), cy - b], [cx, cy - b],
  ]
  const seg = V.slice(1).map((p, i) => Math.hypot(p[0] - nth(V, i)[0], p[1] - nth(V, i)[1]))
  const perimeter = seg.reduce((x, y) => x + y, 0)
  const lam = perimeter / loop.length
  /** @param {number} u 정북부터의 호 길이 @returns {Point} */
  const onLoop = u => {
    u = ((u % perimeter) + perimeter) % perimeter
    for (let i = 0; i < seg.length; i++) {
      const len = nth(seg, i), p = nth(V, i), q = nth(V, i + 1)
      if (u <= len) { const t = u / len; return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t] }
      u -= len
    }
    return nth(V, 0)
  }
  loop.forEach((c, i) => pos.set(c, onLoop((i + TIDY.loopPhase) * lam)))
  loop.forEach((c, i) => covered.add(`L-S1102|${c}|${nth(loop, (i + 1) % loop.length)}`))
  let arc = 0
  for (let k = 1; k < V.length - 1; k++) {
    arc += nth(seg, k - 1)
    const t = arc / lam - TIDY.loopPhase
    const index = ((Math.floor(t) % loop.length) + loop.length) % loop.length
    const near = pos.get(nth(loop, index)), corner = nth(V, k)
    if (near && Math.hypot(corner[0] - near[0], corner[1] - near[1]) < .3) continue
    addCorner('L-S1102', nth(loop, index), [corner[0], corner[1]])
  }

  // 도심 격자: 2호선 북변의 역 x(시청 = 0)와 북변에서 역 간격(lam)만큼씩 떨어진 행.
  // 1·4·5·6호선의 도심 기준 역을 이 격자에 맞추면 서로 수평·수직·45°로 이어진다.
  const yTop = cy - b, yBot = cy + b
  /** @param {number} k */ const X = k => at('시청')[0] + k * lam
  /** @param {number} j */ const Y = j => yTop + j * lam
  const { gap: g, northGap: h, suburb, far } = TIDY

  /* ── 3호선 + 일산선 ───────────────────────────────── */
  // 교대(고리 아래)에서 을지로3가(고리 위)까지 곧은 세로선. 충무로는 4호선 서울~충무로 수평선이 놓일 Y(1)에 둔다.
  const x3 = at('을지로3가')[0]
  if (Math.abs(at('교대')[0] - x3) > .01) throw new Error('교대와 을지로3가가 같은 세로선에 있지 않습니다.')
  place('충무로', [x3, Y(1)])
  run('L-I1103', '을지로3가', '충무로')
  run('L-I1103', '충무로', '교대')
  // 남쪽: 교대 다음 남동 사선 → 수평(동쪽) → 수서 이후 북동 사선으로 오금
  place('양재', [x3 + 2 * g * S2, yBot + 2 * g * S2])
  run('L-I1103', '교대', '양재')
  place('수서', [at('양재')[0] + 7 * g, at('양재')[1]])
  run('L-I1103', '양재', '수서')
  place('오금', [at('수서')[0] + 3 * g * S2, at('수서')[1] - 3 * g * S2])
  run('L-I1103', '수서', '오금')
  // 북쪽: 종로3가(1호선 종로 행 Y(−1)) → 세로 → 북서 사선 5역 → 서쪽 수평(지축까지)
  place('종로3가', [x3, Y(-1)])
  run('L-I1103', '을지로3가', '종로3가')
  place('경복궁', [x3, Y(-1) - 2 * h])
  run('L-I1103', '종로3가', '경복궁')
  place('불광', [x3 - 5 * h * S2, at('경복궁')[1] - 5 * h * S2])
  run('L-I1103', '경복궁', '불광')
  place('지축', [at('불광')[0] - 3 * h, at('불광')[1]])
  run('L-I1103', '불광', '지축')
  // 일산선: 지축에서 서쪽 수평 → 북서 사선 → 서쪽 수평으로 대화
  place('원당역', [at('지축')[0] - 3 * h, at('지축')[1]])
  run('L-I4106', '지축', '원당역')
  place('마두역', [at('원당역')[0] - 4 * h * S2, at('원당역')[1] - 4 * h * S2])
  run('L-I4106', '원당역', '마두역')
  place('대화역', [at('마두역')[0] - 3 * h, at('마두역')[1]])
  run('L-I4106', '마두역', '대화역')

  /* ── 1호선 도심: 종로 행, 서울역, 영등포 ────────────── */
  // 시청에서 북동으로 한 칸 올라 종각, 거기서 청량리까지 Y(−1) 한 줄(종로).
  const L1 = 'L-I4101-0'
  place('종각', [X(1), Y(-1)])
  place('청량리', [X(8), Y(-1)])
  run(L1, '시청', '종각')
  run(L1, '종각', '종로3가')
  run(L1, '종로3가', '청량리')
  // 서울역은 시청의 남서(충정로 바로 아래). 남쪽으로 남영·용산, 용산부터 남서 사선으로 신길, 서쪽 수평으로 신도림·구로.
  // 용산의 높이는 신길이 X(−3)에 오도록 역산한다 — 그래야 신길 위로 5호선 여의도가 수직으로 선다.
  place('서울', [X(-1), Y(1)])
  run(L1, '시청', '서울')
  place('신길', [X(-3), at('신도림')[1]])
  place('용산역', [X(-1), at('신길')[1] - 2 * lam])
  run(L1, '서울', '용산역')
  run(L1, '용산역', '신길')
  run(L1, '신길', '신도림')
  place('구로역', [at('신도림')[0] - lam, at('신도림')[1]])
  run(L1, '신도림', '구로역')

  /* ── 5호선 서부·도심 ──────────────────────────────── */
  const L5 = 'L-S1105-0'
  // 여의도는 신길 바로 위, 9호선이 노량진으로 가는 수평선 위. 여의도에서 북쪽으로 올라 북동 사선으로 충정로.
  place('여의도', [at('신길')[0], at('노량진')[1]])
  run(L5, '영등포구청', '신길', [at('신길')[0] - (at('신길')[1] - at('영등포구청')[1]), at('영등포구청')[1]])
  run(L5, '신길', '여의도')
  run(L5, '여의도', '충정로', [at('여의도')[0], at('충정로')[1] + (at('충정로')[0] - at('여의도')[0])])
  // 충정로에서 서대문(위), 광화문(북동), 동쪽 한 칸 뒤 남동 사선으로 종로3가. 1호선 종각~종로3가 수평선과 겹치지 않게 위로 돌아간다.
  place('서대문', [X(-1), Y(-1)])
  place('광화문', [X(0), Y(-2)])
  run(L5, '충정로', '서대문')
  run(L5, '서대문', '광화문')
  run(L5, '광화문', '종로3가', [X(1), Y(-2)])
  run(L5, '종로3가', '을지로4가')
  run(L5, '을지로4가', '동대문역사문화공원')
  place('청구', [X(5), Y(1)])
  run(L5, '동대문역사문화공원', '청구')
  run(L5, '청구', '왕십리', [at('왕십리')[0] - (at('청구')[1] - at('왕십리')[1]), at('청구')[1]])

  /* ── 4호선 ───────────────────────────────────────── */
  const L4 = 'L-I1104-0'
  // 서울역에서 동쪽 수평으로 충무로, 한 칸 더 간 뒤 북동 사선으로 동대문역사문화공원, 북쪽으로 동대문.
  run(L4, '서울', '충무로')
  run(L4, '충무로', '동대문역사문화공원', [X(3), Y(1)])
  run(L4, '동대문역사문화공원', '동대문')
  // 동대문 위로 세로 3역(성신여대입구는 우이신설선 보문과 같은 높이), 이어 북동 사선 한 줄로 창동.
  place('성신여대입구', [X(4), Y(-3)])
  run(L4, '동대문', '성신여대입구')
  place('창동', [X(8), Y(-3) - 4 * lam])
  run(L4, '성신여대입구', '창동')
  // 남쪽: 서울역에서 남동 한 칸 뒤 X(0) 세로선으로 사당 직전까지, 남서 사선으로 사당.
  // 삼각지는 6호선 공덕에서 남동 사선이 닿는 높이, 동작은 9호선이 고속터미널로 내려가는 사선 위다.
  const gongdeok = at('공덕')
  place('삼각지', [X(0), gongdeok[1] + (X(0) - gongdeok[0])])
  place('동작', [X(0), at('고속터미널')[1] - (x3 - X(0))])
  place('총신대입구', [X(0), at('고속터미널')[1]])
  run(L4, '서울', '삼각지', [X(0), Y(2)])
  run(L4, '삼각지', '동작')
  run(L4, '동작', '총신대입구')
  run(L4, '총신대입구', '사당', [X(0), at('사당')[1] - (X(0) - at('사당')[0])])
  // 사당 남쪽(안산과천선): 세로 2역 → 남서 사선 4역 → 서쪽 수평 4역으로 금정 → 남서 사선 → 서쪽 수평 → 오이도.
  const L4S = 'L-I4103-0'
  place('남태령', [at('사당')[0], at('사당')[1] + suburb])
  run(L4, '사당', '남태령')
  place('선바위역', [at('사당')[0], at('사당')[1] + 2 * suburb])
  run(L4S, '남태령', '선바위역')
  place('정부과천청사역', [at('선바위역')[0] - 4 * suburb * S2, at('선바위역')[1] + 4 * suburb * S2])
  run(L4S, '선바위역', '정부과천청사역')
  place('금정역', [at('정부과천청사역')[0] - 4 * suburb, at('정부과천청사역')[1]])
  run(L4S, '정부과천청사역', '금정역')
  place('상록수역', [at('금정역')[0] - 5 * suburb * S2, at('금정역')[1] + 5 * suburb * S2])
  run(L4S, '금정역', '상록수역')
  place('정왕역', [at('상록수역')[0] - 7 * suburb, at('상록수역')[1]])
  run(L4S, '상록수역', '정왕역')
  place('오이도역', [at('정왕역')[0] - suburb * S2, at('정왕역')[1] - suburb * S2])
  run(L4S, '정왕역', '오이도역')

  /* ── 1호선 경원(청량리 북쪽) ───────────────────────── */
  // 청량리에서 창동까지 곧은 세로선(4호선 사선과 창동에서 만난다), 더 북쪽은 교외 간격으로 소요산까지.
  const L1N = 'L-I4102-0'
  run(L1N, '창동', '청량리')
  place('도봉산', [at('창동')[0], at('창동')[1] - 3 * 56])
  run(L1N, '도봉산', '창동')
  place('소요산역', [at('도봉산')[0], at('도봉산')[1] - 13 * far])
  run(L1N, '소요산역', '도봉산')

  /* ── 6호선 ───────────────────────────────────────── */
  const L6 = 'L-S1106-0'
  // 공덕에서 남동 사선으로 삼각지. 효창공원앞은 1호선 세로선에서 떨어지도록 1/3 지점에 둔다.
  const hyochang = (at('삼각지')[0] - gongdeok[0]) / 3
  place('효창공원앞', [gongdeok[0] + hyochang, gongdeok[1] + hyochang])
  run(L6, '공덕', '효창공원앞')
  run(L6, '효창공원앞', '삼각지')
  // 삼각지~약수는 4호선과 3호선 사이가 좁아 V자로 내려갔다 북동 사선으로 약수를 지나 청구까지 한 직선이 된다.
  const dip = ((at('약수')[0] - at('삼각지')[0]) - (at('삼각지')[1] - at('약수')[1])) / 2
  run(L6, '삼각지', '약수', [at('삼각지')[0] + dip, at('삼각지')[1] + dip])
  run(L6, '약수', '청구', [at('약수')[0] + (at('약수')[1] - at('청구')[1]), at('청구')[1]])
  run(L6, '청구', '신당')
  run(L6, '신당', '동묘앞')
  // 동묘앞 위로 창신·보문, 보문에서 동쪽 수평 뒤 북동 사선으로 석계, 다시 동쪽 수평으로 신내.
  place('보문', [X(5), Y(-3)])
  run(L6, '동묘앞', '보문')
  run(L6, '보문', '석계', [at('석계')[0] - (at('보문')[1] - at('석계')[1]), at('보문')[1]])
  // 서쪽: 공덕에서 서쪽 수평 뒤 남서 사선으로 합정, 합정에서 북쪽 세로 뒤 북동 사선으로 응암.
  run(L6, '공덕', '합정', [at('합정')[0] + (at('합정')[1] - gongdeok[1]), gongdeok[1]])
  // 응암 순환은 불광·연신내(3호선)를 꼭짓점으로 하는 작은 마름모다: 연신내 남서 구산, 그 아래 응암, 응암 북동 역촌, 불광 위 독바위.
  const bulgwang = at('불광'), yeonsinnae = at('연신내')
  place('독바위', [bulgwang[0], bulgwang[1] - h])
  place('구산', [yeonsinnae[0] - h, yeonsinnae[1] + h])
  place('응암', [yeonsinnae[0] - h, yeonsinnae[1] + 2 * h])
  place('역촌', [yeonsinnae[0], yeonsinnae[1] + h])
  const L6R = 'L-S1106-1'
  run(L6R, '응암', '역촌'); run(L6R, '역촌', '불광'); run(L6R, '불광', '독바위'); run(L6R, '독바위', '연신내'); run(L6R, '연신내', '구산')
  covered.add(`${L6R}|${code('구산')}|${code('응암')}`) // 닫힘 구간 구산→응암은 수직선이다.
  if (Math.abs(at('구산')[0] - at('응암')[0]) > .01) throw new Error('응암 순환의 닫힘 구간이 수직이 아닙니다.')
  run(L6, '합정', '응암', [at('합정')[0], at('응암')[1] + (at('응암')[0] - at('합정')[0])])

  /* ── 7호선 ───────────────────────────────────────── */
  const L7 = 'L-S1107', x7 = TIDY.line7X
  // 군자는 5호선 왕십리~군자 사선과 7호선 세로축의 교점. 노원은 4호선 창동과 같은 높이.
  place('군자', [x7, x7 - TIDY.line5Diagonal])
  place('태릉입구', [x7, at('석계')[1]])
  place('노원', [x7, at('창동')[1]])
  run(L6, '석계', '태릉입구')
  place('신내', [x7 + 3 * suburb, at('석계')[1]])
  run(L6, '태릉입구', '신내')
  run(L4, '창동', '노원')
  run(L7, '군자', '태릉입구')
  run(L7, '태릉입구', '노원')
  run(L7, '노원', '도봉산', [x7, at('도봉산')[1] + (x7 - at('도봉산')[0])])
  place('장암', [at('도봉산')[0] + 50 * S2, at('도봉산')[1] - 50 * S2])
  run(L7, '도봉산', '장암')
  // 군자 남쪽 세로 뒤 남서 사선으로 건대입구, 서쪽 수평으로 자양, 남서 사선 한 줄로 고속터미널.
  const kondae = at('건대입구')
  run(L7, '건대입구', '군자', [x7, kondae[1] - (x7 - kondae[0])])
  const express = at('고속터미널')
  place('자양', [express[0] + (express[1] - kondae[1]), kondae[1]])
  run(L7, '자양', '건대입구')
  run(L7, '고속터미널', '자양')
  run(L7, '총신대입구', '고속터미널')
  // 총신대입구에서 북서 사선 뒤 서쪽 수평으로 대림(2호선 고리 안쪽, 1호선 영등포 수평선 아래).
  run(L7, '대림', '총신대입구', [at('총신대입구')[0] - (at('총신대입구')[1] - at('대림')[1]), at('대림')[1]])
  // 대림 서쪽: 남서로 살짝 내려 가산디지털단지(1호선과 만남), 서쪽 뒤 북서 사선으로 온수(경인선과 만남), 북서 2역 뒤 서쪽 수평.
  place('가산디지털단지', [at('구로역')[0], at('대림')[1] + 30])
  run(L7, '가산디지털단지', '대림', [at('대림')[0] - 30, at('가산디지털단지')[1]])
  const L1W = 'L-I1101-0'
  place('온수', [at('구로역')[0] - 4 * 40, at('구로역')[1]])
  run(L1W, '구로역', '온수')
  run(L7, '온수', '가산디지털단지', [at('온수')[0] + (at('가산디지털단지')[1] - at('온수')[1]), at('가산디지털단지')[1]])
  const west = 32
  // 온수에서 북서로 빠지는 두 역은 경인선 역곡과 붙지 않게 조금 넓힌다.
  place('부천종합운동장', [at('온수')[0] - 2 * 40 * S2, at('온수')[1] - 2 * 40 * S2])
  run(L7, '부천종합운동장', '온수')
  place('석남', [at('부천종합운동장')[0] - 9 * west, at('부천종합운동장')[1]])
  run(L7, '석남', '부천종합운동장')

  /* ── 1호선 경인·경부·지선 ─────────────────────────── */
  // 경인: 온수에서 서쪽 수평으로 부평, 남서 사선으로 주안, 서쪽 수평으로 인천.
  place('부평', [at('온수')[0] - 7 * west, at('온수')[1]])
  run(L1W, '온수', '부평')
  place('주안', [at('부평')[0] - 4 * west * S2, at('부평')[1] + 4 * west * S2])
  run(L1W, '부평', '주안')
  place('인천역', [at('주안')[0] - 5 * west, at('주안')[1]])
  run(L1W, '주안', '인천역')
  // 경부: 구로에서 남쪽 가산디지털단지, 세로로 내려가다 남동 사선으로 금정(4호선과 X자로 교차), 같은 사선으로 수원, 남쪽 세로로 평택.
  run(L1, '구로역', '가산디지털단지')
  const geumjeong = at('금정역')
  run(L1, '가산디지털단지', '금정역', [at('가산디지털단지')[0], geumjeong[1] - (geumjeong[0] - at('가산디지털단지')[0])])
  // 경부선 남쪽은 실제 역 간 거리가 길어 간격을 넓힌다. 수원에서 남쪽 세로로 꺾어 남동쪽을 수인분당선에 내준다.
  place('수원역', [geumjeong[0] + 6 * 65 * S2, geumjeong[1] + 6 * 65 * S2])
  run(L1, '금정역', '수원역')
  place('병점역', [at('수원역')[0], at('수원역')[1] + 2 * 55])
  run(L1, '수원역', '병점역')
  place('평택역', [at('병점역')[0], at('병점역')[1] + 8 * 45])
  run(L1, '병점역', '평택역')
  place('광명역', [at('금천구청역')[0] - 50 * S2, at('금천구청역')[1] + 50 * S2])
  run('L-I4101-1', '금천구청역', '광명역')
  place('서동탄역', [at('병점역')[0] + 45, at('병점역')[1]])
  run('L-I4101-2', '병점역', '서동탄역')

  /* ── 5호선 동부·서부 끝 ───────────────────────────── */
  // 왕십리 동쪽: 성수지선이 가로지르는 지점을 지나 마장, 수평 뒤 남동 사선으로 군자.
  // 교차점과 역이 붙으면 환승역처럼 읽히므로 마장은 교차점에서 반 칸쯤 떨어뜨린다.
  const sinseol = at('신설동'), wangsimni = at('왕십리')
  const branchCross = wangsimni[1] + (sinseol[0] - sinseol[1])
  place('마장', [branchCross + 36, wangsimni[1]])
  run(L5, '왕십리', '마장')
  const gunja = at('군자')
  run(L5, '마장', '군자', [gunja[0] - (gunja[1] - wangsimni[1]), wangsimni[1]])
  // 군자에서 남동 사선 한 칸 뒤 세로로 천호. 천호는 8호선 잠실~천호 북동 사선 위.
  const jamsil = at('잠실'), cheonhoX = gunja[0] + 80
  place('천호', [cheonhoX, jamsil[0] + jamsil[1] - cheonhoX])
  run(L5, '군자', '천호', [cheonhoX, gunja[1] + 80])
  place('강동', [cheonhoX + 60, at('천호')[1]])
  run(L5, '천호', '강동')
  place('길동', [at('강동')[0] + 50, at('강동')[1]])
  run(L5, '강동', '길동')
  place('고덕', [at('길동')[0] + 3 * 50 * S2, at('길동')[1] - 3 * 50 * S2])
  run(L5, '길동', '고덕')
  place('하남검단산', [at('고덕')[0] + 6 * 50, at('고덕')[1]])
  run(L5, '고덕', '하남검단산')
  // 마천 갈래: 강동에서 남쪽으로 올림픽공원(9호선), 남서 사선과 세로로 오금(3호선), 동쪽 수평으로 마천.
  const L5M = 'L-S1105-1'
  place('올림픽공원', [at('강동')[0], at('강동')[1] + 140])
  run(L5M, '강동', '올림픽공원')
  const olympic = at('올림픽공원'), ogeum = at('오금')
  run(L5M, '올림픽공원', '오금', [ogeum[0], olympic[1] + (olympic[0] - ogeum[0])])
  place('마천', [ogeum[0] + 3 * 60, ogeum[1]])
  run(L5M, '오금', '마천')
  // 서쪽 끝: 김포공항은 9호선이 정한다(당산에서 서쪽 3역 → 북서 사선 4역 → 서쪽 4역).
  // 김포공항을 원본보다 많이 서쪽으로 보내면 인천 1·2호선의 남북 선 위에 얹히므로 서부 간격을 좁게 잡는다.
  const L9 = 'L-S1109', s9 = 28, s5w = 32
  const dangsan = at('당산')
  /** @type {Point} */
  const yeomchang = [dangsan[0] - 3 * s9, dangsan[1]]
  /** @type {Point} */
  const yangcheon = [yeomchang[0] - 4 * s9 * S2, yeomchang[1] - 4 * s9 * S2]
  place('김포공항', [yangcheon[0] - 4 * s9, yangcheon[1]])
  const gimpo = at('김포공항'), ydpgu = at('영등포구청')
  run(L9, '김포공항', '당산', yangcheon, yeomchang)
  // 5호선: 영등포구청에서 서쪽 수평으로 까치산을 지나 김포공항 아래까지, 북쪽 세로로 김포공항(9호선은 동쪽에서 들어온다).
  place('까치산', [ydpgu[0] - 5 * s5w, ydpgu[1]])
  run(L5, '영등포구청', '까치산')
  run(L5, '까치산', '김포공항', [gimpo[0], ydpgu[1]])
  place('방화', [gimpo[0], gimpo[1] - 2 * s5w])
  run(L5, '김포공항', '방화')

  /* ── 9호선 ───────────────────────────────────────── */
  place('개화', [gimpo[0] - s9, gimpo[1]])
  run(L9, '개화', '김포공항')
  const yeouido = at('여의도'), noryangjin = at('노량진'), dongjak = at('동작')
  run(L9, '당산', '여의도', [yeouido[0] - (yeouido[1] - dangsan[1]), dangsan[1]])
  run(L9, '여의도', '노량진')
  run(L9, '노량진', '동작', [noryangjin[0], dongjak[1] - (dongjak[0] - noryangjin[0])])
  run(L9, '동작', '고속터미널')
  const sports = at('종합운동장')
  run(L9, '고속터미널', '종합운동장', [sports[0] - (sports[1] - express[1]), express[1]])

  /* ── 8호선 ───────────────────────────────────────── */
  const L8 = 'L-S1108', garak = at('가락시장')
  place('석촌', [garak[0], jamsil[1] + (garak[0] - jamsil[0])])
  run(L8, '잠실', '석촌')
  run(L8, '석촌', '가락시장')
  run(L8, '천호', '잠실')
  // 남쪽 연장은 촘촘하게: 모란이 너무 내려가면 분당선 모란~기흥과 경부선 수원의 남북 관계가 뒤집힌다.
  place('모란', [garak[0], garak[1] + 10 * 32])
  run(L8, '모란', '가락시장')
  // 천호 북쪽: 북동 사선 뒤 세로로 별내(별내선). 실제 역 간 거리가 길어 간격이 넓다.
  const cheonho = at('천호'), corner8 = /** @type {Point} */ ([cheonho[0] + 170, cheonho[1] - 170])
  // 구리는 경의중앙선 상봉과 같은 높이에 둔다. 낮게 두면 경의중앙선이 망우~구리~도농에서 위아래로 꺾여 꼬인다.
  place('구리', [corner8[0], at('상봉')[1]])
  run(L8, '천호', '구리', corner8)
  place('동구릉', [corner8[0], at('구리')[1] - 100])
  place('별내역', [corner8[0], at('구리')[1] - 3 * 100])
  run(L8, '구리', '동구릉')
  run('L-S4108-0', '별내역', '동구릉')
  // 경의중앙선 상봉~구리~덕소는 같은 수평선(사이 역은 같은 간격). 경춘선은 망우에서 갈라진다.
  run('L-I4108-0', '상봉', '구리')
  place('덕소역', [at('구리')[0] + 3 * 50, at('구리')[1]])
  run('L-I4108-0', '구리', '덕소역')
  // 9호선 동쪽: 종합운동장에서 동쪽 수평 뒤 북동 사선으로 석촌을 지나 올림픽공원 앞에서 다시 동쪽 수평.
  const seokchon = at('석촌')
  run(L9, '종합운동장', '석촌', [seokchon[0] - (sports[1] - seokchon[1]), sports[1]])
  run(L9, '석촌', '올림픽공원', [seokchon[0] + (seokchon[1] - olympic[1]), olympic[1]])
  place('중앙보훈병원', [olympic[0] + 2 * 60, olympic[1]])
  run(L9, '올림픽공원', '중앙보훈병원')

  /* ── 4호선 북동 끝(진접선) ─────────────────────────── */
  place('불암산', [at('노원')[0] + 2 * 50 * S2, at('노원')[1] - 2 * 50 * S2])
  run(L4, '노원', '불암산')
  place('진접역', [at('불암산')[0] + 3 * 50 * S2, at('불암산')[1] - 3 * 50 * S2])
  run('L-I4104-0', '불암산', '진접역')

  /* ── 2호선 지선 ──────────────────────────────────── */
  // 성수지선: 고리 동변의 성수에서 동쪽으로 나가 세로로 올라간 뒤 북서 사선으로 신설동(남동에서 들어감).
  const seongsu = at('성수'), branchX = seongsu[0] + 42.5
  place('신답', [branchX, branchX - (sinseol[0] - sinseol[1])])
  run('L-S1121-0', '성수', '신답', [branchX, seongsu[1]])
  // 용두는 5호선 수평선과 1호선 종로 행 사이에 두어 두 선에서 모두 떨어지게 한다.
  place('용두', [sinseol[0] + 58.6, sinseol[1] + 58.6])
  run('L-S1121-0', '신답', '용두')
  run('L-S1121-0', '용두', '신설동')
  // 신정지선: 신도림에서 북서 사선 → 서쪽 수평 → 북쪽으로 까치산(5호선은 동쪽에서 들어온다).
  const sindorim = at('신도림'), kkachi = at('까치산')
  run('L-S1122-0', '신도림', '까치산', [sindorim[0] - 100, sindorim[1] - 100], [kkachi[0], sindorim[1] - 100])

  // 인접 노선이 정돈 노선과 겹치지 않도록 몇 구간만 경로를 정한다(역 배치는 이동량 보간을 그대로 따른다).
  // 공항철도 마곡나루~김포공항은 9호선 신방화·공항시장을 지나는 같은 수평선이 되지 않게 살짝 위로 돌린다.
  const magoknaru = at('마곡나루')
  run('L-I28A1', '마곡나루', '김포공항', [magoknaru[0] - 20, magoknaru[1] - 20], [gimpo[0] + 20, gimpo[1] - 20])
  // 수인분당선 선릉~수서는 3호선 도곡을 지나 3호선 아래로 나란히 달린다(기본 연결이면 도곡에서 되돌아 꼬인다).
  const seolleung = at('선릉'), dogok = at('도곡'), suseo = at('수서')
  run('L-I4105', '선릉', '도곡', [seolleung[0], dogok[1] - (seolleung[0] - dogok[0])])
  run('L-I4105', '도곡', '수서', [dogok[0] + 40, dogok[1] + 40], [suseo[0] - 40, suseo[1] + 40])
  // 수인분당선 모란~기흥~수원: 8호선을 따라 내려온 모란에서 남쪽 세로로 기흥, 서쪽 수평 뒤 북서 사선으로 수원.
  // 보간에 맡기면 원본에서 촘촘하던 분당 구간(야탑~기흥 12역)이 모란 아래에 뭉친다.
  const moran = at('모란'), suwon = at('수원역')
  place('기흥', [moran[0], moran[1] + 12 * 30])
  run('L-I4105', '기흥', '모란')
  const giheung = at('기흥')
  run('L-I4105', '수원역', '기흥', [suwon[0] + (giheung[1] - suwon[1]), giheung[1]])
  // 의정부경전철: 1호선 회룡을 지나는 ㄷ자. 보간에 맡기면 15역이 1호선 의정부 주변(역 간격 36)에 뭉친다.
  // 회룡 서쪽 3역 → 북쪽 흥선 → 동쪽으로 1호선(의정부~가능 사이)을 건너 곤제 → 남쪽 탑석. 발곡은 회룡 동쪽.
  const U = 'L-L41U1-0', hoeryong = at('회룡')
  /** @param {number} dx @param {number} dy @returns {Point} */
  const fromHoeryong = (dx, dy) => [hoeryong[0] + dx * far, hoeryong[1] + dy * far]
  place('발곡', fromHoeryong(1, 0)); place('의정부시청', fromHoeryong(-3, 0)); place('흥선', fromHoeryong(-3, -1.5))
  place('의정부중앙', fromHoeryong(.5, -1.5)); place('곤제', fromHoeryong(5.5, -1.5)); place('탑석', fromHoeryong(5.5, 1.5))
  run(U, '발곡', '회룡'); run(U, '회룡', '의정부시청'); run(U, '의정부시청', '흥선'); run(U, '흥선', '의정부중앙')
  run(U, '의정부중앙', '곤제'); run(U, '곤제', '탑석')
  // 서해선 김포공항~능곡: 기본 연결이면 5호선 개화산·방화 위를 덮는다. 능곡을 일산선 대곡 바로 아래,
  // 김포공항에서 북동 사선이 닿는 곳에 두어 김포공항~능곡은 한 사선, 능곡~대곡은 세로가 되게 한다.
  const daegok = at('대곡역')
  place('능곡역', [daegok[0], gimpo[1] - (daegok[0] - gimpo[0])])
  run('L-I41WS', '능곡역', '김포공항')
  run('L-I41WS', '대곡역', '능곡역')
  // 우이신설선: 성신여대입구에서 4호선 세로선을 이어 북쪽으로 곧게 북한산우이까지.
  place('북한산우이', [at('성신여대입구')[0], at('성신여대입구')[1] - 10 * suburb])
  run('L-L11UI', '성신여대입구', '북한산우이')
  // 우이신설선 신설동~보문은 기본 연결(사선 먼저)이면 6호선 창신을 지나 6호선과 겹친다. 세로 먼저 올린다.
  run('L-L11UI', '신설동', '보문', [sinseol[0], at('보문')[1] + (sinseol[0] - at('보문')[0])])

  /* ── 외곽 노선 ───────────────────────────────────── */
  // 인천·김포·고양·남양주·용인은 원본 좌표가 촘촘해 보간에 맡기면 역이 뭉치고 선이 지그재그가 된다.
  // 이미 정돈된 접점(김포공항·부평·주안·석남·인천역·오이도·초지·대곡·망우·신내·별내·덕소·기흥)에서 뻗는다.
  const outer = 40
  // 김포공항의 8방향은 이미 거의 찼다: 북·남 5호선, 동 9호선, 서 9호선(개화), 북동 서해선·공항철도.
  // 남은 방향에 공항철도(남서 뒤 서쪽), 김포골드라인(북서), 서해선 남쪽(남동)을 나눠 준다.
  const AR = 'L-I28A1', bupyeongGu = at('부평구청')
  place('계양', [bupyeongGu[0], gimpo[1] + 20])
  run(AR, '김포공항', '계양', [gimpo[0] - 20, gimpo[1] + 20])
  // 인천 1호선: 부평에서 북서 사선으로 부평구청(7호선)까지, 북쪽 세로로 계양을 지나 검단, 남쪽 세로로 인천시청·원인재, 남서로 송도.
  const I1 = 'L-S2801', bupyeong = at('부평')
  run(I1, '부평', '부평구청')
  run(I1, '부평구청', '계양')
  place('검단호수공원', [bupyeongGu[0], at('계양')[1] - 3 * outer])
  run(I1, '계양', '검단호수공원')
  place('인천시청', [bupyeong[0], bupyeong[1] + 4 * west])
  run(I1, '부평', '인천시청')
  place('원인재', [bupyeong[0], at('인천시청')[1] + 6 * west])
  run(I1, '인천시청', '원인재')
  const wonin = at('원인재'), songdo = /** @type {Point} */ ([wonin[0] - 4 * west * S2, wonin[1] + 4 * west * S2])
  place('송도달빛축제공원', [songdo[0], songdo[1] + 5 * west])
  run(I1, '원인재', '송도달빛축제공원', songdo)
  // 인천 2호선: 주안을 지나는 세로선. 북쪽은 석남(7호선)·검암(공항철도)을 지나 검단에서 서쪽으로,
  // 남쪽은 인천시청(1호선)에서 남동으로 운연.
  const I2 = 'L-S2802', juan = at('주안'), seoknam = at('석남')
  run(I2, '주안', '석남', [juan[0], seoknam[1] + (juan[0] - seoknam[0])])
  place('검암', [seoknam[0], at('계양')[1]])
  run(I2, '석남', '검암')
  run(AR, '계양', '검암')
  place('완정', [seoknam[0], at('검암')[1] - 2 * outer])
  run(I2, '검암', '완정')
  // 검단 쪽 역명이 길어 서쪽 갈래는 간격을 넓힌다.
  place('검단오류', [seoknam[0] - 4 * 50, at('완정')[1]])
  run(I2, '완정', '검단오류')
  const cityHall = at('인천시청')
  run(I2, '주안', '인천시청', [juan[0], cityHall[1]])
  // 인천시청에서 바로 꺾으면 1호선 예술회관과 첫 역끼리 붙으므로 동쪽 두 칸을 간 뒤 남쪽으로 내려간다.
  const unyeonBend = /** @type {Point} */ ([cityHall[0] + 2 * west, cityHall[1]])
  place('운연', [unyeonBend[0], unyeonBend[1] + 4 * west])
  run(I2, '인천시청', '운연', unyeonBend)
  // 공항철도 서쪽: 검암에서 서쪽 수평 뒤 남서 사선으로 인천공항. 청라국제도시처럼 긴 역명이 있어 수평 구간을 넓힌다.
  const geomam = at('검암')
  place('인천공항2터미널', [geomam[0] - 2 * 70 - 4 * 50 * S2, geomam[1] + 4 * 50 * S2])
  run(AR, '검암', '인천공항2터미널', [geomam[0] - 2 * 70, geomam[1]])
  // 자기부상철도: 인천공항1터미널 북서(공항철도 사선과 직각 방향)에서 서쪽 수평으로 용유.
  const terminal1 = at('인천공항1터미널')
  place('인천국제공항역', [terminal1[0] - 45, terminal1[1] - 45])
  place('용유역', [at('인천국제공항역')[0] - 5 * 45, at('인천국제공항역')[1]])
  run('L-S28M1', '인천국제공항역', '용유역')
  // 수인분당선 인천 구간: 인천역에서 남쪽·남동·동쪽으로 원인재(인천 1호선), 남쪽 세로 뒤 4호선 사선을 이어 오이도.
  const SI = 'L-I28K1-0', incheon = at('인천역'), oido = at('오이도역')
  const siDiag = wonin[0] - incheon[0] - 100
  run(SI, '인천역', '원인재', [incheon[0], wonin[1] - siDiag], [incheon[0] + siDiag, wonin[1]])
  run(SI, '원인재', '오이도역', [wonin[0], oido[1] - (oido[0] - wonin[0])])
  trace(SI, '오이도역', '한대앞역')
  // 한대앞부터는 4호선이 동쪽으로 계속 가므로 남동 사선으로 내려가 수원(동쪽은 분당 구간이 쓰므로 서쪽에서 들어간다).
  const handae = at('한대앞역'), suwonSt = at('수원역')
  run(SI, '한대앞역', '수원역', [handae[0] + (suwonSt[1] - handae[1]), suwonSt[1]])
  // 서해선 남쪽: 김포공항에서 남동 뒤 세로로 부천종합운동장(7호선), 소사(경인선), 세로로 내려가 초지(4호선), 원시.
  const WS = 'L-I41WS', bucheon = at('부천종합운동장'), sosa = at('소사역'), choji = at('초지역')
  // 5호선이 김포공항에서 남쪽으로 내려와 동쪽으로 꺾이므로, 그 수평선을 우장산·화곡 한가운데에서 가로지르게 세로 위치를 정한다.
  const wsX = (at('우장산')[0] + at('화곡')[0]) / 2
  run(WS, '김포공항', '부천종합운동장', [wsX, gimpo[1] + (wsX - gimpo[0])], [wsX, bucheon[1] - (wsX - bucheon[0])])
  run(WS, '부천종합운동장', '소사역', [bucheon[0], sosa[1] - (bucheon[0] - sosa[0])])
  run(WS, '소사역', '초지역', [sosa[0], choji[1] - (choji[0] - sosa[0])])
  place('원시역', [choji[0], choji[1] + 2 * outer])
  run(WS, '초지역', '원시역')
  // 김포골드라인: 김포공항에서 북서 사선, 북쪽 세로, 서쪽 수평으로 양촌. 5호선 개화산·9호선 개화와 붙지 않게 첫 사선을 길게.
  const goldA = /** @type {Point} */ ([gimpo[0] - 2 * 50 * S2, gimpo[1] - 2 * 50 * S2])
  const goldB = /** @type {Point} */ ([goldA[0], goldA[1] - 3 * outer])
  place('양촌역', [goldB[0] - 4 * outer, goldB[1]])
  run('L-L41G1', '김포공항', '양촌역', goldA, goldB)
  // 경의중앙선 북서: 대곡에서 북쪽 한 칸 뒤 일산선과 나란한 북서 사선으로 탄현, 북쪽 세로로 임진강. 서해선은 일산까지 같은 선로.
  const GJ = 'L-I4108-0', daegokSt = at('대곡역')
  // 북쪽으로 두 칸 올라간 뒤 꺾어야 일산선 마두와 사선 사이가 이름표 하나만큼 벌어진다.
  const gjBend = /** @type {Point} */ ([daegokSt[0], daegokSt[1] - 2 * outer])
  place('탄현역', [gjBend[0] - 120, gjBend[1] - 120])
  place('임진강역', [at('탄현역')[0], at('탄현역')[1] - 9 * 36])
  run(GJ, '대곡역', '탄현역', gjBend); run(GJ, '탄현역', '임진강역')
  // 서해선 일산~대곡은 경의선과 같은 선로라 같은 꺾임을 써야 한다(사이 역은 이미 놓였다).
  addCorner(WS, code('백마역'), gjBend)
  trace(WS, '일산역', '대곡역')
  // 경의중앙선 동쪽: 덕소에서 동쪽 수평, 남동 사선, 동쪽 수평으로 지평.
  const deokso = at('덕소역')
  place('양수역', [deokso[0] + 4 * 60, deokso[1]])
  place('오빈역', [at('양수역')[0] + 4 * 60 * S2, at('양수역')[1] + 4 * 60 * S2])
  place('지평역', [at('오빈역')[0] + 4 * 60, at('오빈역')[1]])
  run(GJ, '덕소역', '양수역'); run(GJ, '양수역', '오빈역'); run(GJ, '오빈역', '지평역')
  // 경춘선: 망우에서 북쪽 뒤 북동으로 신내(6호선), 북동 사선으로 별내(별내선), 동쪽 수평·북동 사선·동쪽 수평 뒤 북쪽으로 춘천.
  const GC = 'L-I41K2', mangu = at('망우역'), sinnae = at('신내'), byeollae = at('별내역')
  run(GC, '망우역', '신내', [mangu[0], sinnae[1] + (sinnae[0] - mangu[0])])
  run(GC, '신내', '별내역', [byeollae[0], sinnae[1] - (byeollae[0] - sinnae[0])])
  place('마석역', [byeollae[0] + 6 * 60, byeollae[1]])
  place('가평역', [at('마석역')[0] + 4 * 60 * S2, at('마석역')[1] - 4 * 60 * S2])
  place('김유정역', [at('가평역')[0] + 4 * 60, at('가평역')[1]])
  place('춘천역', [at('김유정역')[0], at('김유정역')[1] - 2 * outer])
  run(GC, '별내역', '마석역'); run(GC, '마석역', '가평역'); run(GC, '가평역', '김유정역'); run(GC, '김유정역', '춘천역')
  // 에버라인: 기흥(수인분당선이 서쪽에서 들어와 북쪽으로 나감)에서 동쪽 수평, 남동 사선, 동쪽 수평.
  const giheungSt = at('기흥'), everA = /** @type {Point} */ ([giheungSt[0] + 8 * 44, giheungSt[1]])
  const everB = /** @type {Point} */ ([everA[0] + 3 * 44 * S2, everA[1] + 3 * 44 * S2])
  place('전대·에버랜드', [everB[0] + 3 * 44, everB[1]])
  run('L-L41E1', '기흥', '전대·에버랜드', everA, everB)

  /* ── 남은 노선: 신분당 남부, 경강선, 신림선, 경의중앙선 도심 ───────── */
  // 판교는 이매(수인분당선 세로축) 서쪽 수평선 위, 정자에서 정확히 북서 45°가 되는 곳에 둔다.
  // 그러면 경강선은 판교~이매를 수평으로 지나고, 신분당선은 판교~정자를 한 사선으로 잇는다.
  const SB = 'L-I11D1', GG = 'L-I41K5', imae = at('이매역'), jeongja = at('정자')
  place('판교', [jeongja[0] - (jeongja[1] - imae[1]), imae[1]])
  run(GG, '판교', '이매역')
  run(SB, '판교', '정자'); run(SB, '정자', '미금')
  // 신분당 남부: 미금에서 남서 사선 2역, 서쪽 수평으로 광교(수원 쪽).
  const migeum = at('미금')
  place('수지구청', [migeum[0] - 2 * 44 * S2, migeum[1] + 2 * 44 * S2])
  run(SB, '미금', '수지구청')
  place('광교', [at('수지구청')[0] - 4 * 60, at('수지구청')[1]])
  run(SB, '수지구청', '광교')
  // 신분당 양재~판교: 3호선이 양재에서 동쪽으로 나가므로 남쪽으로 내려간 뒤, 수인분당선 구룡 행보다 아래에서
  // 동쪽 수평, 남동 사선으로 판교에 들어가 정자까지 같은 사선으로 이어진다.
  const yangjae = at('양재'), pangyo = at('판교'), sbDrop = 60
  const sbDiag = pangyo[1] - yangjae[1] - sbDrop
  run(SB, '양재', '판교', [yangjae[0], yangjae[1] + sbDrop], [pangyo[0] - sbDiag, yangjae[1] + sbDrop])
  // 경강선 동쪽: 이매에서 동쪽 수평, 남동 사선, 동쪽 수평, 북동 사선으로 여주.
  place('경기광주역', [imae[0] + 2 * 60, imae[1]])
  place('곤지암역', [at('경기광주역')[0] + 2 * 60 * S2, at('경기광주역')[1] + 2 * 60 * S2])
  // 신둔도예촌역은 이름이 길어 곤지암~이천 수평 구간만 넓힌다.
  place('이천역', [at('곤지암역')[0] + 2 * 80, at('곤지암역')[1]])
  place('여주역', [at('이천역')[0] + 3 * 60 * S2, at('이천역')[1] - 3 * 60 * S2])
  run(GG, '이매역', '경기광주역'); run(GG, '경기광주역', '곤지암역'); run(GG, '곤지암역', '이천역'); run(GG, '이천역', '여주역')
  // 신림선: 샛강~대방은 9호선·1호선 접점 사이 세로. 대방에서 1호선과 같은 남서 사선으로 나가면 신길 위를 덮으므로
  // 남쪽으로 내려가 1호선(영등포 행)과 7호선 사이에서 서쪽 수평, 남서로 보라매(7호선). 보라매에서 남쪽 세로 뒤
  // 남서로 신림(2호선), 신림에서 남쪽 세로로 관악산.
  const SL = 'L-L11SL', daebang = at('대방'), boramae = at('보라매'), sillim = at('신림')
  const slRow = boramae[1] - 35
  run(SL, '샛강', '대방')
  run(SL, '대방', '보라매', [daebang[0], slRow], [boramae[0] + 35, slRow])
  run(SL, '보라매', '신림', [boramae[0], sillim[1] - (boramae[0] - sillim[0])])
  place('관악산', [sillim[0], sillim[1] + 3 * 40])
  run(SL, '신림', '관악산')
  // 경의중앙선 왕십리~용산: 왕십리에서 서쪽으로 살짝 나가 남서 사선 한 줄로 옥수(3호선), 서쪽 수평으로 한남·서빙고,
  // 북서 사선으로 이촌·용산. 4호선 세로선과 6호선 V자 아래를 지나며, 이촌은 4호선 선에서 떨어뜨린다.
  const oksu = at('옥수'), yongsan = at('용산역'), wsr = at('왕십리')
  run(GJ, '왕십리', '옥수', [oksu[0] + (oksu[1] - wsr[1]), wsr[1]])
  const gjTurn = /** @type {Point} */ ([yongsan[0] + (oksu[1] - yongsan[1]), oksu[1]])
  place('서빙고역', [gjTurn[0] + 40, oksu[1]])
  run(GJ, '옥수', '서빙고역')
  place('이촌역', [yongsan[0] + 42, yongsan[1] + 42])
  run(GJ, '서빙고역', '이촌역', gjTurn); run(GJ, '이촌역', '용산역')

  /* ── 누락 검사 ───────────────────────────────────── */
  for (const id of Object.keys(TIDY_ROUTES)) {
    const codes = codesOf(id)
    for (const c of codes) if (!pos.has(c)) throw new Error(`정돈 대상 ${id}의 ${nameOf(c)}에 좌표가 없습니다.`)
    for (let k = 1; k < codes.length; k++) {
      if (!covered.has(`${id}|${nth(codes, k - 1)}|${nth(codes, k)}`)) throw new Error(`정돈 대상 ${id}의 ${nameOf(nth(codes, k - 1))}~${nameOf(nth(codes, k))} 구간이 정돈되지 않았습니다.`)
    }
  }

  /* ── 나머지는 이동량 보간 ─────────────────────────── */
  // Franke-Little 가중으로 가까운 정돈 역의 이동량을 따르게 하고, 반경 끝에서 부드럽게 0이 되도록 감쇠한다.
  const fixed = new Set(pos.keys())
  const ctrl = [...pos].map(([c, [x, y]]) => { const o = old.get(c); if (!o) throw new Error(`원본 좌표 없음: ${c}`); return { x: o.x, y: o.y, dx: x - o.x, dy: y - o.y } })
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

  // 정돈 역끼리의 간격은 설계가 보장해야 한다. 보간된 역만 밀어내 이름표가 포개지지 않게 한다.
  const all = [...pos.entries()]
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    const [ca, pa] = nth(all, i), [cb, pb] = nth(all, j)
    if (fixed.has(ca) && fixed.has(cb) && Math.hypot(pa[0] - pb[0], pa[1] - pb[1]) < TIDY.minGap) throw new Error(`정돈된 ${nameOf(ca)}·${nameOf(cb)}의 간격이 ${TIDY.minGap}보다 좁습니다.`)
  }
  for (let pass = 0; pass < 200; pass++) {
    let moved = false
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      const [ca, pa] = nth(all, i), [cb, pb] = nth(all, j)
      const fa = fixed.has(ca), fb = fixed.has(cb)
      if (fa && fb) continue
      const dx = pb[0] - pa[0], dy = pb[1] - pa[1], d = Math.hypot(dx, dy)
      if (d >= TIDY.minGap) continue
      moved = true
      const theta = d < .01 ? (i + j) * 2.399963 : Math.atan2(dy, dx)
      const push = (TIDY.minGap - d) * (fa || fb ? 1.02 : .51)
      if (!fa) { pa[0] -= Math.cos(theta) * push; pa[1] -= Math.sin(theta) * push }
      if (!fb) { pb[0] += Math.cos(theta) * push; pb[1] += Math.sin(theta) * push }
    }
    if (!moved) break
  }

  /* ── 인접 노선의 꺾는 순서 고르기 ──────────────────── */
  // 기본 연결(사선 먼저)은 정돈된 노선 위를 그대로 덮거나 남의 역 점을 지나가 환승처럼 읽힐 때가 있다.
  // 그런 구간만 직선을 먼저 긋는 반대 순서로 바꾼다. 역 좌표는 건드리지 않는다.
  const closed = new Set(routes.filter(r => r.closed).map(r => r.id))
  /** @param {string} id */
  const sequence = id => { const list = codesOf(id); return closed.has(id) ? [...list, nth(list, 0)] : list }
  /** @param {string} c @returns {Point} */
  const get = c => { const p = pos.get(c); if (!p) throw new Error(`좌표 없음: ${c}`); return p }
  /** @type {[Point, Point][]} */
  const tidySegments = []
  // 경로를 정한 구간(정돈 노선 전체와 run()으로 정한 인접 노선 구간)이 먼저 자리를 차지한다.
  for (const { id } of routes) {
    const seq = sequence(id)
    for (let k = 1; k < seq.length; k++) {
      const from = nth(seq, k - 1)
      if (!(id in TIDY_ROUTES) && !covered.has(`${id}|${from}|${nth(seq, k)}`)) continue
      const pts = [get(from), ...(corners.get(id)?.get(from) ?? []), get(nth(seq, k))]
      for (let m = 1; m < pts.length; m++) tidySegments.push([nth(pts, m - 1), nth(pts, m)])
    }
  }
  /** 같은 직선 위에 포개지는 길이(정돈 노선과 앞서 정한 인접 노선 구간 모두). @param {Point} p @param {Point} q */
  const overlapWithTidy = (p, q) => {
    const len = Math.hypot(q[0] - p[0], q[1] - p[1])
    if (len < 1e-6) return 0
    const ex = (q[0] - p[0]) / len, ey = (q[1] - p[1]) / len
    let sum = 0
    for (const [r, s] of tidySegments) {
      const off = (/** @type {Point} */ v) => Math.abs(ex * (v[1] - p[1]) - ey * (v[0] - p[0]))
      if (off(r) > 2.5 || off(s) > 2.5) continue
      const tr = ex * (r[0] - p[0]) + ey * (r[1] - p[1]), ts = ex * (s[0] - p[0]) + ey * (s[1] - p[1])
      sum += Math.max(0, Math.min(len, Math.max(tr, ts)) - Math.max(0, Math.min(tr, ts)))
    }
    return sum
  }
  /** 구간이 양 끝이 아닌 역 점을 스치는 수. @param {Point} p @param {Point} q @param {string[]} ends */
  const grazed = (p, q, ends) => {
    const len2 = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2
    let count = 0
    for (const [c, v] of pos) {
      if (ends.includes(c)) continue
      const t = len2 ? Math.max(0, Math.min(1, ((v[0] - p[0]) * (q[0] - p[0]) + (v[1] - p[1]) * (q[1] - p[1])) / len2)) : 0
      if (Math.hypot(p[0] + (q[0] - p[0]) * t - v[0], p[1] + (q[1] - p[1]) * t - v[1]) < 7) count++
    }
    return count
  }
  /** @param {Point} a @param {Point} bend @param {Point} b @param {string[]} ends */
  const badness = (a, bend, b, ends) => overlapWithTidy(a, bend) + overlapWithTidy(bend, b) + 40 * (grazed(a, bend, ends) + grazed(bend, b, ends))
  for (const r of routes) {
    if (r.id in TIDY_ROUTES) continue
    const seq = sequence(r.id)
    for (let k = 1; k < seq.length; k++) {
      const from = nth(seq, k - 1), to = nth(seq, k)
      if (covered.has(`${r.id}|${from}|${to}`)) continue
      const p = get(from), q = get(to), dx = q[0] - p[0], dy = q[1] - p[1]
      const d = Math.min(Math.abs(dx), Math.abs(dy))
      if (d < .1 || Math.abs(Math.abs(dx) - Math.abs(dy)) < .1) continue
      /** @type {Point} */
      const diagonalFirst = [p[0] + Math.sign(dx) * d, p[1] + Math.sign(dy) * d]
      /** @type {Point} */
      const straightFirst = [q[0] - Math.sign(dx) * d, q[1] - Math.sign(dy) * d]
      const useStraight = badness(p, straightFirst, q, [from, to]) < badness(p, diagonalFirst, q, [from, to])
      if (useStraight) addCorner(r.id, from, straightFirst)
      const bend = useStraight ? straightFirst : diagonalFirst
      tidySegments.push([p, bend], [bend, q])
    }
  }

  return { positions: pos, corners }
}
