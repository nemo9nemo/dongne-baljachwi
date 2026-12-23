import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

// 토큰 파일에서 직접 색을 읽어 대비를 계산한다. 값을 복제해 두면 토큰이 바뀌어도 테스트가 통과해 버린다.
const css = readFileSync(new URL('../../src/styles/tokens.css', import.meta.url), 'utf8').replaceAll('\r\n', '\n')

function declarations(block) {
  const vars = new Map()
  for (const m of block.matchAll(/^\s*(--[\w-]+):\s*([^;]+);/gm)) vars.set(m[1], m[2].trim())
  return vars
}
const rootBlock = css.slice(css.indexOf(':root {'), css.indexOf('@media (prefers-color-scheme: dark)'))
const darkBlock = css.slice(css.indexOf('\n.dark {'))
const mediaBlock = css.slice(css.indexOf('@media (prefers-color-scheme: dark)'), css.indexOf('\n.dark {'))
const light = declarations(rootBlock)
const dark = new Map([...light, ...declarations(darkBlock)])

function resolve(vars, name, depth = 0) {
  const value = vars.get(name)
  assert.ok(value, `토큰 없음: ${name}`)
  const ref = value.match(/^var\((--[\w-]+)\)$/)
  if (ref && depth < 10) return resolve(vars, ref[1], depth + 1)
  return value
}
function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function ratio(vars, fg, bg) {
  const a = luminance(resolve(vars, fg)), b = luminance(resolve(vars, bg))
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

// [전경, 배경, 최소 대비] — 글자 4.5:1, 경계·아이콘 등 비텍스트 3:1
const pairs = [
  ['--color-text', '--color-bg', 4.5], ['--color-text', '--color-surface', 4.5],
  ['--color-text-muted', '--color-bg', 4.5], ['--color-text-muted', '--color-surface-muted', 4.5],
  ['--color-text-subtle', '--color-bg', 4.5], ['--color-text-subtle', '--color-surface', 4.5],
  ['--color-text-inverse', '--color-primary', 4.5],
  ['--color-accent-ink', '--color-accent', 4.5], ['--color-accent-ink', '--color-accent-hover', 4.5],
  ['--color-text', '--color-accent', 4.5],
  ['--color-border-strong', '--color-bg', 3],
]
for (const [name, vars] of [['라이트', light], ['다크', dark]]) {
  test(`${name}: 글자·포인트색 대비`, () => {
    for (const [fg, bg, min] of pairs) {
      if (fg === '--color-text' && bg === '--color-accent') continue // 포인트색 위 글자는 --color-accent-ink만 쓴다
      const r = ratio(vars, fg, bg)
      assert.ok(r >= min, `${fg} / ${bg} = ${r.toFixed(2)}:1 (최소 ${min})`)
    }
  })
}
test('@media 다크 블록과 .dark 블록의 시맨틱 색이 같다', () => {
  const a = declarations(mediaBlock), b = declarations(darkBlock)
  for (const [key, value] of a) {
    if (!key.startsWith('--color-') && !key.startsWith('--app-')) continue
    assert.equal(b.get(key), value, `${key} 가 두 다크 블록에서 다르다`)
  }
  assert.equal(a.size > 10, true)
  assert.match(mediaBlock, /:root:not\(\.light\):not\(\.dark\)/, '수동 라이트/다크 선택 시 OS 다크 블록이 꺼져야 한다')
})
