/** processScan.classify 纯函数测试 */
import assert from 'node:assert'

// 从源码里抽出来的常量和分类逻辑（镜像测试，避免依赖 Electron）
const SYSTEM_BLACKLIST = new Set([
  'system', 'explorer', 'svchost', 'dwm', 'csrss', 'lsass', 'winlogon', 'pecklean'
])
const SAFE_KILL = new Set(['updater', 'wpsupdate', 'tencentdl'])
const SELF = new Set(['pecklean', 'electron'])

function lower(s: string): string {
  return s.toLowerCase()
}

interface P { windowTitle: string }

function classify(name: string, group: P[]): { category: string; safeToKill: boolean; reason: string } {
  const n = lower(name)
  if (SELF.has(n)) return { category: 'system', safeToKill: false, reason: '本应用进程' }
  if (SYSTEM_BLACKLIST.has(n)) return { category: 'system', safeToKill: false, reason: 'Windows 关键进程' }
  if (SAFE_KILL.has(n)) return { category: 'safe-kill', safeToKill: true, reason: '后台升级器/广告组件' }
  const withWindow = group.filter((p) => p.windowTitle)
  if (withWindow.length === 0 && group.length >= 3) return { category: 'duplicate', safeToKill: false, reason: '多后台实例' }
  return { category: 'user-app', safeToKill: false, reason: '用户应用' }
}

// ── 测试 ──
let passed = 0
function test(name: string, fn: () => void): void {
  try { fn(); passed++; console.log(`  ✓ ${name}`) } catch (e) { console.error(`  ✗ ${name}: ${(e as Error).message}`) }
}

test('explorer 判为系统不可杀', () => {
  const r = classify('explorer', [])
  assert.equal(r.category, 'system')
  assert.equal(r.safeToKill, false)
})

test('svchost 判为系统', () => {
  assert.equal(classify('svchost', []).category, 'system')
})

test('pecklean 判为自身', () => {
  assert.equal(classify('Pecklean', []).category, 'system')
})

test('updater 判为可关', () => {
  const r = classify('Updater', [])
  assert.equal(r.category, 'safe-kill')
  assert.equal(r.safeToKill, true)
})

test('wpsupdate 判为可关', () => {
  assert.equal(classify('wpsupdate', []).category, 'safe-kill')
})

test('普通应用单窗口 → user-app', () => {
  const r = classify('notepad', [{ windowTitle: 'Untitled' }])
  assert.equal(r.category, 'user-app')
})

test('普通应用多实例带窗口 → user-app（不是重复）', () => {
  const r = classify('chrome', [{ windowTitle: 'A' }, { windowTitle: 'B' }])
  assert.equal(r.category, 'user-app')
})

test('无窗口多实例(>=3) → duplicate 但不自动杀', () => {
  const r = classify('node', [{ windowTitle: '' }, { windowTitle: '' }, { windowTitle: '' }])
  assert.equal(r.category, 'duplicate')
  assert.equal(r.safeToKill, false)
})

test('无窗口2实例 → 不算重复', () => {
  const r = classify('node', [{ windowTitle: '' }, { windowTitle: '' }])
  assert.equal(r.category, 'user-app')
})

console.log(`\n${passed}/9 通过`)
