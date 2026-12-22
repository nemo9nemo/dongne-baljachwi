// 앱 아이콘·시작 화면 PNG를 design/app-icon.svg의 표시 하나에서 만든다.
// 한 원본에서 모든 크기를 다시 그려야 밀도별 아이콘의 모양이 어긋나지 않는다.
// 실행: node scripts/build-app-icons.mjs  (Playwright Chromium으로 SVG를 래스터화)
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const res = resolve('android/app/src/main/res')
const mark = await readFile(resolve('design/app-icon.svg'), 'utf8')
// 토큰(src/styles/tokens.css)의 --yellow, --paper와 같은 값. 네이티브 자원은 CSS 변수를 못 읽는다.
const YELLOW = '#ffe98a'
const PAPER = '#fafaf7'
const inner = mark.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '')

// 적응형 아이콘 전경은 108dp 중 가운데 72dp만 보이고, 런처가 모양을 자른다.
const foreground = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">${inner}</svg>`
// 적응형 아이콘이 없는 런처용: 보이는 72dp만 잘라 둥근 사각형/원 바탕을 깐다.
/** @param {boolean} round */
const legacy = (round) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 18 72 72">
  ${round ? `<circle cx="54" cy="54" r="36" fill="${YELLOW}"/>` : `<rect x="18" y="18" width="72" height="72" rx="16" fill="${YELLOW}"/>`}
  ${inner}</svg>`
// 시작 화면(Android 11 이하): 종이색 바탕 가운데 아이콘.
/** @param {number} w @param {number} h */
const splash = (w, h) => {
  const size = Math.min(w, h) * 0.28
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">
  <rect width="${w}" height="${h}" fill="${PAPER}"/>
  <svg x="${(w - size) / 2}" y="${(h - size) / 2}" width="${size}" height="${size}" viewBox="18 18 72 72">
    <rect x="18" y="18" width="72" height="72" rx="16" fill="${YELLOW}"/>${inner}
  </svg></svg>`
}

const browser = await chromium.launch()
const page = await browser.newPage()
/** @param {string} svg @param {number} width @param {number} height @param {string} path */
async function render(svg, width, height, path) {
  await page.setViewportSize({ width, height })
  await page.setContent(`<html><body style="margin:0;background:transparent">${svg.replace('<svg ', `<svg width="${width}" height="${height}" `)}</body></html>`)
  await writeFile(path, await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width, height } }))
}
const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 }
for (const [name, scale] of Object.entries(densities)) {
  const dir = resolve(res, 'mipmap-' + name)
  await render(foreground, 108 * scale, 108 * scale, resolve(dir, 'ic_launcher_foreground.png'))
  await render(legacy(false), 48 * scale, 48 * scale, resolve(dir, 'ic_launcher.png'))
  await render(legacy(true), 48 * scale, 48 * scale, resolve(dir, 'ic_launcher_round.png'))
  // Capacitor 기본 시작 화면과 같은 크기(세로 320×480dp 기준)로 다시 그린다.
  await render(splash(320 * scale, 480 * scale), 320 * scale, 480 * scale, resolve(res, `drawable-port-${name}`, 'splash.png'))
  await render(splash(480 * scale, 320 * scale), 480 * scale, 320 * scale, resolve(res, `drawable-land-${name}`, 'splash.png'))
}
await render(splash(480, 320), 480, 320, resolve(res, 'drawable', 'splash.png'))
// 스토어 등록용 512×512 아이콘(Play Console은 바탕을 채운 정사각형을 요구한다).
await render(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 18 72 72"><rect x="18" y="18" width="72" height="72" fill="${YELLOW}"/>${inner}</svg>`,
  512, 512, resolve('design', 'app-icon-512.png'))
await browser.close()
console.log('app icons written')
