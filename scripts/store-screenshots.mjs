/// <reference lib="dom" />
// 스토어 등록용 휴대폰 스크린샷(1080×1920, 9:16)을 만든다.
// 출시 빌드와 같이 공유를 숨긴 웹 앱에 예시 기록을 채우고, 사진은 캔버스로 그린 풍경으로 대신한다
// (실제 사진·타인 저작물을 쓰지 않기 위해). 실행: node scripts/store-screenshots.mjs
import { spawn } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const output = resolve('docs/store/screenshots')
await mkdir(output, { recursive: true })
const port = '5191',
  base = 'http://127.0.0.1:' + port
const server = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', port, '--strictPort'],
  {
    windowsHide: true,
    stdio: 'ignore',
    env: { ...process.env, VITE_STORAGE_BACKEND: 'local', VITE_SHARING: 'off' }
  }
)
// 역 이름 검색의 첫 결과가 그 역이 되는 이름만 쓴다. [역, 날짜, 장소, 이야기, 사진 팔레트]
/** @type {[string, string, string, string, number][]} */
const memories = [
  ['성수', '2026-11-29', '성수 카페 골목', '창가 자리에서 오래 이야기했다. 다음엔 아침에 오기.', 0],
  ['서울숲', '2026-11-08', '서울숲 산책', '은행잎이 다 떨어지기 직전. 바람이 차가웠다.', 1],
  ['홍대입구', '2026-10-25', '연남동 골목', '처음 가 본 책방에서 엽서를 샀다.', 2],
  ['합정', '2026-10-11', '합정 한강 노을', '해가 질 때까지 앉아 있었다.', 3],
  ['을지로3가', '2026-09-20', '을지로 노포', '줄 서서 먹은 만둣국. 그럴 만했다.', 4],
  ['경복궁', '2026-09-06', '경복궁 야간 개장', '불 켜진 처마가 예뻤다.', 5],
  ['혜화', '2026-08-23', '대학로 연극', '소극장 맨 앞줄. 배우와 눈이 마주쳤다.', 0],
  ['잠실', '2026-08-09', '석촌호수 한 바퀴', '호수를 두 바퀴 돌고 야경까지.', 1],
  ['여의도', '2026-07-19', '여의도 피크닉', '돗자리 펴고 낮잠. 햇볕이 좋았다.', 2],
  ['이태원', '2026-06-28', '이태원 브런치', '오랜만에 친구들과.', 3],
  ['강남', '2026-06-14', '강남 전시', '사진전 보고 나와서 한참 걸었다.', 4],
  ['왕십리', '2026-05-30', '왕십리 곱창', '비 오는 날의 곱창.', 5],
  ['신촌', '2026-05-16', '신촌 옛 동네', '학교 앞 분식집이 아직 있었다.', 0],
  ['광화문', '2026-04-25', '광화문 봄길', '벚꽃이 조금 남아 있었다.', 1],
  ['노원', '2026-04-04', '불암산 입구', '처음 올라 본 동네 산.', 2],
  ['고속터미널', '2026-03-21', '꽃시장', '작은 화분 하나 들고 귀가.', 3],
  ['사당', '2026-03-07', '관악산 등산', '정상에서 먹은 김밥.', 4],
  ['망원', '2026-02-14', '망원시장', '고로케 두 개, 닭강정 한 컵.', 5],
  ['종로3가', '2026-01-31', '익선동 한옥 카페', '창살 사이로 들어오는 빛.', 0],
  ['압구정', '2026-01-10', '한강 겨울 산책', '강바람이 매서웠다.', 1]
]
let browser
try {
  for (let i = 0; i < 100; i++) {
    try {
      if ((await fetch(base)).ok) break
    } catch {}
    await new Promise((r) => setTimeout(r, 300))
  }
  browser = await chromium.launch()
  const context = await browser.newContext({
    viewport: { width: 360, height: 640 },
    deviceScaleFactor: 3,
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    colorScheme: 'light'
  })
  const page = await context.newPage()
  page.setDefaultTimeout(30000)
  await page.goto(base)
  await page.getByRole('heading', { name: '오늘의 발자취는 어디인가요' }).waitFor()
  const tab = (/** @type {string} */ name) =>
    page.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name, exact: true }).click()
  for (const [station, date, place, note, palette] of [...memories].reverse()) {
    await tab('지도')
    await page.getByRole('textbox', { name: '역 이름 검색' }).fill(station)
    await page.locator('.local-results button').first().click()
    await page.getByRole('button', { name: '이 역에 기록 남기기 ＋', exact: true }).click()
    await page.getByLabel('방문 날짜').fill(date)
    await page.getByLabel('장소 이름', { exact: false }).fill(place)
    await page.getByLabel('기억할 이야기', { exact: false }).fill(note)
    await page.getByLabel('사진 파일 선택').evaluate(
      async (input, { palette, count }) => {
        // 하늘·해·겹친 언덕과 건물 실루엣으로 된 단순한 풍경. 팔레트마다 시간대가 다르다.
        /** @type {[string, string, string, string[]][]} */
        const palettes = [
          ['#ffd9a8', '#ff9f7a', '#f2c14e', ['#7a5c61', '#5b4450', '#3d2f3a']],
          ['#cfe8f3', '#9cc9e0', '#fff4c2', ['#8fb3a0', '#6b9080', '#3f5e5a']],
          ['#fde2e4', '#e8c1d8', '#fff1b8', ['#b8a1c9', '#8d7aa8', '#5e4f78']],
          ['#ffb88c', '#de6262', '#ffe29a', ['#5c4a72', '#3e3458', '#241f3a']],
          ['#e8f0d8', '#c6dbb2', '#fff7cf', ['#9bbf85', '#6f9b5c', '#4a6b3f']],
          ['#1f2a44', '#3b4a6b', '#ffe98a', ['#2c3550', '#1d2438', '#121726']]
        ]
        const transfer = new DataTransfer()
        for (let n = 0; n < count; n++) {
          const [top, bottom, sun, layers] = palettes[(palette + n) % palettes.length]
          const canvas = new OffscreenCanvas(1600, 1200),
            ctx = /** @type {OffscreenCanvasRenderingContext2D} */ (canvas.getContext('2d'))
          const sky = ctx.createLinearGradient(0, 0, 0, 1200)
          sky.addColorStop(0, top)
          sky.addColorStop(1, bottom)
          ctx.fillStyle = sky
          ctx.fillRect(0, 0, 1600, 1200)
          ctx.fillStyle = sun
          ctx.beginPath()
          ctx.arc(1100 - n * 300, 430 + n * 40, 120, 0, Math.PI * 2)
          ctx.fill()
          layers.forEach((color, layer) => {
            ctx.fillStyle = color
            const floor = 760 + layer * 150
            if (layer === 1) {
              for (let x = 0; x < 1600; x += 90) {
                const h = 120 + ((x * 37 + n * 53 + palette * 19) % 260)
                ctx.fillRect(x, floor - h, 78, h + 600)
              }
            } else {
              ctx.beginPath()
              ctx.moveTo(0, 1200)
              for (let x = 0; x <= 1600; x += 40)
                ctx.lineTo(x, floor - 60 * Math.sin((x / 1600) * Math.PI * (2 + layer) + n + palette))
              ctx.lineTo(1600, 1200)
              ctx.fill()
            }
          })
          const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })
          transfer.items.add(new File([blob], `scene-${n}.jpg`, { type: 'image/jpeg' }))
        }
        ;(/** @type {HTMLInputElement} */ (input)).files = transfer.files
        input.dispatchEvent(new Event('change', { bubbles: true }))
      },
      { palette, count: palette % 2 ? 3 : 2 }
    )
    await page.getByAltText('첨부 사진 1').waitFor()
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await page.getByRole('dialog').getByRole('heading', { name: place, exact: true }).waitFor()
    await page.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).first().click()
  }
  const shot = async (/** @type {string} */ name) => {
    // 저장 알림이 사라진 뒤에 찍는다.
    await page.locator('.local-toast').waitFor({ state: 'detached', timeout: 10000 })
    await page.waitForTimeout(600)
    await page.screenshot({ path: resolve(output, name) })
    console.log('saved', name)
  }
  // 1. 노선도 전체: 다녀온 역이 노랗게 찍힌 모습
  // 역 시트가 열려 있으면 확대 단추가 숨으므로 먼저 닫는다.
  const overview = async () => {
    await tab('지도')
    if (await page.locator('.local-sheet:not(.local-start)').count()) await page.keyboard.press('Escape')
    await page.getByRole('button', { name: '지도 전체 보기' }).click()
    await page.getByRole('button', { name: '지도 확대' }).click()
  }
  await overview()
  await shot('01-map.png')
  // 2. 역을 고르면 스탬프와 그 역의 기록이 시트로 (확대 상태라 다녀온 역은 사진 핀)
  await page.getByRole('textbox', { name: '역 이름 검색' }).fill('성수')
  await page.locator('.local-results button').first().click()
  await shot('02-station-sheet.png')
  // 3. 기록 목록 (백업 알림 카드는 '나중에'로 접어 둔다. 웹 문구라 앱 화면과도 다르다.)
  await tab('기록')
  await page.getByRole('button', { name: '나중에', exact: true }).click()
  await shot('03-records.png')
  // 4. 사진 모아보기
  await page.getByRole('radio', { name: '사진' }).click().catch(async () => {
    await page.getByRole('button', { name: '사진', exact: true }).click()
  })
  await shot('04-photos.png')
  // 5. 기록 상세
  await page.getByRole('radio', { name: '목록' }).click().catch(async () => {
    await page.getByRole('button', { name: '목록', exact: true }).click()
  })
  await page
    .locator('.local-record')
    .filter({ has: page.getByRole('heading', { name: '성수 카페 골목', exact: true }) })
    .getByRole('button')
    .click()
  await shot('05-detail.png')
  await page.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).first().click()
  // 6. 다크 모드 노선도
  await tab('내 정보')
  await page.getByRole('button', { name: '다크', exact: true }).click()
  await overview()
  await shot('06-map-dark.png')
  // 7. 그래픽 이미지(1024×500): 앱 글꼴·토큰을 그대로 쓰려고 같은 페이지의 body만 바꿔 그린다.
  const mark = await readFile(resolve('design/app-icon.svg'), 'utf8')
  const feature = await browser.newPage({ viewport: { width: 1024, height: 500 }, deviceScaleFactor: 1 })
  await feature.goto(base)
  await feature.getByRole('heading', { name: '오늘의 발자취는 어디인가요' }).waitFor()
  await feature.evaluate((svg) => {
    document.documentElement.classList.remove('dark')
    document.body.innerHTML = `
      <div style="position:fixed;inset:0;display:flex;align-items:center;gap:56px;padding:0 88px;
        background:var(--color-accent);font-family:var(--font-sans);color:#1d1d1b">
        <div style="width:220px;height:220px;flex:none;border-radius:48px;background:#fff8d6;
          display:grid;place-items:center">
          <div style="width:200px;height:200px">${svg}</div>
        </div>
        <div>
          <div style="font-size:72px;font-weight:800;letter-spacing:-0.02em">동네 발자취</div>
          <div style="margin-top:18px;font-size:32px;font-weight:500;line-height:1.4">
            다녀온 역을 노선도에 채우고<br>사진과 일기로 남기는 나만의 기록
          </div>
        </div>
      </div>`
    // 108dp 격자에서 표시는 가운데보다 조금 아래·오른쪽에 있어, 표시가 차지한 영역 중심으로 잘라 둔다.
  }, mark.replace('viewBox="0 0 108 108"', 'viewBox="15.5 18.5 74 74" width="100%" height="100%"'))
  await feature.waitForTimeout(400)
  await feature.screenshot({ path: resolve(output, '..', 'feature-graphic.png') })
  console.log('saved feature-graphic.png')
} catch (error) {
  await browser?.contexts()[0]?.pages()[0]?.screenshot({ path: resolve('tmp/store-fail.png') })
  throw error
} finally {
  await browser?.close()
  server.kill()
}
