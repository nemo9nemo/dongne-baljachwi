import { spawn } from 'node:child_process'
import { mkdtemp, mkdir, rm, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'

await mkdir('tmp', { recursive: true })
const directory = await mkdtemp(resolve('tmp/local-test-'))
const port = process.env.TEST_LOCAL_PORT || '5183',
  base = 'http://127.0.0.1:' + port
const server = spawn(
  process.execPath,
  ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', port, '--strictPort'],
  {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      VITE_STORAGE_BACKEND: 'local',
      SHARE_STATE_PATH: resolve(directory, 'sharing.json')
    }
  }
)
let output = ''
server.stdout.on('data', (value) => (output += value))
server.stderr.on('data', (value) => (output += value))
let browser,
  passed = 0
const errors = []
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==',
  'base64'
)
async function check(name, action) {
  await action()
  passed++
  console.log('PASS ' + name)
}
async function pageFor(context) {
  const page = await context.newPage()
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('dialog', (dialog) => void dialog.accept())
  await page.goto(base)
  await page.getByRole('heading', { name: '오늘의 발자취는 어디인가요' }).waitFor()
  return page
}
const overflowOf = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth)
async function tab(page, name) {
  await page
    .getByRole('navigation', { name: '주 메뉴' })
    .getByRole('button', { name, exact: true })
    .click()
}
async function close(page) {
  await page.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).last().click()
}
async function makeRecord(page, title, photo = false, date = null) {
  await tab(page, '지도')
  await page.getByRole('textbox', { name: '역 이름 검색' }).fill('성수')
  await page.locator('.local-results button').first().click()
  await page.getByRole('button', { name: '이 역에 기록 남기기 ＋', exact: true }).click()
  if (date) await page.getByLabel('방문 날짜').fill(date)
  await page.getByLabel('장소 이름', { exact: false }).fill(title)
  await page.getByLabel('기억할 이야기', { exact: false }).fill('사진과 함께 남긴 실제 기기 기록')
  if (photo) {
    await page
      .getByLabel('사진 파일 선택')
      .setInputFiles({ name: 'memory.png', mimeType: 'image/png', buffer: png })
    await page.getByAltText('첨부 사진 1').waitFor()
  }
  await page.getByRole('button', { name: '저장', exact: true }).click()
  await page.getByRole('dialog').getByRole('heading', { name: title, exact: true }).waitFor()
  await close(page)
}
async function visiblePhoto(page) {
  await page.locator('.local-record img').first().waitFor()
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.local-record img')].some(
      (image) => image.complete && image.naturalWidth > 0
    )
  )
}
async function connect(host, guest) {
  await tab(host, '내 정보')
  await host.getByRole('button', { name: '이 맵의 공유 코드 만들기' }).click()
  const code = (await host.getByLabel('공유 코드', { exact: true }).textContent()).trim()
  await tab(guest, '내 정보')
  await guest.getByLabel('초대받은 공유 코드').fill(code)
  await guest.getByRole('button', { name: '코드로 연결 요청' }).click()
  await host.getByTestId('pair-phrase').waitFor()
  await host.getByRole('button', { name: '이 기기 연결 허용' }).click()
  await guest
    .getByText('최신 기록과 사진을 기기에 저장했어요.', { exact: true })
    .waitFor({ timeout: 60000 })
}
async function edit(page, title) {
  await tab(page, '기록')
  await page
    .locator('.local-record')
    .filter({ has: page.getByRole('heading', { name: title, exact: true }) })
    .getByRole('button')
    .click()
  await page.getByRole('dialog').getByRole('button', { name: '수정', exact: true }).click()
}
try {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (server.exitCode !== null) throw new Error(output)
    try {
      if ((await fetch(base)).ok) break
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100))
    if (attempt === 99) throw new Error('Vite 준비 실패: ' + output)
  }
  browser = await chromium.launch({
    headless: true,
    channel: process.env.TEST_BROWSER_CHANNEL || 'msedge'
  })
  const hostContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } }),
    guestContext = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const host = await pageFor(hostContext),
    guest = await pageFor(guestContext)
  let downloadPath
  await check('로그인 없이 시작하고 Supabase 요청 없음', async () => {
    const requests = []
    hostContext.on('request', (request) => requests.push(request.url()))
    await host.reload()
    await host.getByRole('button', { name: '첫 기록 남기기 ＋' }).waitFor()
    assert(!requests.some((url) => url.includes('supabase.co') || url.includes('/auth/v1/')))
  })
  await check('실제 사진 전처리·기기 저장·재시작 후 복원', async () => {
    await makeRecord(host, '성수 첫 기억', true)
    await host.reload()
    await tab(host, '기록')
    await host.getByRole('heading', { name: '성수 첫 기억', exact: true }).waitFor()
    await visiblePhoto(host)
    await host.screenshot({ path: resolve(directory, 'desktop.png'), fullPage: true })
    await tab(host, '지도')
    await host.getByRole('textbox',{name:'역 이름 검색'}).fill('성수')
    await host.locator('.local-results button').first().click()
    await host.waitForTimeout(200)
    await host.screenshot({path:resolve(directory,'map-desktop.png'),fullPage:true})
  })
  await check('암호화 전체 백업 생성', async () => {
    await tab(host, '내 정보')
    await host.getByRole('button', { name: '암호화 백업·복원 열기' }).click()
    await host.getByLabel('백업 암호', { exact: true }).fill('test-passphrase-2026')
    const promise = host.waitForEvent('download')
    await host.getByRole('button', { name: '전체 맵·사진 백업 파일 만들기' }).click()
    const download = await promise
    downloadPath = resolve(directory, 'backup.baljachwi')
    await download.saveAs(downloadPath)
    await host.getByText('암호화 백업 파일을 만들었어요.', { exact: false }).waitFor()
  })
  /** @param {string} password @param {Uint8Array} salt @param {number} iterations */
  const backupKey = async (password, salt, iterations) => {
    const { subtle } = globalThis.crypto
    return subtle.deriveKey(
      { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
      await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']),
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  }
  /**
   * 앱이 만든 현재 형식(BALJENC2, 60만 회) 백업을 풀어 평문(BALJ0001 + 목록 길이 + 목록 + 사진)을 돌려준다.
   * @param {string} source @param {string} password
   */
  async function decryptBackup(source, password) {
    const file = await readFile(source)
    assert.equal(file.subarray(0, 8).toString(), 'BALJENC2')
    const header = file.subarray(0, 36)
    const plain = await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv: header.subarray(24, 36), additionalData: header },
      await backupKey(password, header.subarray(8, 24), 600_000), file.subarray(36))
    return { header, plain: Buffer.from(plain) }
  }
  /**
   * 앱이 만든 BALJENC2(60만 회) 백업을 이전 형식 BALJENC1(31만 회)로 다시 암호화한다.
   * 업데이트 전에 만든 백업도 계속 복원되는지 확인하려는 것이다.
   * @param {string} source @param {string} password @param {string} target
   */
  async function toLegacyBackup(source, password, target) {
    const { subtle } = globalThis.crypto
    const { header, plain } = await decryptBackup(source, password)
    const legacy = Buffer.concat([Buffer.from('BALJENC1'), header.subarray(8, 36)])
    const encrypted = await subtle.encrypt({ name: 'AES-GCM', iv: legacy.subarray(24, 36), additionalData: legacy },
      await backupKey(password, legacy.subarray(8, 24), 310_000), plain)
    await writeFile(target, Buffer.concat([legacy, Buffer.from(encrypted)]))
  }
  await check('다른 기기에 사진 포함 백업 복원·잘못된 암호는 원본 보존·이전 형식 백업을 다시 복원해도 중복 없음', async () => {
    await tab(guest, '내 정보')
    await guest.getByRole('button', { name: '암호화 백업·복원 열기' }).click()
    await guest.getByLabel('복원할 백업 파일').setInputFiles(downloadPath)
    await guest.getByLabel('백업 암호', { exact: true }).fill('wrong-passphrase')
    await guest.getByRole('button', { name: '백업에서 복원', exact: true }).click()
    await guest.getByRole('dialog').getByRole('alert').waitFor()
    await guest.getByLabel('백업 암호', { exact: true }).fill('test-passphrase-2026')
    await guest.getByRole('button', { name: '백업에서 복원', exact: true }).click()
    await guest.getByText(/^기록 [1-9]\d*개를 복원했어요\.$/).waitFor()
    const maps = guest.getByLabel('현재 맵', { exact: true }).locator('option')
    const count = await maps.count()
    // 같은 백업을 다시 복원하면 앞서 복원한 맵에 합쳐지고 기록은 두 벌이 되지 않는다(QA #3).
    // 이번에는 이전 형식(BALJENC1)으로 다시 암호화한 파일을 써서 하위 호환도 함께 확인한다.
    const legacyPath = resolve(directory, 'backup-legacy.baljachwi')
    await toLegacyBackup(downloadPath, 'test-passphrase-2026', legacyPath)
    await guest.getByRole('button', { name: '암호화 백업·복원 열기' }).click()
    await guest.getByLabel('복원할 백업 파일').setInputFiles(legacyPath)
    await guest.getByLabel('백업 암호', { exact: true }).fill('test-passphrase-2026')
    await guest.getByRole('button', { name: '백업에서 복원', exact: true }).click()
    await guest.getByText(/^기록 0개를 복원했어요\. 이미 있는 기록 [1-9]\d*개는 그대로 두었어요\.$/).waitFor()
    assert.equal(await maps.count(), count)
    await tab(guest, '기록')
    await visiblePhoto(guest)
    await guest.screenshot({ path: resolve(directory, 'mobile.png'), fullPage: true })
    await tab(guest, '지도')
    await guest.getByRole('textbox',{name:'역 이름 검색'}).fill('성수')
    await guest.locator('.local-results button').first().click()
    await guest.waitForTimeout(200)
    await guest.screenshot({path:resolve(directory,'map-mobile.png'),fullPage:true})
  })
  await check('공유 코드 승인 후 실제 WebRTC 사진 전송', async () => {
    await host.getByRole('button', { name: '이 맵의 공유 코드 만들기' }).click()
    const code = (await host.getByLabel('공유 코드', { exact: true }).textContent()).trim()
    await tab(guest, '내 정보')
    await guest.getByLabel('초대받은 공유 코드').fill(code)
    await guest.getByRole('button', { name: '코드로 연결 요청' }).click()
    await host.getByTestId('pair-phrase').waitFor()
    await guest.getByTestId('pair-phrase').waitFor()
    assert.equal(
      await host.getByTestId('pair-phrase').textContent(),
      await guest.getByTestId('pair-phrase').textContent()
    )
    await host.getByRole('button', { name: '이 기기 연결 허용' }).click()
    await guest
      .getByText('최신 기록과 사진을 기기에 저장했어요.', { exact: true })
      .waitFor({ timeout: 60000 })
    await tab(guest, '기록')
    await visiblePhoto(guest)
    assert.equal(
      await guest.getByRole('button', { name: '기록 남기기 ＋', exact: true }).count(),
      0
    )
  })
  await check('원본 변경을 받은 맵에 동기화', async () => {
    await makeRecord(host, '추가한 두 번째 기록')
    await tab(host, '기록')
    await guest
      .getByRole('heading', { name: '추가한 두 번째 기록', exact: true })
      .waitFor({ timeout: 30000 })
  })
  await check('해제하면 양쪽 개인 맵·사진 보존·독립 수정', async () => {
    await tab(guest, '내 정보')
    await guest.getByRole('button', { name: '연결 끊고 개인 맵으로' }).click()
    await guest.getByRole('alertdialog').getByRole('button', { name: '연결 끊기', exact: true }).click()
    await guest.getByText('독립된 개인 맵이에요.', { exact: false }).waitFor()
    await host.getByText('독립된 개인 맵이에요.', { exact: false }).waitFor({ timeout: 20000 })
    await makeRecord(guest, '해제 뒤 나만의 기록')
    await tab(guest, '기록')
    await visiblePhoto(guest)
    await tab(host, '기록')
    assert.equal(
      await host.getByRole('heading', { name: '해제 뒤 나만의 기록', exact: true }).count(),
      0
    )
    await host.reload()
    await guest.reload()
    await tab(host, '기록')
    await tab(guest, '기록')
    await guest.getByRole('heading', { name: '해제 뒤 나만의 기록', exact: true }).waitFor()
    await visiblePhoto(guest)
    await visiblePhoto(host)
  })
  await check('모바일 가로 넘침·런타임 오류 없음', async () => {
    assert.equal(
      await guest.evaluate(() => document.documentElement.scrollWidth > innerWidth),
      false
    )
    assert.deepEqual(errors, [])
  })
  await check('다른 탭의 수정과 충돌하면 덮어쓰지 않음', async () => {
    const other = await pageFor(hostContext)
    await edit(host, '성수 첫 기억')
    await edit(other, '성수 첫 기억')
    await host.getByLabel('기억할 이야기', { exact: false }).fill('먼저 저장한 최신 기록')
    await host.getByRole('button', { name: '저장', exact: true }).click()
    await close(host)
    await other.getByLabel('기억할 이야기', { exact: false }).fill('덮어쓰면 안 되는 오래된 수정')
    await other.getByRole('button', { name: '저장', exact: true }).click()
    await other.getByRole('dialog').getByRole('alert').waitFor()
    await close(other)
    // 쓰던 내용이 있으면 나가기 전에 확인한다(브라우저 confirm 대신 앱 대화상자).
    await other.getByRole('alertdialog').getByRole('button', { name: '나가기', exact: true }).click()
    await other.getByRole('dialog').getByText('먼저 저장한 최신 기록', { exact: true }).waitFor()
    await other.close()
  })
  await check('큰 맵 전송·비공개 맵 격리·페이지 재시작 후 재연결', async () => {
    await host.evaluate(async () => {
      const { mutate } = await import('/src/local/storage.ts')
      await mutate((state) => {
        const map = state.maps.find((map) => map.id === state.selectedMapId),
          sample = map.records[0]
        map.records.push(
          ...Array.from({ length: 80 }, (_, index) => ({
            ...sample,
            id: crypto.randomUUID(),
            place: '큰 맵 기록 ' + index,
            note: '긴 이야기'.repeat(120),
            photos: [],
            date: '2020-01-01',
            createdAt: '2020-01-01T00:00:00.000Z'
          }))
        )
        map.revision++
        state.maps.push({
          id: crypto.randomUUID(),
          title: '공유하지 않는 맵',
          revision: 0,
          share: null,
          records: [
            {
              ...sample,
              id: crypto.randomUUID(),
              place: '전송되면 안 되는 비공개 기록',
              photos: []
            }
          ]
        })
      })
    })
    await connect(host, guest)
    await tab(guest, '기록')
    await guest.getByText('기록 82개', { exact: true }).waitFor()
    assert.equal(
      await guest
        .getByRole('heading', { name: '전송되면 안 되는 비공개 기록', exact: true })
        .count(),
      0
    )
    await guest.getByRole('button', { name: '기록 더 보기' }).click()
    await guest.getByRole('heading', { name: '큰 맵 기록 0', exact: true }).waitFor()
    await guest.reload()
    await host.reload()
    await makeRecord(host, '재연결 뒤의 기록')
    await tab(guest, '기록')
    await guest
      .getByRole('heading', { name: '재연결 뒤의 기록', exact: true })
      .waitFor({ timeout: 60000 })
  })
  await check('사진 전송 중단은 마지막 완전한 맵을 보존하고 재시도 가능', async () => {
    await host.evaluate(() => {
      window.originalDataSend = RTCDataChannel.prototype.send
      RTCDataChannel.prototype.send = function (data) {
        if (data instanceof ArrayBuffer) return
        return window.originalDataSend.call(this, data)
      }
    })
    await makeRecord(host, '전송 중단 사진', true)
    await guest
      .getByText('사진을 끝까지 받지 못했어요.', { exact: false })
      .first()
      .waitFor({ timeout: 30000 })
    assert.equal(
      await guest.getByRole('heading', { name: '전송 중단 사진', exact: true }).count(),
      0
    )
    await host.evaluate(() => {
      RTCDataChannel.prototype.send = window.originalDataSend
      delete window.originalDataSend
    })
    await tab(host, '내 정보')
    await host.getByRole('button', { name: '연결 다시 시도' }).click()
    await guest
      .getByRole('heading', { name: '전송 중단 사진', exact: true })
      .waitFor({ timeout: 60000 })
  })
  await check('받은 공유 맵은 수정·삭제·작성 버튼을 숨김', async () => {
    await tab(guest, '기록')
    assert.equal(await guest.getByRole('button', { name: '기록 남기기 ＋' }).count(), 0)
    await guest
      .locator('.local-record')
      .filter({ has: guest.getByRole('heading', { name: '전송 중단 사진', exact: true }) })
      .getByRole('button')
      .click()
    const detail = guest.getByRole('dialog')
    await detail.getByRole('heading', { name: '전송 중단 사진', exact: true }).waitFor()
    assert.equal(await detail.getByRole('button', { name: '수정', exact: true }).count(), 0)
    assert.equal(await detail.getByRole('button', { name: '더보기' }).count(), 0)
    await close(guest)
    await tab(guest, '지도')
    await guest.getByRole('textbox', { name: '역 이름 검색' }).fill('성수')
    await guest.locator('.local-results button').first().click()
    await guest.getByText('번 방문', { exact: false }).first().waitFor()
    assert.equal(await guest.getByRole('button', { name: '이 역에 기록 남기기 ＋' }).count(), 0)
    // AC-11 (스펙 18 R-04): 받은 공유 맵도 그 맵의 기록으로 진척을 보인다. 이 맵 기록은 모두 성수(2호선)다.
    const line2 = guest.getByRole('group', { name: '노선 선택' }).getByRole('button', { name: /^2호선, \d+역 중 1역$/ })
    await line2.waitFor({ state: 'attached' })
    await tab(guest, '내 정보')
    const rows = guest.getByRole('region', { name: '노선별 진척' }).getByRole('listitem')
    await rows.first().waitFor()
    assert.deepEqual(
      (await rows.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')))).map((label) => /^2호선, \d+역 중 1역$/.test(label)),
      [true]
    )
    // AC-21 (스펙 18 R-11): 받은 공유 맵의 지난 오늘 카드는 그 맵 기록만 보이고, 누르면 읽기 전용 상세가 열린다.
    // 받는 기기의 개인 맵에도 같은 날 기록을 넣어 두고, 그 기록이 섞이지 않는지 본다.
    // 기록을 만든 뒤 카드를 확인하기 전에 자정을 넘기면 대상이 바뀌므로, 받는 쪽 날짜를 지금으로 고정한다(타이머는 그대로 돈다).
    await guest.clock.setFixedTime(new Date())
    const lastYear = await guest.evaluate(() => {
      const now = new Date(), pad = (n) => String(n).padStart(2, '0')
      // 오늘이 2월 29일이면 작년에는 그날이 없으므로 4년 전을 쓴다.
      const ago = now.getMonth() === 1 && now.getDate() === 29 ? 4 : 1
      return `${now.getFullYear() - ago}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
    })
    await guest.evaluate(async (date) => {
      const { mutate } = await import('/src/local/storage.ts')
      await mutate((state) => {
        const shared = state.maps.find((map) => map.share?.role === 'guest')
        const personal = state.maps.find((map) => map.share?.role !== 'guest')
        if (!shared || !personal) throw new Error('받은 공유 맵과 개인 맵이 모두 있어야 한다')
        personal.records.push({ ...shared.records[0], id: crypto.randomUUID(), date, place: '개인 맵 작년 오늘', photos: [] })
      })
    }, lastYear)
    await makeRecord(host, '공유 맵 작년 오늘', false, lastYear)
    await tab(guest, '기록')
    await guest.getByRole('heading', { name: '공유 맵 작년 오늘', exact: true }).waitFor({ timeout: 30000 })
    const memories = guest.getByRole('region', { name: '지난 오늘의 발자취' })
    await memories.waitFor()
    const memoryItems = memories.getByRole('listitem').getByRole('button')
    assert.deepEqual(
      (await memoryItems.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label')))).map((label) => label.endsWith(', 공유 맵 작년 오늘')),
      [true]
    )
    await memoryItems.first().click()
    const memoryDetail = guest.getByRole('dialog')
    await memoryDetail.getByRole('heading', { name: '공유 맵 작년 오늘', exact: true }).waitFor()
    assert.equal(await memoryDetail.getByRole('button', { name: '수정', exact: true }).count(), 0)
    assert.equal(await memoryDetail.getByRole('button', { name: '더보기' }).count(), 0)
    await close(guest)
  })
  await check('연결 서버가 끊겨도 개인 맵 전환하고 복귀 후 상대에게 해제 전달', async () => {
    await guestContext.route('**/api/device-share/**', (route) => route.abort())
    await tab(guest, '내 정보')
    await guest.getByRole('button', { name: '연결 끊고 개인 맵으로' }).click()
    await guest.getByRole('alertdialog').getByRole('button', { name: '연결 끊기', exact: true }).click()
    await guest.getByText('독립된 개인 맵이에요.', { exact: false }).waitFor()
    await guest.getByText('상대에게 해제 사실을 전달하려면', { exact: false }).waitFor()
    await guestContext.unroute('**/api/device-share/**')
    await guest.evaluate(() => dispatchEvent(new Event('online')))
    await host.getByText('독립된 개인 맵이에요.', { exact: false }).waitFor({ timeout: 20000 })
    await tab(guest, '기록')
    await visiblePhoto(guest)
    assert.deepEqual(errors, [])
  })
  // 개편 화면 시나리오는 공유 상태와 섞이지 않도록 새 기기(빈 저장소)에서 돌린다.
  const soloContext = await browser.newContext({ viewport: { width: 360, height: 780 } })
  const solo = await pageFor(soloContext)
  const overflow = () => solo.evaluate(() => document.documentElement.scrollWidth > innerWidth)
  await check('첫 사용 카드에서 역을 고르고 하단 탭으로 화면 전환', async () => {
    await solo.getByRole('heading', { name: '어느 역에서 시작할까요?' }).waitFor()
    await solo.locator('.local-start-stations').getByRole('button', { name: '강남', exact: true }).click()
    await solo.getByText('미방문', { exact: true }).waitFor()
    assert.equal(await solo.getByRole('heading', { name: '어느 역에서 시작할까요?' }).count(), 0)
    for (const [name, hash] of [['기록', '#timeline'], ['내 정보', '#settings'], ['지도', '#map']]) {
      await tab(solo, name)
      await solo.waitForFunction((value) => location.hash === value, hash)
      assert.equal(await overflow(), false, name + ' 탭 가로 넘침')
      if (name === '내 정보') {
        // AC-09 (스펙 18 R-07): 기록 0개면 노선별 진척에는 빈 상태 문구 하나만 있다.
        const section = solo.getByRole('region', { name: '노선별 진척' })
        await section.getByText('역을 기록하면 노선별로 얼마나 채웠는지 보여요.', { exact: true }).waitFor()
        assert.equal(await section.getByRole('listitem').count(), 0)
      }
    }
  })
  await check('화면 모드 선택이 재시작 후에도 유지', async () => {
    await tab(solo, '내 정보')
    await solo.getByRole('group', { name: '화면 모드' }).getByRole('button', { name: '다크' }).click()
    await solo.reload()
    // 내 정보(#settings)에서 다시 열리므로 그 화면 제목을 기다린다.
    await solo.getByRole('heading', { name: '내 정보', exact: true }).waitFor()
    assert.equal(await solo.evaluate(() => document.documentElement.classList.contains('dark')), true)
    await tab(solo, '내 정보')
    const dark = solo.getByRole('group', { name: '화면 모드' }).getByRole('button', { name: '다크' })
    assert.equal(await dark.getAttribute('aria-pressed'), 'true')
    await solo.screenshot({ path: resolve(directory, 'settings-dark-360.png'), fullPage: true })
    await solo.getByRole('group', { name: '화면 모드' }).getByRole('button', { name: '라이트' }).click()
    assert.equal(await solo.evaluate(() => document.documentElement.classList.contains('light')), true)
  })
  await check('기록 작성 중 입력칸의 Enter는 저장하지 않고, 역 검색의 Enter는 첫 결과를 고름', async () => {
    await tab(solo, '지도')
    await solo.getByRole('textbox', { name: '역 이름 검색' }).fill('성수')
    await solo.locator('.local-results button').first().click()
    await solo.getByRole('button', { name: '이 역에 기록 남기기 ＋', exact: true }).click()
    const editor = solo.getByRole('dialog')
    await editor.getByLabel('장소 이름', { exact: false }).fill('엔터 테스트')
    await editor.getByLabel('장소 이름', { exact: false }).press('Enter')
    const search = editor.getByLabel('기록할 역 검색')
    await search.fill('강남')
    await search.press('Enter')
    assert.equal(await search.inputValue(), '')
    await editor.getByText(/강남/).first().waitFor()
    // 저장됐다면 상세 화면으로 바뀌고 알림이 뜬다. 작성 화면이 그대로여야 한다.
    await editor.getByRole('heading', { name: '발자취 남기기' }).waitFor()
    assert.equal(await solo.getByRole('status').filter({ hasText: '저장했어요' }).count(), 0)
    await editor.getByRole('button', { name: '닫기', exact: true }).first().click()
    await solo.getByRole('alertdialog').getByRole('button', { name: '나가기', exact: true }).click()
    await tab(solo, '기록')
    await solo.getByRole('heading', { name: '아직 기록이 없어요' }).waitFor()
    assert.deepEqual(errors, [])
  })
  await check('기록 수정 중 뒤로가기는 확인 후 계속 쓰고, 저장·삭제가 화면에 반영', async () => {
    await makeRecord(solo, '수정 전 제목')
    await edit(solo, '수정 전 제목')
    await solo.getByLabel('장소 이름', { exact: false }).fill('수정 후 제목')
    await solo.goBack()
    const leave = solo.getByRole('alertdialog')
    await leave.getByRole('heading', { name: '수정한 내용이 사라져요' }).waitFor()
    await leave.getByRole('button', { name: '계속 쓰기', exact: true }).click()
    await solo.getByRole('button', { name: '저장', exact: true }).click()
    await solo.getByRole('status').filter({ hasText: '저장했어요' }).waitFor()
    const detail = solo.getByRole('dialog')
    await detail.getByRole('heading', { name: '수정 후 제목', exact: true }).waitFor()
    await detail.getByRole('button', { name: '더보기' }).click()
    await detail.getByRole('button', { name: '삭제', exact: true }).click()
    await solo.getByRole('alertdialog').getByRole('button', { name: '삭제', exact: true }).click()
    await solo.getByRole('status').filter({ hasText: '삭제했어요' }).waitFor()
    await tab(solo, '기록')
    await solo.getByRole('heading', { name: '아직 기록이 없어요' }).waitFor()
    assert.equal(await solo.evaluate(() => history.state?.dbjLayers ?? 0), 0)
    assert.equal(await overflow(), false)
    assert.deepEqual(errors, [])
  })
  await check('기록이 쌓이면 백업 알림을 띄우고, 지금 백업은 백업 창을 열고, 나중에는 다시 열어도 숨김', async () => {
    for (const title of ['백업 알림 1', '백업 알림 2', '백업 알림 3']) await makeRecord(solo, title)
    await tab(solo, '기록')
    const card = solo.getByRole('region', { name: '기록 3개가 이 브라우저에만 있어요' })
    await card.waitFor()
    assert.equal(await overflow(), false)
    await solo.screenshot({ path: resolve(directory, 'backup-reminder-360.png') })
    await card.getByRole('button', { name: '지금 백업', exact: true }).click()
    // 열린 백업 창이 나머지 화면을 보조기술에서 가리므로 탭 이동은 주소로 확인한다.
    await solo.getByRole('dialog').getByLabel('백업 암호', { exact: true }).waitFor()
    assert.equal(await solo.evaluate(() => location.hash), '#settings')
    await close(solo)
    await tab(solo, '기록')
    await card.getByRole('button', { name: '나중에', exact: true }).click()
    assert.equal(await card.count(), 0)
    await solo.reload()
    await solo.getByRole('heading', { name: '백업 알림 3', exact: true }).waitFor()
    assert.equal(await card.count(), 0)
    assert.deepEqual(errors, [])
  })
  await check('상세 ⋯ 메뉴는 바깥 클릭·Esc로 닫히고, 브라우저 앞으로 뒤에도 층이 바르게 닫힘', async () => {
    await tab(solo, '기록')
    const open = () =>
      solo
        .locator('.local-record')
        .filter({ has: solo.getByRole('heading', { name: '백업 알림 1', exact: true }) })
        .getByRole('button')
        .click()
    await open()
    const detail = solo.getByRole('dialog')
    const more = detail.getByRole('button', { name: '더보기' })
    await more.click()
    await detail.getByRole('heading', { name: '백업 알림 1', exact: true }).click()
    await detail.getByRole('button', { name: '삭제', exact: true }).waitFor({ state: 'detached' })
    await more.click()
    await solo.keyboard.press('Escape')
    await detail.getByRole('button', { name: '삭제', exact: true }).waitFor({ state: 'detached' })
    // Esc는 메뉴만 닫고 상세 층은 남겨야 한다.
    assert.equal(await detail.count(), 1)
    await solo.goBack()
    await detail.waitFor({ state: 'detached' })
    await solo.goForward()
    await open()
    await detail.getByRole('button', { name: '닫기', exact: true }).first().click()
    await detail.waitFor({ state: 'detached' })
    assert.equal(await solo.evaluate(() => history.state?.dbjLayers ?? 0), 0)
    assert.deepEqual(errors, [])
  })
  await check('내 정보에서 개인정보 처리방침을 앱 위 층으로 열고 닫음', async () => {
    await tab(solo, '내 정보')
    await solo.getByRole('link', { name: '개인정보 처리방침', exact: true }).click()
    const layer = solo.getByRole('dialog', { name: '개인정보 처리방침' })
    await layer.waitFor()
    const policy = solo.frameLocator('iframe[title="개인정보 처리방침 본문"]')
    await policy.getByRole('heading', { name: '한눈에 보기' }).waitFor()
    // 층 안에서 '돌아가기'를 누르면 앱이 겹쳐 뜨므로 숨겨져 있어야 한다. 개발 서버에서는 숨김 스타일이
    // 본문보다 늦게 붙어서, 순간 값을 보지 않고 숨겨질 때까지 기다린다.
    await policy.getByRole('link', { name: /돌아가기/ }).waitFor({ state: 'hidden', timeout: 10000 })
    assert.equal(solo.url().endsWith('#settings'), true)
    await solo.screenshot({ path: resolve(directory, 'privacy-360.png') })
    await solo.keyboard.press('Escape')
    await layer.waitFor({ state: 'detached' })
    // 공개 URL로 직접 열면 웹 사용자를 위한 돌아가기 링크가 보인다.
    const page = await solo.context().newPage()
    await page.goto(new URL('/privacy.html', solo.url()).href)
    await page.getByRole('link', { name: /돌아가기/ }).waitFor()
    await page.close()
    assert.deepEqual(errors, [])
  })
  // 스펙 18: 새 기기에서 첫 기록·지난 오늘·노선 완주를 확인한다.
  // 이 묶음이 여는 모든 창의 날짜를 같은 한국 시각 정오로 고정한다. 검사 도중 실제 자정을 넘겨도 준비한 "작년 오늘"
  // 기록이 어긋나지 않는다. setFixedTime은 날짜만 고정하고 타이머는 그대로 돌려 알림 시간 처리는 흔들리지 않는다.
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date())
  async function revisitContextOf() {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Seoul' })
    await context.clock.setFixedTime(new Date(`${today}T12:00:00+09:00`))
    return context
  }
  const revisitContext = await revisitContextOf()
  const revisit = await pageFor(revisitContext)
  // 스펙 18: 기대 역 수와 방문할 역은 노선 데이터에서 구한다. 자기부상에 역이 늘어도 검사가 따라간다.
  // 첫 역(용유)과 마지막 역(인천국제공항)은 검사 흐름이 이름으로 쓰고, 나머지는 데이터 순서대로 채운다.
  const maglev = await revisit.evaluate(async () => {
    const { catalog, lineGroupsOf } = await import('/src/local/catalog.ts')
    return catalog
      .filter((station) => lineGroupsOf(station.lineCodes).some((group) => group.id === 'line-maglev'))
      // 원천 이름에는 '역'이 붙어 있기도 하다. 검색·저장 도우미는 '역' 없는 이름을 쓴다.
      .map((station) => ({ code: station.code, name: station.name.replace(/역$/, '') }))
  })
  const maglevTotal = maglev.length
  const maglevLast = maglev.find((station) => station.name === '인천국제공항')
  assert(maglevLast && maglev.some((station) => station.name === '용유'), '자기부상 첫·마지막 역이 노선 데이터에 있어야 한다')
  /** 마지막 역을 뺀 자기부상 역 이름(용유가 먼저). */
  const maglevBeforeLast = ['용유', ...maglev.map((station) => station.name).filter((name) => name !== '용유' && name !== '인천국제공항')]
  const year = Number(today.slice(0, 4)), monthDay = today.slice(5)
  // 오늘이 2월 29일이면 1·3년 전에는 같은 날이 없으므로 윤년인 4·8년 전을 쓴다.
  const [nearAgo, farAgo] = monthDay === '02-29' ? [4, 8] : [1, 3]
  const near = `${year - nearAgo}-${monthDay}`, far = `${year - farAgo}-${monthDay}`
  const other = `${year - 1}-${monthDay === '01-01' ? '01-02' : '01-01'}`
  const ymdText = (date) => `${date.slice(0, 4)}년 ${Number(date.slice(5, 7))}월 ${Number(date.slice(8, 10))}일`
  /** 역을 골라 기록을 저장하고 저장 알림 문구를 돌려준다. page는 저장소가 막힌 기기 검사(AC-30)에서만 바꾼다. */
  async function saveAt(name, date, place, page = revisit) {
    await tab(page, '지도')
    await page.getByRole('textbox', { name: '역 이름 검색' }).fill(name)
    await page.locator('.local-results button').filter({ hasText: name }).first().click()
    await page.getByRole('button', { name: '이 역에 기록 남기기 ＋', exact: true }).click()
    const editor = page.getByRole('dialog')
    await editor.getByLabel('방문 날짜').fill(date)
    await editor.getByLabel('장소 이름', { exact: false }).fill(place)
    await editor.getByRole('button', { name: '저장', exact: true }).click()
    await editor.getByRole('heading', { name: place, exact: true }).waitFor()
    const text = (await page.locator('.local-toast').textContent()).trim()
    await close(page)
    return text
  }
  /** 스펙 18 §4.2: 기록 저장소에 있는 축하·카드 숨김 표시. */
  async function marksOf(page) {
    return page.evaluate(async () => (await import('/src/local/storage.ts')).getState().revisit)
  }
  async function untilMarks(page, ok) {
    for (let tries = 0; tries < 50; tries++) {
      if (ok(await marksOf(page))) return
      await page.waitForTimeout(100)
    }
    assert.fail(`표시 상태가 기대와 다름: ${JSON.stringify(await marksOf(page))}`)
  }
  /** 이전 버전 상태를 흉내 낸다: 기기 DB의 상태에서 revisit 칸을 지운다(앱 코드를 거치지 않고 직접). */
  async function stripRevisit(page) {
    await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open('dongne-baljachwi-device-v1')
          request.onerror = () => reject(request.error)
          request.onsuccess = () => {
            const db = request.result
            const transaction = db.transaction('state', 'readwrite')
            const store = transaction.objectStore('state')
            const read = store.get('current')
            read.onsuccess = () => {
              const { revisit: _removed, ...rest } = read.result
              store.put(rest, 'current')
            }
            transaction.oncomplete = () => {
              db.close()
              resolve()
            }
            transaction.onerror = () => reject(transaction.error)
          }
        })
    )
  }
  /** 여러 폭 × 라이트·다크에서 가로 넘침이 없는지(AC-33). 화면 모드가 '시스템'이라 OS 설정 흉내로 바꾼다. */
  async function eachLayout(page, extra = async () => {}) {
    for (const width of [360, 390, 480, 1280])
      for (const colorScheme of ['light', 'dark']) {
        await page.setViewportSize({ width, height: 844 })
        await page.emulateMedia({ colorScheme })
        assert.equal(await overflowOf(page), false, `${width} ${colorScheme} 가로 넘침`)
        await extra(`${width} ${colorScheme}`)
      }
    await page.setViewportSize({ width: 390, height: 844 })
    await page.emulateMedia({ colorScheme: 'light' })
  }
  await check('첫 기록은 축하 문구로, 두 번째부터는 저장했어요 (AC-22)', async () => {
    assert.match(await saveAt('용유', near, '작년 오늘 바다'), new RegExp(`^첫 발자취를 남겼어요 · 자기부상 1/${maglevTotal}역$`))
    assert.equal(await saveAt('워터파크', far, '삼 년 전 오늘'), '저장했어요')
    assert.equal((await marksOf(revisit)).celebrations.firstRecord, true)
  })
  await check('지난 오늘 카드: 가까운 해부터, 백업 알림 아래, 3개 넘으면 펼치기, 검색 중 숨김, 상세 열기, 닫으면 오늘은 다시 열어도 숨김 (AC-12·16·17·18·19·20·33)', async () => {
    await saveAt('파라다이스시티', other, '다른 날')
    await tab(revisit, '기록')
    const card = revisit.getByRole('region', { name: '지난 오늘의 발자취' })
    await card.waitFor()
    const items = card.getByRole('listitem').getByRole('button')
    assert.deepEqual(await items.evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label'))), [
      `${nearAgo}년 전 오늘, ${ymdText(near)}, 용유역, 작년 오늘 바다`,
      `${farAgo}년 전 오늘, ${ymdText(far)}, 워터파크역, 삼 년 전 오늘`
    ])
    assert.equal(await overflowOf(revisit), false)
    // AC-20 (R-15): 기록이 3개라 백업 알림도 해당한다. 둘 다 보이고 백업 알림이 위다.
    const reminder = revisit.locator('.local-backup-reminder')
    await reminder.waitFor()
    assert.equal(
      await reminder.evaluate((node) => {
        const memories = document.querySelector('.local-memories')
        return !!memories && Boolean(node.compareDocumentPosition(memories) & Node.DOCUMENT_POSITION_FOLLOWING)
      }),
      true
    )
    await revisit.screenshot({ path: resolve(directory, 'memories-390.png') })
    // AC-18 (R-13): 같은 월·일 기록을 5개로 늘리면 3개와 "2개 더 보기", 펼치면 4번째 항목으로 초점이 간다.
    // 오늘이 2월 29일이면 윤년끼리만 같은 날이 있으므로 4의 배수 해를 쓴다.
    const extraAgo = monthDay === '02-29' ? [12, 16, 20] : [2, 4, 5]
    for (const ago of extraAgo) await saveAt('용유', `${year - ago}-${monthDay}`, `${ago}년 전 그날`)
    await tab(revisit, '기록')
    await card.waitFor()
    assert.equal(await items.count(), 3)
    await card.getByRole('button', { name: '2개 더 보기', exact: true }).click()
    await items.nth(4).waitFor()
    assert.equal(await items.count(), 5)
    assert.equal(await items.nth(3).evaluate((node) => node === document.activeElement), true)
    assert.match(await items.nth(3).getAttribute('aria-label'), new RegExp(`^${extraAgo[1]}년 전 오늘, `))
    await card.getByRole('button', { name: /더 보기$/ }).waitFor({ state: 'detached' })
    // AC-33: 백업 알림과 카드가 함께 있는 기록 탭이 여러 폭·다크에서도 넘치지 않는다.
    await eachLayout(revisit)
    await revisit.getByRole('textbox', { name: '기록 검색' }).fill('바다')
    await card.waitFor({ state: 'detached' })
    await revisit.getByRole('textbox', { name: '기록 검색' }).fill('')
    // AC-17: 사진 보기로 바꿔도 카드는 그대로다.
    await revisit.getByRole('group', { name: '보기 방식' }).getByRole('button', { name: '사진', exact: true }).click()
    await card.waitFor()
    await revisit.getByRole('group', { name: '보기 방식' }).getByRole('button', { name: '목록', exact: true }).click()
    await items.first().click()
    await revisit.getByRole('dialog').getByRole('heading', { name: '작년 오늘 바다', exact: true }).waitFor()
    await revisit.goBack()
    await card.waitFor()
    const versionBefore = await revisit.evaluate(async () => (await import('/src/local/storage.ts')).getState().version)
    await card.getByRole('button', { name: '닫기, 지난 오늘의 발자취 오늘은 숨기기', exact: true }).click()
    await card.waitFor({ state: 'detached' })
    // 닫기는 기록 저장소 쓰기다. 확정된 뒤 다시 열어 남아 있는지 본다.
    await untilMarks(revisit, (marks) => marks.memoriesHiddenOn === today)
    // 표시만 바뀌었으니 상태 버전(백업 알림·백업 완료 판정 기준)은 그대로다.
    assert.equal(await revisit.evaluate(async () => (await import('/src/local/storage.ts')).getState().version), versionBefore)
    await revisit.reload()
    await tab(revisit, '기록')
    await revisit.getByRole('heading', { name: '작년 오늘 바다' }).waitFor()
    assert.equal(await revisit.getByRole('region', { name: '지난 오늘의 발자취' }).count(), 0)
    assert.equal((await marksOf(revisit)).memoriesHiddenOn, today)
    // AC-19 (R-14): 숨김은 닫은 날짜 하나에만 걸린다. 저장된 날짜가 오늘이 아니면(다음 해당일) 카드가 다시 보인다.
    // 시계를 넘기면 알림 타이머가 흔들리므로, 닫은 날을 과거로 바꿔 "다음 날이 된 상태"를 만든다.
    await revisit.evaluate(async () => {
      const { mutate } = await import('/src/local/storage.ts')
      await mutate((state) => {
        state.revisit.memoriesHiddenOn = '2000-01-01'
      })
    })
    await revisit.reload()
    await tab(revisit, '기록')
    await card.waitFor()
    // 뒤 검사(AC-06·31)가 "오늘 닫음" 상태를 쓰므로 다시 닫아 둔다.
    await card.getByRole('button', { name: '닫기, 지난 오늘의 발자취 오늘은 숨기기', exact: true }).click()
    await card.waitFor({ state: 'detached' })
    await untilMarks(revisit, (marks) => marks.memoriesHiddenOn === today)
  })
  await check('노선을 다 채우면 완주 축하 한 번, 칩·상단 숫자·내 정보에 진척 반영 (AC-07·08·10·25·33·34)', async () => {
    // 앞 검사가 용유·워터파크·파라다이스시티를 채웠다. 남은 역을 마지막 역 앞까지 채운다.
    for (const [index, name] of maglevBeforeLast.filter((name) => !['용유', '워터파크', '파라다이스시티'].includes(name)).entries())
      assert.equal(await saveAt(name, other, `${index + 4}번째 역`), '저장했어요')
    assert.equal(await saveAt('인천국제공항', other, '마지막 역'), `자기부상 완주! ${maglevTotal}역을 모두 다녀왔어요`)
    assert.equal(await saveAt('인천국제공항', other, '다시 공항'), '저장했어요')
    // 환승역 하나는 지나는 노선마다 1역씩 센다(R-03).
    assert.equal(await saveAt('홍대입구', other, '환승역'), '저장했어요')
    await tab(revisit, '지도')
    const chips = revisit.getByRole('group', { name: '노선 선택' })
    await chips.getByRole('button', { name: '자기부상, 완주', exact: true }).click()
    // AC-34 (§6): 접근성 트리에는 보이는 "N/N역 · 자기부상 완주" 대신 문장 하나만 남는다.
    const count = revisit.locator('.local-map-count')
    assert.equal(await count.ariaSnapshot(), `- paragraph: ${maglevTotal}역 중 ${maglevTotal}역, 자기부상 완주`)
    assert.deepEqual(
      await count.evaluate((node) => [...node.children].map((child) => child.classList.contains('local-sr') || child.getAttribute('aria-hidden') === 'true')),
      [true, true, true, true]
    )
    // 보이는 글자만 비교한다(화면 밖 낭독 글자 제외). flex라 줄바꿈이 끼므로 공백도 지운다.
    const countText = () =>
      count.evaluate((node) =>
        [...node.childNodes]
          .filter((child) => !(child instanceof Element && child.classList.contains('local-sr')))
          .map((child) => child.textContent)
          .join('')
          .replace(/\s+/g, '')
      )
    assert.equal(await countText(), `${maglevTotal}/${maglevTotal}역·자기부상완주`)
    // AC-33: 완주 체크가 붙은 선택 칩이 있어도 칩 줄 높이는 칩 하나 높이 그대로이고 넘치지 않는다.
    await eachLayout(revisit, async (where) => {
      const heights = await chips.evaluate((row) => [row.getBoundingClientRect().height, ...[...row.querySelectorAll('button')].map((b) => b.getBoundingClientRect().height)])
      assert.ok(heights.every((h) => Math.abs(h - heights[0]) < 1), `${where} 칩 높이 ${heights.join(',')}`)
    })
    for (const name of ['2호선', '경의중앙', '공항철도'])
      await chips.getByRole('button', { name: new RegExp(`^${name}, \\d+역 중 1역$`) }).waitFor()
    await chips.getByRole('button', { name: '3호선', exact: true }).waitFor()
    await chips.getByRole('button', { name: '전체', exact: true }).click()
    // 다녀온 곳: 자기부상 역 전부와 홍대입구(자기부상이 아닌 역 하나).
    assert.match(await countText(), new RegExp(`^${maglevTotal + 1}곳·노선도`))
    await tab(revisit, '내 정보')
    const section = revisit.getByRole('region', { name: '노선별 진척' })
    await section.getByRole('listitem', { name: `자기부상, ${maglevTotal}역 중 ${maglevTotal}역, 완주` }).waitFor()
    const rows = await section.getByRole('listitem').evaluateAll((nodes) => nodes.map((node) => node.getAttribute('aria-label').split(',')[0]))
    assert.deepEqual(rows, ['2호선', '경의중앙', '공항철도', '자기부상'])
    await section.getByText(/^아직 안 가 본 노선 \d+개$/).waitFor()
    await eachLayout(revisit)
    await revisit.screenshot({ path: resolve(directory, 'progress-390.png'), fullPage: true })
    assert.deepEqual(errors, [])
  })
  await check('진척은 선택한 맵 하나의 기록으로 계산 (AC-06)', async () => {
    // 맵 B에 2호선 역 3곳을 넣는다. 맵 A(내 발자취)의 2호선은 홍대입구 1곳이다.
    await revisit.evaluate(async () => {
      const { mutate } = await import('/src/local/storage.ts')
      const { catalog } = await import('/src/local/catalog.ts')
      await mutate((state) => {
        const sample = state.maps[0].records[0]
        state.maps.push({
          id: crypto.randomUUID(),
          title: '맵 B',
          revision: 0,
          share: null,
          records: ['강남', '역삼', '선릉'].map((name) => ({
            ...sample,
            id: crypto.randomUUID(),
            stationCode: catalog.find((station) => station.name === name).code,
            place: name + ' 맵 B 기록',
            photos: []
          }))
        })
      })
    })
    const line2 = (visited) => new RegExp(`^2호선, \\d+역 중 ${visited}역$`)
    for (const [title, visited] of [['맵 B', 3], ['내 발자취', 1]]) {
      // 사용자가 쓰는 맵 선택 상자로 바꾼다(고른 값이 원래 맵으로 되돌아가던 결함의 회귀 확인도 겸한다).
      await tab(revisit, '내 정보')
      await revisit.getByLabel('현재 맵', { exact: true }).selectOption({ label: title })
      await revisit.getByText(`${title} · 개인 맵`, { exact: true }).waitFor()
      await revisit.getByRole('region', { name: '노선별 진척' }).getByRole('listitem', { name: line2(visited) }).waitFor()
      await tab(revisit, '지도')
      await revisit.getByRole('group', { name: '노선 선택' }).getByRole('button', { name: line2(visited) }).waitFor()
      if (title === '맵 B') {
        // AC-19 (R-14): 맵 B 기록은 첫 기록(오늘과 같은 월·일)을 복사해 지난 오늘에 해당하지만, 오늘 닫았으므로 다른 맵에서도 숨는다.
        await tab(revisit, '기록')
        await revisit.getByRole('heading', { name: '강남 맵 B 기록', exact: true }).waitFor()
        assert.equal(await revisit.getByRole('region', { name: '지난 오늘의 발자취' }).count(), 0)
      }
    }
    assert.deepEqual(errors, [])
  })
  await check('다른 탭이 방금 지운 맵을 골라도 없는 맵을 선택으로 남기지 않음', async () => {
    const raceContext = await revisitContextOf()
    const race = await pageFor(raceContext)
    await race.evaluate(async () => {
      const { mutate } = await import('/src/local/storage.ts')
      await mutate((state) => {
        state.maps.push({ id: crypto.randomUUID(), title: '지울 맵', revision: 0, share: null, records: [] })
      })
    })
    await tab(race, '내 정보')
    const select = race.getByLabel('현재 맵', { exact: true })
    await select.locator('option', { hasText: '지울 맵' }).waitFor({ state: 'attached' })
    // 다른 탭이 맵을 지웠지만 알림은 아직 이 탭에 닿지 않은 상태: 앱을 거치지 않고 저장소에서만 지운다.
    await race.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const request = indexedDB.open('dongne-baljachwi-device-v1')
          request.onerror = () => reject(request.error)
          request.onsuccess = () => {
            const db = request.result
            const transaction = db.transaction('state', 'readwrite')
            const store = transaction.objectStore('state')
            const read = store.get('current')
            read.onsuccess = () => {
              const state = read.result
              state.maps = state.maps.filter((map) => map.title !== '지울 맵')
              state.version++
              store.put(state, 'current')
            }
            transaction.oncomplete = () => {
              db.close()
              resolve()
            }
            transaction.onerror = () => reject(transaction.error)
          }
        })
    )
    await select.selectOption({ label: '지울 맵' })
    // 저장 뒤 알림으로 선택 상자가 최신 목록(지운 맵 없음)이 되고, 원래 맵이 그대로 선택돼 있어야 한다.
    await select.locator('option', { hasText: '지울 맵' }).waitFor({ state: 'detached' })
    await race.getByText('내 발자취 · 개인 맵', { exact: true }).waitFor()
    await race.reload()
    await tab(race, '내 정보')
    await race.getByText('내 발자취 · 개인 맵', { exact: true }).waitFor()
    assert.equal(await race.getByText('선택한 맵을 찾을 수 없어요.').count(), 0)
    assert.deepEqual(errors, [])
    await raceContext.close()
  })
  await check('백업 파일에 축하·숨김 표시 상태가 들어가지 않고 형식 버전도 그대로 (AC-31)', async () => {
    const stored = await marksOf(revisit)
    assert.ok(stored.celebrations.lines.length && stored.memoriesHiddenOn, '축하·숨김 값이 저장돼 있어야 검사가 의미 있다')
    await tab(revisit, '내 정보')
    await revisit.getByRole('button', { name: '암호화 백업·복원 열기' }).click()
    await revisit.getByLabel('백업 암호', { exact: true }).fill('test-passphrase-2026')
    const promise = revisit.waitForEvent('download')
    await revisit.getByRole('button', { name: '전체 맵·사진 백업 파일 만들기' }).click()
    const path = resolve(directory, 'revisit-backup.baljachwi')
    await (await promise).saveAs(path)
    const { plain } = await decryptBackup(path, 'test-passphrase-2026')
    assert.equal(plain.subarray(0, 8).toString(), 'BALJ0001')
    const json = plain.subarray(12, 12 + plain.readUInt32BE(8)).toString('utf8')
    const manifest = JSON.parse(json)
    assert.equal(manifest.schema, 1)
    assert.deepEqual(Object.keys(manifest).sort(), ['createdAt', 'files', 'maps', 'name', 'schema'])
    for (const word of ['celebrat', 'memories', 'firstRecord', 'revisit', 'dbj.']) assert.equal(json.includes(word), false, word)
    await revisit.getByText('암호화 백업 파일을 만들었어요.', { exact: false }).waitFor()
  })
  await check('localStorage가 막힌 기기에서도 저장은 성공하고 첫 기록 축하는 한 번만, 오류 알림 없음 (AC-30)', async () => {
    const blockedContext = await revisitContextOf()
    await blockedContext.addInitScript(() => {
      const blocked = () => {
        throw new DOMException('저장소를 쓸 수 없어요', 'SecurityError')
      }
      Storage.prototype.getItem = blocked
      Storage.prototype.setItem = blocked
      Storage.prototype.removeItem = blocked
    })
    const blocked = await pageFor(blockedContext)
    assert.match(await saveAt('용유', other, '막힌 저장소 첫 기록', blocked), /^첫 발자취를 남겼어요/)
    assert.equal(await saveAt('용유', other, '막힌 저장소 두 번째', blocked), '저장했어요')
    assert.equal(await blocked.getByRole('alert').count(), 0)
    // AC-16 (R-12): 오늘과 같은 월·일 기록이 없으면 카드 영역이 DOM에 없다.
    await tab(blocked, '기록')
    await blocked.getByRole('heading', { name: '막힌 저장소 두 번째', exact: true }).waitFor()
    assert.equal(await blocked.locator('.local-memories').count(), 0)
    assert.deepEqual(errors, [])
    await blockedContext.close()
  })
  await check('업데이트 전 기기 설정에 남은 축하·숨김 표시를 기록 저장소로 옮김 (§4.2)', async () => {
    const legacyContext = await revisitContextOf()
    const legacy = await pageFor(legacyContext)
    await saveAt('용유', near, '옮기기 작년 오늘', legacy)
    // 이전 버전 기기: 상태에 revisit 칸이 없고, 표시는 기기 설정에 있다.
    await stripRevisit(legacy)
    await legacy.evaluate((day) => {
      localStorage.setItem('dbj.celebrations', JSON.stringify({ v: 1, firstRecord: true, lines: ['line-sillim'] }))
      localStorage.setItem('dbj.memories-hidden-on', day)
    }, today)
    await legacy.reload()
    await tab(legacy, '기록')
    await legacy.getByRole('heading', { name: '옮기기 작년 오늘', exact: true }).waitFor()
    assert.equal(await legacy.getByRole('region', { name: '지난 오늘의 발자취' }).count(), 0, '옮긴 숨김 날짜가 적용돼야 한다')
    assert.deepEqual(await marksOf(legacy), { celebrations: { v: 1, firstRecord: true, lines: ['line-sillim'] }, memoriesHiddenOn: today })
    // 옮긴 뒤 저장한 표시는 기록 저장소에만 남는다. 기기 설정 값은 더 읽지 않는다.
    await legacy.evaluate(() => localStorage.setItem('dbj.memories-hidden-on', '2000-01-01'))
    await legacy.reload()
    await tab(legacy, '기록')
    await legacy.getByRole('heading', { name: '옮기기 작년 오늘', exact: true }).waitFor()
    assert.equal(await legacy.getByRole('region', { name: '지난 오늘의 발자취' }).count(), 0)
    assert.deepEqual(errors, [])
    await legacyContext.close()
  })
  await check('기록 저장소 쓰기만 실패해도 업데이트 전 상태로 앱을 열고 표시는 메모리에서 맞춤 (§4.2)', async () => {
    const fullContext = await revisitContextOf()
    await fullContext.addInitScript(() => {
      // 읽기는 되고 기기 DB 쓰기만 용량 초과로 실패하는 기기를 흉내 낸다.
      if (sessionStorage.getItem('fail-idb-put'))
        IDBObjectStore.prototype.put = function () {
          throw new DOMException('용량이 부족해요', 'QuotaExceededError')
        }
    })
    const full = await pageFor(fullContext)
    await saveAt('용유', other, '쓰기 실패 전 기록', full)
    await stripRevisit(full)
    await full.evaluate(() => {
      localStorage.setItem('dbj.celebrations', JSON.stringify({ v: 1, firstRecord: true, lines: ['line-sillim'] }))
      sessionStorage.setItem('fail-idb-put', '1')
    })
    await full.reload()
    await tab(full, '기록')
    await full.getByRole('heading', { name: '쓰기 실패 전 기록', exact: true }).waitFor()
    assert.deepEqual((await marksOf(full)).celebrations, { v: 1, firstRecord: true, lines: ['line-sillim'] })
    assert.equal(await full.getByRole('alert').count(), 0)
    assert.deepEqual(errors, [])
    await fullContext.close()
  })
  await check('두 창을 연 채 자정을 넘긴 뒤 한 창에서 닫으면 다른 창도 숨음 (R-14)', async () => {
    const pairContext = await revisitContextOf()
    const pages = []
    for (let index = 0; index < 2; index++) {
      const page = await pairContext.newPage()
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('dialog', (dialog) => void dialog.accept())
      await page.clock.setFixedTime(new Date('2026-06-15T23:59:00+09:00'))
      await page.goto(base)
      await page.getByRole('heading', { name: '오늘의 발자취는 어디인가요' }).waitFor()
      pages.push(page)
    }
    const [left, right] = pages
    await saveAt('용유', '2025-06-15', '두 창 자정 전', left)
    await saveAt('워터파크', '2025-06-16', '두 창 자정 뒤', left)
    for (const page of pages) {
      await tab(page, '기록')
      await page.getByRole('region', { name: '지난 오늘의 발자취' }).getByRole('button', { name: /두 창 자정 전$/ }).waitFor()
    }
    for (const page of pages) await page.clock.setFixedTime(new Date('2026-06-16T00:01:00+09:00'))
    await left
      .getByRole('region', { name: '지난 오늘의 발자취' })
      .getByRole('button', { name: '닫기, 지난 오늘의 발자취 오늘은 숨기기', exact: true })
      .click()
    await right.getByRole('region', { name: '지난 오늘의 발자취' }).waitFor({ state: 'detached', timeout: 5000 })
    assert.deepEqual(errors, [])
    await pairContext.close()
  })
  await check('이전 설정을 못 읽은 탭도, 다른 탭이 옮긴 숨김 날짜를 바로 반영함 (§4.2·R-14)', async () => {
    const splitContext = await revisitContextOf()
    await splitContext.addInitScript(() => {
      // sessionStorage는 탭마다 따로라, 표시를 남긴 탭에서만 이전 설정 읽기가 실패한다.
      const read = Storage.prototype.getItem
      Storage.prototype.getItem = function (key) {
        if (this === window.localStorage && read.call(sessionStorage, 'fail-legacy-read') && key.startsWith('dbj.celebrations'))
          throw new DOMException('읽을 수 없어요', 'SecurityError')
        return read.call(this, key)
      }
    })
    const first = await pageFor(splitContext)
    await saveAt('용유', near, '다른 탭이 옮긴 숨김', first)
    await stripRevisit(first)
    await first.evaluate((day) => {
      localStorage.setItem('dbj.memories-hidden-on', day)
      sessionStorage.setItem('fail-legacy-read', '1')
    }, today)
    await first.reload()
    await first.getByRole('navigation', { name: '주 메뉴' }).waitFor()
    await untilMarks(first, (marks) => marks.legacyPending === true)
    await tab(first, '기록')
    await first.getByRole('region', { name: '지난 오늘의 발자취' }).waitFor()
    // 읽기가 되는 다른 탭을 열면 그 탭이 옮기기를 저장하고, 먼저 열린 탭의 카드도 숨는다.
    const second = await splitContext.newPage()
    await second.goto(base)
    await second.getByRole('navigation', { name: '주 메뉴' }).waitFor()
    await untilMarks(first, (marks) => marks.memoriesHiddenOn === today && !('legacyPending' in marks))
    await first.getByRole('region', { name: '지난 오늘의 발자취' }).waitFor({ state: 'detached', timeout: 5000 })
    assert.deepEqual(errors, [])
    await splitContext.close()
  })
  await check('옮기기 때 이전 설정을 못 읽으면 미뤘다가, 읽을 수 있게 되면 이미 남은 표시와 합침 (§4.2)', async () => {
    const lateContext = await revisitContextOf()
    await lateContext.addInitScript(() => {
      // 이 탭에서만 이전 설정(localStorage) 읽기가 실패하게 한다. sessionStorage는 같은 원형을 쓰므로 대상을 가린다.
      const read = Storage.prototype.getItem
      Storage.prototype.getItem = function (key) {
        if (this === window.localStorage && read.call(sessionStorage, 'fail-legacy-read') && key.startsWith('dbj.'))
          throw new DOMException('읽을 수 없어요', 'SecurityError')
        return read.call(this, key)
      }
    })
    const late = await pageFor(lateContext)
    await saveAt('용유', other, '미룬 옮기기', late)
    await stripRevisit(late)
    await late.evaluate(() => {
      localStorage.setItem('dbj.celebrations', JSON.stringify({ v: 1, firstRecord: true, lines: ['line-sillim'] }))
      sessionStorage.setItem('fail-legacy-read', '1')
    })
    await late.reload()
    await late.getByRole('navigation', { name: '주 메뉴' }).waitFor()
    await untilMarks(late, (marks) => marks.legacyPending === true && marks.celebrations.lines.length === 0)
    // 그사이 이 기기에서 남긴 표시가 있어도, 나중에 이전 값과 합쳐진다.
    await late.evaluate(async () => {
      const { mutate } = await import('/src/local/storage.ts')
      await mutate((state) => {
        state.revisit.celebrations.lines.push('line-2')
      })
    })
    await late.evaluate(() => sessionStorage.removeItem('fail-legacy-read'))
    await late.reload()
    await late.getByRole('navigation', { name: '주 메뉴' }).waitFor()
    await untilMarks(
      late,
      (marks) =>
        !('legacyPending' in marks) &&
        marks.celebrations.firstRecord === true &&
        ['line-2', 'line-sillim'].every((id) => marks.celebrations.lines.includes(id))
    )
    assert.deepEqual(errors, [])
    await lateContext.close()
  })
  await check('옮기기를 미룬 동안에는 이전 버전에서 축하한 노선을 다시 채워도 축하하지 않음 (§4.2·R-19)', async () => {
    const pendingContext = await revisitContextOf()
    await pendingContext.addInitScript(() => {
      const read = Storage.prototype.getItem
      Storage.prototype.getItem = function (key) {
        if (this === window.localStorage && read.call(sessionStorage, 'fail-legacy-read') && key.startsWith('dbj.'))
          throw new DOMException('읽을 수 없어요', 'SecurityError')
        return read.call(this, key)
      }
    })
    const pending = await pageFor(pendingContext)
    for (const name of maglevBeforeLast)
      await saveAt(name, other, `미룬 ${name}`, pending)
    // 이전 버전에서 자기부상 완주를 축하받은 뒤 마지막 역 기록을 지운 기기를 흉내 낸다.
    await stripRevisit(pending)
    await pending.evaluate(() => {
      localStorage.setItem('dbj.celebrations', JSON.stringify({ v: 1, firstRecord: true, lines: ['line-maglev'] }))
      sessionStorage.setItem('fail-legacy-read', '1')
    })
    await pending.reload()
    await pending.getByRole('navigation', { name: '주 메뉴' }).waitFor()
    await untilMarks(pending, (marks) => marks.legacyPending === true)
    assert.equal(await saveAt('인천국제공항', other, '미룬 마지막 역', pending), '저장했어요')
    // 나중에 읽을 수 있게 되면 이전 완주 기록이 합쳐지고, 다시 채워도 축하하지 않는다.
    await pending.evaluate(() => sessionStorage.removeItem('fail-legacy-read'))
    await pending.reload()
    await pending.getByRole('navigation', { name: '주 메뉴' }).waitFor()
    await untilMarks(pending, (marks) => !('legacyPending' in marks) && marks.celebrations.lines.includes('line-maglev'))
    assert.deepEqual(errors, [])
    await pendingContext.close()
  })
  await check('첫 로드에서 읽은 이전 표시는, 이어지는 옮기기 저장에서 읽기가 실패해도 그대로 옮김 (§4.2·R-14)', async () => {
    const laterContext = await revisitContextOf()
    await laterContext.addInitScript(() => {
      // 표시한 뒤 첫 읽기는 성공하고, 그다음 읽기부터 실패한다.
      const read = Storage.prototype.getItem
      Storage.prototype.getItem = function (key) {
        if (this === window.localStorage && window.legacyReadsLeft !== undefined && key.startsWith('dbj.celebrations')) {
          if (window.legacyReadsLeft === 0) throw new DOMException('읽을 수 없어요', 'SecurityError')
          window.legacyReadsLeft--
        }
        return read.call(this, key)
      }
    })
    const later = await pageFor(laterContext)
    await saveAt('용유', near, '먼저 읽은 숨김', later)
    await tab(later, '기록')
    await later.getByRole('region', { name: '지난 오늘의 발자취' }).waitFor()
    await stripRevisit(later)
    // 개발 서버의 StrictMode가 읽기를 두 번 부르지 않도록 열린 화면에서 한 번만 다시 읽는다.
    await later.evaluate(async (day) => {
      localStorage.setItem('dbj.memories-hidden-on', day)
      window.legacyReadsLeft = 1
      await (await import('/src/local/storage.ts')).loadState()
    }, today)
    // 옮기기 저장이 끝나 기기 DB에 칸이 생길 때까지 기다린 뒤 화면 상태를 본다.
    for (let tries = 0; ; tries++) {
      const stored = await later.evaluate(
        () =>
          new Promise((resolve) => {
            const request = indexedDB.open('dongne-baljachwi-device-v1')
            request.onsuccess = () => {
              const read = request.result.transaction('state').objectStore('state').get('current')
              read.onsuccess = () => resolve(read.result.revisit ?? null)
            }
          })
      )
      if (stored) {
        assert.equal(stored.memoriesHiddenOn, today, '기기 DB에 읽어 둔 숨김 날짜가 남아야 한다')
        break
      }
      assert(tries < 50, '옮기기 저장이 끝나지 않음')
      await later.waitForTimeout(100)
    }
    await later.waitForTimeout(300)
    assert.equal((await marksOf(later)).memoriesHiddenOn, today)
    await later.getByRole('region', { name: '지난 오늘의 발자취' }).waitFor({ state: 'detached', timeout: 5000 })
    assert.deepEqual(errors, [])
    await laterContext.close()
  })
  await check('첫 읽기 때만 이전 설정을 못 읽어도, 바로 뒤 옮기기에서 합친 숨김 날짜가 열린 화면에 반영됨 (§4.2·R-14)', async () => {
    const flakyContext = await revisitContextOf()
    await flakyContext.addInitScript(() => {
      // 표시한 다음 한 번만 이전 설정 읽기가 실패한다(읽기는 실패, 이어지는 옮기기 저장의 읽기는 성공).
      const read = Storage.prototype.getItem
      Storage.prototype.getItem = function (key) {
        if (this === window.localStorage && window.failLegacyOnce && key.startsWith('dbj.celebrations')) {
          window.failLegacyOnce = false
          throw new DOMException('읽을 수 없어요', 'SecurityError')
        }
        return read.call(this, key)
      }
    })
    const flaky = await pageFor(flakyContext)
    await saveAt('용유', near, '늦게 옮긴 숨김', flaky)
    await tab(flaky, '기록')
    await flaky.getByRole('region', { name: '지난 오늘의 발자취' }).waitFor()
    // 이전 버전 상태를 흉내 낸 뒤, 개발 서버의 StrictMode가 읽기를 두 번 부르지 않도록 열린 화면에서 한 번만 다시 읽는다.
    await stripRevisit(flaky)
    await flaky.evaluate(async (day) => {
      localStorage.setItem('dbj.memories-hidden-on', day)
      window.failLegacyOnce = true
      await (await import('/src/local/storage.ts')).loadState()
    }, today)
    await untilMarks(flaky, (marks) => marks.memoriesHiddenOn === today && !('legacyPending' in marks))
    await flaky.getByRole('region', { name: '지난 오늘의 발자취' }).waitFor({ state: 'detached', timeout: 5000 })
    assert.deepEqual(errors, [])
    await flakyContext.close()
  })
  await check('첫 읽기는 실패하고 옮기기 쓰기도 실패해도, 그때 읽힌 숨김 날짜는 열린 화면에 반영됨 (§4.2·R-14)', async () => {
    const quotaContext = await revisitContextOf()
    await quotaContext.addInitScript(() => {
      const read = Storage.prototype.getItem
      Storage.prototype.getItem = function (key) {
        if (this === window.localStorage && window.failLegacyOnce && key.startsWith('dbj.celebrations')) {
          window.failLegacyOnce = false
          throw new DOMException('읽을 수 없어요', 'SecurityError')
        }
        return read.call(this, key)
      }
    })
    const quota = await pageFor(quotaContext)
    await saveAt('용유', near, '쓰기 실패 숨김', quota)
    await tab(quota, '기록')
    await quota.getByRole('region', { name: '지난 오늘의 발자취' }).waitFor()
    await stripRevisit(quota)
    // 첫 읽기는 실패, 옮기기 저장의 읽기는 성공, 그 쓰기는 용량 초과. StrictMode가 두 번 읽지 않게 한 번만 다시 읽는다.
    await quota.evaluate(async (day) => {
      localStorage.setItem('dbj.memories-hidden-on', day)
      window.failLegacyOnce = true
      IDBObjectStore.prototype.put = function () {
        throw new DOMException('용량이 부족해요', 'QuotaExceededError')
      }
      await (await import('/src/local/storage.ts')).loadState()
    }, today)
    await untilMarks(quota, (marks) => marks.memoriesHiddenOn === today && !('legacyPending' in marks))
    await quota.getByRole('region', { name: '지난 오늘의 발자취' }).waitFor({ state: 'detached', timeout: 5000 })
    assert.deepEqual(errors, [])
    await quotaContext.close()
  })
  await check('기록 탭을 연 채 자정을 넘기고 돌아오면, 새 날짜의 지난 오늘 카드가 보임 (AC-19·R-14)', async () => {
    const nightContext = await revisitContextOf()
    const night = await pageFor(nightContext)
    const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + 86400000).toISOString().slice(0, 10)
    const tomorrowMonthDay = tomorrow.slice(5)
    // 2월 29일은 작년에 없을 수 있어, 그때만 4년 전 같은 날을 쓴다.
    const nextDay = `${Number(tomorrow.slice(0, 4)) - (tomorrowMonthDay === '02-29' ? 4 : 1)}-${tomorrowMonthDay}`
    await saveAt('용유', near, '오늘의 지난 기록', night)
    await saveAt('워터파크', nextDay, '내일의 지난 기록', night)
    await tab(night, '기록')
    const card = night.getByRole('region', { name: '지난 오늘의 발자취' })
    await card.getByRole('button', { name: /오늘의 지난 기록$/ }).waitFor()
    await card.getByRole('button', { name: '닫기, 지난 오늘의 발자취 오늘은 숨기기', exact: true }).click()
    await card.waitFor({ state: 'detached' })
    await untilMarks(night, (marks) => marks.memoriesHiddenOn === today)
    // 탭을 연 채 다음 날이 되고, 앱이 다시 보인다.
    await nightContext.clock.setFixedTime(new Date(`${tomorrow}T12:00:00+09:00`))
    await night.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
    await card.getByRole('button', { name: /내일의 지난 기록$/ }).waitFor({ timeout: 5000 })
    assert.equal(await card.getByRole('button', { name: /오늘의 지난 기록$/ }).count(), 0)
    assert.deepEqual(errors, [])
    await nightContext.close()
  })
  await check('옮기기를 미룬 뒤 일반 저장이 실패해도, 그 저장에서 읽힌 숨김 날짜는 열린 화면에 반영됨 (§4.2·R-14)', async () => {
    const failContext = await revisitContextOf()
    await failContext.addInitScript(() => {
      const read = Storage.prototype.getItem
      Storage.prototype.getItem = function (key) {
        if (this === window.localStorage && window.failLegacy && ['dbj.celebrations', 'dbj.memories-hidden-on'].includes(key))
          throw new DOMException('읽을 수 없어요', 'SecurityError')
        return read.call(this, key)
      }
    })
    const fail = await pageFor(failContext)
    await saveAt('용유', near, '저장 실패 숨김', fail)
    await tab(fail, '기록')
    await fail.getByRole('region', { name: '지난 오늘의 발자취' }).waitFor()
    await stripRevisit(fail)
    // 여는 읽기와 이어지는 옮기기 저장 모두 이전 설정을 못 읽어, 옮기기가 미뤄진 상태가 된다.
    await fail.evaluate(async (day) => {
      localStorage.setItem('dbj.memories-hidden-on', day)
      window.failLegacy = true
      await (await import('/src/local/storage.ts')).loadState()
    }, today)
    await untilMarks(fail, (marks) => marks.legacyPending === true)
    await fail.waitForTimeout(300)
    // 읽기가 풀린 뒤의 일반 저장: 이전 표시는 읽히지만 쓰기는 용량 초과로 실패한다.
    const rejected = await fail.evaluate(async () => {
      window.failLegacy = false
      IDBObjectStore.prototype.put = function () {
        throw new DOMException('용량이 부족해요', 'QuotaExceededError')
      }
      const { mutate } = await import('/src/local/storage.ts')
      try {
        await mutate((state) => {
          state.maps[0].records[0].place = '바뀌면 안 되는 이름'
        })
        return false
      } catch {
        return true
      }
    })
    assert.ok(rejected, '쓰기가 실패해야 검사가 의미 있다')
    await untilMarks(fail, (marks) => marks.memoriesHiddenOn === today && !('legacyPending' in marks))
    await fail.getByRole('region', { name: '지난 오늘의 발자취' }).waitFor({ state: 'detached', timeout: 5000 })
    assert.equal(await fail.getByRole('heading', { name: '바뀌면 안 되는 이름' }).count(), 0)
    assert.deepEqual(errors, [])
    await failContext.close()
  })
  await check('지난 오늘을 펼쳐도 화면 밖 항목의 사진은 가까이 올 때 읽음 (§4.4)', async () => {
    const manyContext = await revisitContextOf()
    const many = await pageFor(manyContext)
    await saveAt('용유', near, '많은 그날 0', many)
    // 같은 월·일 기록 40개. 사진 id는 저장소에 없어서, 읽기를 시도한 항목만 "사진을 읽을 수 없어요"가 된다.
    await many.evaluate(async (date) => {
      const { mutate } = await import('/src/local/storage.ts')
      await mutate((state) => {
        const map = state.maps[0]
        // 같은 날짜 안에서는 createdAt 내림차순이다. 복제본마다 1초씩 앞당겨, 사진이 있는 '많은 그날 39'가 늘 마지막에 오게 한다.
        const base = Date.parse(map.records[0].createdAt)
        for (let index = 1; index < 40; index++)
          map.records.push({
            ...map.records[0],
            id: crypto.randomUUID(),
            createdAt: new Date(base - index * 1000).toISOString(),
            date,
            place: `많은 그날 ${index}`,
            photos: [{ id: `없는-사진-${index}`, bytes: 1, width: 1, height: 1, hash: 'x', type: 'image/jpeg' }]
          })
        map.revision++
      })
    }, near)
    await tab(many, '기록')
    const card = many.getByRole('region', { name: '지난 오늘의 발자취' })
    await card.getByRole('button', { name: '37개 더 보기', exact: true }).click()
    const missing = card.locator('.local-photo-missing')
    await missing.first().waitFor()
    await many.waitForTimeout(500)
    const tried = await missing.count()
    assert(tried > 0 && tried < 39, `화면 밖 항목까지 사진을 읽음: ${tried}개`)
    // 마지막 항목은 내리기 전에는 읽지 않고, 내리면 그 항목의 사진도 읽는다.
    const last = card.getByRole('listitem').last()
    await last.getByText('많은 그날 39', { exact: true }).waitFor()
    assert.equal(await last.locator('.local-photo-missing').count(), 0, '내리기 전에 마지막 항목 사진을 읽음')
    await last.scrollIntoViewIfNeeded()
    await last.locator('.local-photo-missing').waitFor()
    assert.deepEqual(errors, [])
    await manyContext.close()
  })
  await check('카드 닫기 저장이 실패해도 검색·탭 이동 뒤 이번 실행에서는 숨긴 채 (R-14·§5)', async () => {
    const stuckContext = await revisitContextOf()
    await stuckContext.addInitScript(() => {
      if (sessionStorage.getItem('fail-idb-put'))
        IDBObjectStore.prototype.put = function () {
          throw new DOMException('용량이 부족해요', 'QuotaExceededError')
        }
    })
    const stuck = await pageFor(stuckContext)
    await saveAt('용유', near, '닫기 실패 작년 오늘', stuck)
    await stuck.evaluate(() => sessionStorage.setItem('fail-idb-put', '1'))
    await stuck.reload()
    await tab(stuck, '기록')
    const card = stuck.getByRole('region', { name: '지난 오늘의 발자취' })
    await card.getByRole('button', { name: '닫기, 지난 오늘의 발자취 오늘은 숨기기', exact: true }).click()
    await card.waitFor({ state: 'detached' })
    const search = stuck.getByRole('textbox', { name: '기록 검색' })
    await search.fill('닫기 실패')
    await search.fill('')
    await stuck.getByRole('heading', { name: '닫기 실패 작년 오늘', exact: true }).waitFor()
    assert.equal(await card.count(), 0, '검색을 지운 뒤에도 닫은 카드는 숨어 있어야 한다')
    await tab(stuck, '지도')
    await tab(stuck, '기록')
    await stuck.getByRole('heading', { name: '닫기 실패 작년 오늘', exact: true }).waitFor()
    assert.equal(await card.count(), 0)
    assert.equal((await marksOf(stuck)).memoriesHiddenOn, null, '저장은 실패한 상태여야 검사가 의미 있다')
    assert.deepEqual(errors, [])
    await stuckContext.close()
  })
  await check('기록 2개 이상으로 업데이트한 기존 사용자는 기록을 모두 지우고 다시 남겨도 첫 기록 축하 없음 (R-18)', async () => {
    const oldContext = await revisitContextOf()
    const old = await pageFor(oldContext)
    await saveAt('용유', other, '업데이트 전 1', old)
    await saveAt('워터파크', other, '업데이트 전 2', old)
    // 축하 기능이 없던 버전의 기기: 기록은 2개이고 축하 표시는 어디에도 없다.
    await stripRevisit(old)
    await old.reload()
    await old.getByRole('navigation', { name: '주 메뉴' }).waitFor()
    await old.evaluate(async () => {
      const { mutate } = await import('/src/local/storage.ts')
      await mutate((state) => {
        state.maps[0].records = []
        state.maps[0].revision++
      })
    })
    assert.equal(await saveAt(maglevBeforeLast.at(-1), other, '다시 처음', old), '저장했어요')
    assert.deepEqual(errors, [])
    await oldContext.close()
  })
  await check('기록 탭을 연 채 자정을 넘긴 뒤 닫으면 새 날짜로 숨김 (R-14)', async () => {
    const nightContext = await revisitContextOf()
    // 날짜만 고정하고 타이머는 그대로 둔다. pageFor보다 먼저 시계를 걸어야 첫 화면부터 그 날짜다.
    const night = await nightContext.newPage()
    night.on('pageerror', (error) => errors.push(error.message))
    night.on('dialog', (dialog) => void dialog.accept())
    await night.clock.setFixedTime(new Date('2026-06-15T23:59:00+09:00'))
    await night.goto(base)
    await night.getByRole('heading', { name: '오늘의 발자취는 어디인가요' }).waitFor()
    await saveAt('용유', '2025-06-15', '자정 전 그날', night)
    await saveAt('워터파크', '2025-06-16', '자정 뒤 그날', night)
    await tab(night, '기록')
    const card = night.getByRole('region', { name: '지난 오늘의 발자취' })
    await card.getByRole('button', { name: /자정 전 그날$/ }).waitFor()
    // 탭을 다시 그리지 않고(보이는 상태 그대로) 자정을 넘긴다.
    await night.clock.setFixedTime(new Date('2026-06-16T00:01:00+09:00'))
    await card.getByRole('button', { name: '닫기, 지난 오늘의 발자취 오늘은 숨기기', exact: true }).click()
    await card.waitFor({ state: 'detached' })
    await untilMarks(night, (marks) => marks.memoriesHiddenOn === '2026-06-16')
    await tab(night, '지도')
    await tab(night, '기록')
    await night.getByRole('heading', { name: '자정 뒤 그날', exact: true }).waitFor()
    assert.equal(await card.count(), 0, '자정 뒤 닫은 카드가 새 날짜의 기록으로 다시 뜨면 안 된다')
    assert.deepEqual(errors, [])
    await nightContext.close()
  })
  await check('다른 탭이 남긴 완주 표시를 이 탭의 저장이 덮지 않음 (R-19)', async () => {
    const twoContext = await revisitContextOf()
    const mine = await pageFor(twoContext)
    for (const name of maglevBeforeLast)
      await saveAt(name, other, `두 탭 ${name}`, mine)
    // 다른 탭이 신림선 완주를 남긴다. 알림을 꺼서 이 탭의 화면 캐시는 그 표시를 모르는 채로 둔다.
    const otherTab = await twoContext.newPage()
    await otherTab.goto(base)
    await otherTab.getByRole('navigation', { name: '주 메뉴' }).waitFor()
    await otherTab.evaluate(async () => {
      BroadcastChannel.prototype.postMessage = () => {}
      const { mutate } = await import('/src/local/storage.ts')
      await mutate((state) => {
        state.revisit.celebrations.lines.push('line-sillim')
      })
    })
    await otherTab.close()
    assert.equal(await saveAt('인천국제공항', other, '두 탭 마지막 역', mine), `자기부상 완주! ${maglevTotal}역을 모두 다녀왔어요`)
    const { lines } = (await marksOf(mine)).celebrations
    assert.equal(lines.includes('line-sillim'), true, '다른 탭이 남긴 완주 표시가 남아야 한다')
    assert.equal(lines.length, 2)
    assert.deepEqual(errors, [])
    await twoContext.close()
  })
  await check('한 창에서 닫은 지난 오늘 카드는 다른 창에서도 바로 숨음 (R-14)', async () => {
    const twinContext = await revisitContextOf()
    const left = await pageFor(twinContext)
    await saveAt('용유', near, '두 창 작년 오늘', left)
    const right = await pageFor(twinContext)
    for (const page of [left, right]) {
      await tab(page, '기록')
      await page.getByRole('region', { name: '지난 오늘의 발자취' }).waitFor()
    }
    await left
      .getByRole('region', { name: '지난 오늘의 발자취' })
      .getByRole('button', { name: '닫기, 지난 오늘의 발자취 오늘은 숨기기', exact: true })
      .click()
    await right.getByRole('region', { name: '지난 오늘의 발자취' }).waitFor({ state: 'detached', timeout: 5000 })
    assert.deepEqual(errors, [])
    await twinContext.close()
  })
  await check('다른 탭이 마지막 역을 채운 뒤 이 탭에서 기존 기록만 고치면 완주 축하 없음 (R-19)', async () => {
    const raceContext = await revisitContextOf()
    const first = await pageFor(raceContext)
    for (const [index, name] of maglevBeforeLast.entries())
      await saveAt(name, other, `경쟁 ${index + 1}`, first)
    // 다른 탭이 백업 복원처럼 마지막 역을 채운다. 알림(BroadcastChannel)이 이 탭에 닿기 전 상태를 만들려고
    // 그 탭의 알림만 끈다. 이 탭의 화면 캐시는 마지막 역만 빠진 채로 남는다.
    const second = await raceContext.newPage()
    await second.goto(base)
    await second.getByRole('navigation', { name: '주 메뉴' }).waitFor()
    await second.evaluate(async (lastCode) => {
      BroadcastChannel.prototype.postMessage = () => {}
      const { mutate } = await import('/src/local/storage.ts')
      await mutate((state) => {
        const map = state.maps[0]
        // 자기부상 인천국제공항역(공항철도 역과 다른 역 코드)
        map.records.push({ ...map.records[0], id: crypto.randomUUID(), stationCode: lastCode, place: '다른 탭 마지막 역', revision: 0 })
        map.revision++
      })
    }, maglevLast.code)
    await second.close()
    await edit(first, '경쟁 1')
    await first.getByLabel('기억할 이야기', { exact: false }).fill('메모만 고침')
    await first.getByRole('button', { name: '저장', exact: true }).click()
    await first.getByRole('dialog').getByText('메모만 고침').waitFor()
    assert.equal((await first.locator('.local-toast').textContent()).trim(), '저장했어요')
    assert.deepEqual(errors, [])
    await raceContext.close()
  })
  console.log(JSON.stringify({ passed, artifacts: directory }))
} catch (error) {
  console.error(error)
  if (browser)
    for (const [i, context] of browser.contexts().entries())
      for (const [j, page] of context.pages().entries()) {
        await page
          .screenshot({ path: resolve(directory, `failure-${i}-${j}.png`), fullPage: true })
          .catch(() => {})
        console.error(
          (
            await page
              .locator('body')
              .innerText()
              .catch(() => '')
          ).slice(-2200)
        )
      }
  console.error(output.slice(-1800))
  process.exitCode = 1
} finally {
  await browser?.close()
  server.kill()
  await once(server, 'exit').catch(() => {})
  await rm(resolve(directory, 'sharing.json'), { force: true })
}
