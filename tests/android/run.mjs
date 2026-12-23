import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { _android, chromium } from 'playwright'

const pkg = 'com.nemo9.dongnebaljachwi'
const apk = resolve('output/android/dongne-baljachwi-debug.apk')
const output = resolve('tmp/android-qa')
await mkdir(output, { recursive: true })
const base = 'http://127.0.0.1:8787'
const secret = 'emulator-only-turn-fixture'
const turnArgs = ['-n', '--no-cli', '--no-tls', '--no-dtls', '--allow-loopback-peers',
  '--listening-port=13478', '--min-port=49160', '--max-port=49200',
  '--realm=emulator.test', '--use-auth-secret', `--static-auth-secret=${secret}`, '--log-file=stdout']
// coturn은 Windows용 배포가 없어 Windows 개발 PC에서는 Docker 컨테이너로 띄운다.
// - 컨테이너 안에서는 모든 주소에서 받아야 포트 연결이 닿고, 바깥 노출은 호스트 루프백으로만 묶는다.
// - 중계 주소는 127.0.0.1로 고정하지 않고 컨테이너 주소를 쓰게 둔다. 집 회선처럼 STUN이 공인
//   주소(srflx)를 돌려주면 루프백에 묶인 중계 소켓이 그 주소로 보내다 EINVAL을 받고, 그 뒤로
//   중계끼리의 전달까지 멈춰 연결이 맺어지지 않았다(2026-12-22 확인).
const turnContainer = 'dongne-baljachwi-android-turn'
const turn = process.platform === 'win32'
  ? spawn('docker', ['run', '--rm', '--name', turnContainer, '-p', '127.0.0.1:13478:13478',
    'coturn/coturn:4.7', ...turnArgs, '--listening-ip=0.0.0.0'], { stdio: ['ignore', 'pipe', 'pipe'] })
  : spawn('turnserver', [...turnArgs, '--listening-ip=127.0.0.1', '--relay-ip=127.0.0.1'],
    { stdio: ['ignore', 'pipe', 'pipe'] })
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1',
  '--port', '8787', '--strictPort'], { stdio: ['ignore', 'pipe', 'pipe'], env: {
    ...process.env, VITE_STORAGE_BACKEND: 'local', SHARE_STATE_PATH: resolve(output, 'sharing.json'),
    SHARE_ALLOWED_ORIGINS: 'https://localhost', SHARE_TURN_SECRET: secret,
    SHARE_TURN_URLS: 'turn:127.0.0.1:13478?transport=tcp'
  } })
let logs = ''
for (const child of [server, turn]) {
  child.stdout.on('data', value => { logs += value.toString() })
  child.stderr.on('data', value => { logs += value.toString() })
}
const errors = []
const results = []
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='
let device, page, browser, guest
async function until(action, message, timeout = 30000) {
  const start = Date.now()
  while (Date.now() - start < timeout) {
    if (await action()) return
    await new Promise(resolve => setTimeout(resolve, 250))
  }
  throw new Error(message)
}
async function check(name, action) {
  await action()
  results.push(name)
  console.log('PASS ' + name)
}
async function openNative() {
  await device.shell(`am force-stop ${pkg}`)
  await device.shell(`am start -W -n ${pkg}/.MainActivity`)
  // 새 프로세스의 WebView에 소켓 이름(pid)으로 붙는다. 패키지 이름으로 찾으면 Playwright가 기억해 둔
  // 이전 프로세스의 WebView를 돌려줄 때가 있어, 스크린샷 도중 'Target page closed'로 실패했다.
  const pid = (await device.shell(`pidof ${pkg}`)).toString().trim().split(/\s+/)[0]
  const view = await device.webView({ socketName: `webview_devtools_remote_${pid}` }, { timeout: 45000 })
  const next = await view.page()
  page = next
  next.setDefaultTimeout(30000)
  next.on('pageerror', error => errors.push(error.message))
  next.on('dialog', dialog => void dialog.accept())
  try {
    await next.getByRole('heading', { name: '오늘의 발자취는 어디인가요' }).waitFor()
  } catch (error) {
    await writeFile(resolve(output, 'startup.json'), JSON.stringify({ url: next.url(),
      body: await next.locator('body').innerText(), errors }, null, 2))
    throw error
  }
  return next
}
async function tab(target, name) {
  await target.getByRole('navigation', { name: '주 메뉴' }).getByRole('button', { name, exact: true }).click()
}
async function close(target) {
  await target.getByRole('dialog').getByRole('button', { name: '닫기', exact: true }).last().click()
}
async function fileInput(locator, data, name, type) {
  // 파일 선택 뒤의 전처리·네이티브 저장 경로를 검증한다. OS 사진 선택기 자체는 별도 실기기 항목이다.
  await locator.evaluate((input, file) => {
    const bytes = Uint8Array.from(atob(file.data), char => char.charCodeAt(0))
    const transfer = new DataTransfer()
    transfer.items.add(new File([bytes], file.name, { type: file.type }))
    input.files = transfer.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, { data, name, type })
}
async function makeRecord(target, title, photo = false) {
  await tab(target, '지도')
  await target.getByRole('textbox', { name: '역 이름 검색' }).fill('성수')
  await target.locator('.local-results button').first().click()
  await target.getByRole('button', { name: '이 역에 기록 남기기 ＋', exact: true }).click()
  await target.getByLabel('장소 이름', { exact: false }).fill(title)
  await target.getByLabel('기억할 이야기', { exact: false }).fill('Android VM 실제 SQLite·사진 기록')
  if (photo) {
    await fileInput(target.getByLabel('사진 파일 선택'), png, 'fixture.png', 'image/png')
    await target.getByAltText('첨부 사진 1').waitFor()
  }
  await target.getByRole('button', { name: '저장', exact: true }).click()
  await target.getByRole('dialog').getByRole('heading', { name: title, exact: true }).waitFor()
  await close(target)
}
async function photos(target) {
  await target.waitForFunction(() => [...document.querySelectorAll('.local-record img')]
    .some(image => image.complete && image.naturalWidth > 0))
}
try {
  await until(async () => {
    try { return (await fetch(base + '/api/device-share/health')).ok } catch { return false }
  }, '검증 서버 시작 실패')
  const devices = await _android.devices()
  assert(devices.length, 'Android emulator not found')
  device = devices[0]
  assert.equal((await device.shell('getprop ro.kernel.qemu')).toString().trim(), '1',
    'This test only runs on a disposable emulator, never a personal phone')
  execFileSync('adb', ['-s', device.serial(), 'reverse', 'tcp:8787', 'tcp:8787'])
  execFileSync('adb', ['-s', device.serial(), 'reverse', 'tcp:13478', 'tcp:13478'])
  await device.shell('logcat -c')
  // CI는 매번 새 에뮬레이터지만 개발 PC에서는 같은 에뮬레이터를 다시 쓰므로 이전 실행의 기록을 지운다.
  // 위에서 에뮬레이터임을 확인했으므로 개인 폰의 데이터에는 닿지 않는다.
  await device.shell(`pm uninstall ${pkg}`)
  await device.installApk(apk)
  page = await openNative()
  await check('Android 네이티브 SQLite와 사진 파일에 저장', async () => {
    assert.equal(await page.evaluate(() => window.Capacitor.getPlatform()), 'android')
    await makeRecord(page, '가상 기기 첫 기록', true)
    assert.match((await device.shell(`run-as ${pkg} ls databases`)).toString(), /baljachwi_device/)
    assert.match((await device.shell(`run-as ${pkg} find files -type f`)).toString(), /\.jpg/)
  })
  await check('강제 종료·재실행 뒤 글과 사진 유지', async () => {
    page = await openNative()
    await tab(page, '기록')
    await page.getByRole('heading', { name: '가상 기기 첫 기록', exact: true }).waitFor()
    await photos(page)
    // fullPage는 WebView 화면 크기를 바꿔 찍는데, Android WebView에서는 그 도중 연결이 끊겨 실패하는 일이 잦다.
    await page.screenshot({ path: resolve(output, 'native-persisted.png') })
  })
  await check('동일 서명 APK 덮어 설치 뒤 데이터 유지', async () => {
    await device.installApk(apk)
    page = await openNative()
    await tab(page, '기록')
    await page.getByRole('heading', { name: '가상 기기 첫 기록', exact: true }).waitFor()
    await photos(page)
  })
  await check('하드웨어 뒤로가기는 쓰던 기록을 지키고 열린 창부터 닫음', async () => {
    // @capacitor/app 처리 전에는 뒤로가기 한 번에 앱이 꺼져 쓰던 기록이 확인 없이 사라졌다.
    const back = async () => {
      await device.shell('input keyevent 4')
      await page.waitForTimeout(800)
    }
    const inApp = async () =>
      (await device.shell('dumpsys activity activities | grep -m1 topResumedActivity')).toString().includes(pkg)
    await tab(page, '지도')
    await page.getByRole('textbox', { name: '역 이름 검색' }).fill('성수')
    await page.locator('.local-results button').first().click()
    await page.getByRole('button', { name: '이 역에 기록 남기기 ＋', exact: true }).click()
    await page.getByLabel('장소 이름', { exact: false }).fill('뒤로가기 확인')
    // 소프트 키보드가 떠 있으면 첫 뒤로가기는 키보드만 닫는다. 포커스를 빼고 키보드가 남아 있으면 먼저 닫는다.
    await page.evaluate(() => document.activeElement?.blur())
    await page.waitForTimeout(500)
    if ((await device.shell('dumpsys input_method | grep -m1 mInputShown')).toString().includes('mInputShown=true')) await back()
    await back()
    assert(await inApp(), '편집 중 뒤로가기에 앱이 꺼짐')
    await page.getByRole('alertdialog').getByRole('button', { name: '나가기' }).click()
    await page.getByRole('dialog').waitFor({ state: 'detached' })
    await back()
    assert.equal(await page.locator('.local-sheet:not(.local-start)').count(), 0, '역 시트가 닫히지 않음')
    assert(await inApp(), '역 시트에서 뒤로가기에 앱이 꺼짐')
    // 탭을 옮겨 온 기록이 있으면 이전 탭으로 먼저 돌아가고, 더 돌아갈 곳이 없을 때 앱을 내린다.
    for (let i = 0; i < 4 && (await inApp()); i++) await back()
    assert(!(await inApp()), '첫 화면에서 뒤로가기가 앱을 내리지 않음')
    page = await openNative()
  })
  let backup
  await check('네이티브 암호화 백업 파일·공유 시트 생성', async () => {
    await tab(page, '내 정보')
    await page.getByRole('button', { name: '암호화 백업·복원 열기' }).click()
    await page.getByLabel('백업 암호', { exact: true }).fill('emulator-fixture-password')
    await page.getByRole('button', { name: '전체 맵·사진 백업 파일 만들기' }).click()
    let path = ''
    await until(async () => {
      path = (await device.shell(`run-as ${pkg} find cache -name '*.baljachwi'`)).toString().trim().split('\n')[0]
      return path.endsWith('.baljachwi')
    }, 'Native backup file was not created')
    await until(async () => /ChooserActivity|IntentResolver|ResolverActivity/i.test(
      (await device.shell('dumpsys activity activities')).toString()), 'Native share sheet did not open')
    // 에뮬레이터 셸의 비 ASCII 경로 인코딩에 의존하지 않고 앱 내부에서 와일드카드를 확장한다.
    backup = Buffer.from((await device.shell(`run-as ${pkg} sh -c "base64 cache/backups/*.baljachwi"`)).toString(), 'base64')
    assert.equal(backup.subarray(0, 8).toString(), 'BALJENC1')
    // 공유 시트 취소 후 앱으로 돌아온다. 외부 보관 성공으로 계산하지 않는다.
    await device.shell('input keyevent 4')
    // Android가 공유 시트 종료 시 WebView를 다시 만들 수 있으므로 앱을 재시작해 다시 연결한다.
    page = await openNative()
    await tab(page, '내 정보')
  })
  await check('잘못된 암호 거부·지운 사진 기록을 백업에서 되살림', async () => {
    // 같은 기기의 원본 맵에 합쳐 복원하므로(QA #3), 사진 기록 하나를 지운 뒤 그것만 되살아나는지 본다.
    await tab(page, '기록')
    await page.locator('.local-record')
      .filter({ has: page.getByRole('heading', { name: '가상 기기 첫 기록', exact: true }) })
      .getByRole('button').click()
    const detail = page.getByRole('dialog')
    await detail.getByRole('button', { name: '더보기' }).click()
    await detail.getByRole('button', { name: '삭제', exact: true }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '삭제', exact: true }).click()
    await page.getByRole('status').filter({ hasText: '삭제했어요' }).waitFor()
    await tab(page, '내 정보')
    await page.getByRole('button', { name: '암호화 백업·복원 열기' }).click()
    await fileInput(page.getByLabel('복원할 백업 파일'), backup.toString('base64'), 'fixture.baljachwi', 'application/octet-stream')
    await page.getByLabel('백업 암호', { exact: true }).fill('wrong-password')
    await page.getByRole('button', { name: '백업에서 복원', exact: true }).click()
    await page.getByRole('dialog').getByRole('alert').waitFor()
    assert.equal(await page.getByLabel('현재 맵', { exact: true }).locator('option').count(), 1)
    await page.getByLabel('백업 암호', { exact: true }).fill('emulator-fixture-password')
    await page.getByRole('button', { name: '백업에서 복원', exact: true }).click()
    await page.getByText(/^기록 1개를 복원했어요\./).waitFor()
    assert.equal(await page.getByLabel('현재 맵', { exact: true }).locator('option').count(), 1)
    await tab(page, '기록')
    await page.getByRole('heading', { name: '가상 기기 첫 기록', exact: true }).waitFor()
    await photos(page)
  })
  browser = await chromium.launch({ headless: true })
  guest = await browser.newPage({ viewport: { width: 390, height: 844 } })
  guest.on('dialog', dialog => void dialog.accept())
  guest.on('pageerror', error => errors.push(error.message))
  await guest.goto(base)
  await guest.getByRole('heading', { name: '오늘의 발자취는 어디인가요' }).waitFor()
  await check('Android 원본에서 Chromium 상대에게 실제 WebRTC 사진 공유', async () => {
    await tab(page, '내 정보')
    await page.getByLabel('공유 연결 서버').fill(base)
    await page.getByRole('button', { name: '이 맵의 공유 코드 만들기' }).click()
    const code = (await page.getByLabel('공유 코드', { exact: true }).textContent()).trim()
    await tab(guest, '내 정보')
    await guest.getByLabel('초대받은 공유 코드').fill(code)
    await guest.getByRole('button', { name: '코드로 연결 요청' }).click()
    await page.getByTestId('pair-phrase').waitFor()
    await page.getByRole('button', { name: '이 기기 연결 허용' }).click()
    await guest.getByText('최신 기록과 사진을 기기에 저장했어요.', { exact: true }).waitFor({ timeout: 90000 })
    await tab(guest, '기록')
    await guest.getByRole('heading', { name: '가상 기기 첫 기록', exact: true }).waitFor()
    await photos(guest)
    await guest.screenshot({ path: resolve(output, 'browser-received.png'), fullPage: true })
    await makeRecord(page, '연결 중 추가 기록')
    await guest.getByRole('heading', { name: '연결 중 추가 기록', exact: true }).waitFor({ timeout: 60000 })
  })
  await check('연결 해제 뒤 양쪽 사본 보존·독립 작성', async () => {
    await tab(page, '내 정보')
    await page.getByRole('button', { name: '연결 끊고 개인 맵으로' }).click()
    await page.getByRole('alertdialog').getByRole('button', { name: '연결 끊기', exact: true }).click()
    await guest.getByText('독립된 개인 맵이에요.', { exact: false }).waitFor()
    await makeRecord(page, 'Android 독립 기록')
    await makeRecord(guest, '브라우저 독립 기록')
    await tab(page, '기록')
    await tab(guest, '기록')
    assert.equal(await page.getByRole('heading', { name: '브라우저 독립 기록', exact: true }).count(), 0)
    assert.equal(await guest.getByRole('heading', { name: 'Android 독립 기록', exact: true }).count(), 0)
    await photos(page)
    await photos(guest)
  })
  assert.deepEqual(errors, [])
  await writeFile(resolve(output, 'results.json'), JSON.stringify({ platform: 'Android emulator + Chromium',
    android: (await device.shell('getprop ro.build.version.release')).toString().trim(),
    passed: results, limitations: ['OS 사진 선택기 실제 조작', '백업 외부 보관 완료', '두 실제 휴대폰·다른 통신망'] }, null, 2))
  console.log(`${results.length} Android emulator checks passed`)
} catch (error) {
  if (page) await page.screenshot({ path: resolve(output, 'failure.png') }).catch(() => {})
  // 로그 수집이 실패해도 원래 실패 원인을 가리지 않도록 shell 호출까지 catch 안에 둔다.
  if (device) await device.shell('logcat -d -s Capacitor Capacitor/Console Capacitor/Plugin chromium AndroidRuntime')
    .then(log => writeFile(resolve(output, 'logcat.txt'), log)).catch(() => {})
  await writeFile(resolve(output, 'server.log'), logs)
  throw error
} finally {
  await browser?.close()
  await device?.close()
  server.kill()
  turn.kill()
  // docker 클라이언트를 끝내도 컨테이너는 남으므로 직접 멈춘다.
  if (process.platform === 'win32')
    try { execFileSync('docker', ['stop', turnContainer], { stdio: 'ignore' }) } catch {}
}
