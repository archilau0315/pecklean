/** 后台进程扫描引擎：识别重复进程与可安全关闭的无用后台进程
 *
 * 设计原则：
 * 1. 列出所有进程（不只大内存），按名称分组
 * 2. 同名多实例 → 标记为「重复」（用户应用开多了）
 * 3. 内置关键系统进程黑名单 → 绝对不可杀
 * 4. 已知无用后台/升级器/广告组件 → 标记为「可安全关闭」
 */
import { runPowerShell } from './utils'

/** 单个进程的扫描结果 */
export interface ProcInfo {
  pid: number
  name: string
  /** 内存 MB */
  memMB: number
  /** 主窗口标题（空 = 后台进程） */
  windowTitle: string
  /** 进程可执行路径 */
  path: string
  /** 产品描述/公司 */
  description: string
}

/** 分组后的后台进程组 */
export interface ProcGroup {
  /** 进程名（不含 .exe） */
  name: string
  /** 同名下所有进程 */
  procs: ProcInfo[]
  /** 组内总内存 */
  totalMemMB: number
  /** 是否同名重复（>1 实例） */
  isDuplicate: boolean
  /** 是否可安全关闭（非系统关键、非当前活跃窗口） */
  safeToKill: boolean
  /** 分类标签 */
  category: 'system' | 'safe-kill' | 'duplicate' | 'user-app'
  /** 简短说明 */
  reason: string
}

/** 绝对不可杀的 Windows 关键进程（小写匹配） */
const SYSTEM_BLACKLIST = new Set([
  'system', 'system idle process', 'registry', 'smss', 'csrss', 'wininit',
  'winlogon', 'services', 'lsass', 'svchost', 'fontdrvhost', 'dwm',
  'sihost', 'taskhostw', 'explorer', 'runtimebroker', 'shellexperiencehost',
  'searchindexer', 'searchprotocolhost', 'searchapp', 'startmenuexperiencehost',
  'textinputhost', 'ctfmon', 'conhost', 'wuauserv', 'spoolsv', 'nod32krn',
  'msmpeng', 'securityhealthservice', 'windowsserver', 'pecklean'
])

/** 已知无用/可关闭的后台升级器、广告组件、残留服务（小写） */
const SAFE_KILL = new Set([
  // 常见软件升级/推送组件
  'updater', 'update', 'updateservice', 'googleupdateservice', 'googleupdate',
  'adobeupdateservice', 'adobeupdate', 'wpsupdate', 'wpscloudsvr', 'wpscenter',
  'qqprotect', 'qqexternal', 'qqbrowser', 'wechatapp', 'wechatapp',
  // 推送/广告
  'pushservice', 'push', 'adpush', 'tencentdl', 'tencentnotify',
  // 残留/下载器
  'baidunetdisk', 'baidunetdiskengine', 'yundetectservice',
  // 浏览器后台残留（非当前使用）
  'googlecrashhandler', 'chrome crashpad', 'msedge crashpad',
  // 游戏平台后台
  'steamwebhelper', 'epicgameslauncher', 'origin',
  // 常用但非关键的托盘
  'syntplpr', 'syntphelper', 'rtkauduservice', 'ravbg64'
])

/** 当前应用自身进程（不能杀自己） */
const SELF_NAMES = new Set(['pecklean', 'electron'])

function lower(s: string): string {
  return s.toLowerCase()
}

/** 同名多实例时，哪些算"真·重复残留"（其余是正常多进程架构） */
function classify(name: string, group: ProcInfo[]): { category: ProcGroup['category']; safeToKill: boolean; reason: string } {
  const n = lower(name)
  if (SELF_NAMES.has(n)) {
    return { category: 'system', safeToKill: false, reason: '本应用进程' }
  }
  if (SYSTEM_BLACKLIST.has(n)) {
    return { category: 'system', safeToKill: false, reason: 'Windows 关键进程' }
  }
  if (SAFE_KILL.has(n)) {
    return { category: 'safe-kill', safeToKill: true, reason: '后台升级器/广告组件，建议关闭' }
  }
  // 现代应用的多进程（无窗口 GPU/网络/渲染进程）属于正常架构，不自动标记
  // 但如果某组里完全没有任何主窗口，且实例 > 3，算"可能残留"供用户参考
  const withWindow = group.filter((p) => p.windowTitle)
  if (withWindow.length === 0 && group.length >= 3) {
    return { category: 'duplicate', safeToKill: false, reason: `${group.length} 个无窗口后台实例，请自行判断是否需要关闭` }
  }
  return { category: 'user-app', safeToKill: false, reason: '用户应用' }
}

/** 枚举所有进程：名称 / PID / 内存 / 窗口标题 / 路径 / 描述 */
async function enumerate(): Promise<ProcInfo[]> {
  const script = [
    'Get-Process | ForEach-Object {',
    '  $p = $_.ProcessName',
    '  $id = $_.Id',
    '  $mem = [math]::Round($_.WorkingSet64/1MB,1)',
    '  $title = ($_.MainWindowTitle) -replace "[|`r`n]"," "',
    '  $path = ($_.Path) -replace "[|`r`n]"," "',
    '  $desc = ($_.Description) -replace "[|`r`n]"," "',
    '  "{0}|{1}|{2}|{3}|{4}|{5}" -f $p,$id,$mem,$title,$path,$desc',
    '}'
  ].join('\r\n')
  const out = await runPowerShell(script, 60000)
  const list: ProcInfo[] = []
  for (const line of out.split(/\r?\n/)) {
    if (!line.includes('|')) continue
    const parts = line.split('|')
    if (parts.length < 3) continue
    const [name, pid, mem, title = '', path = '', desc = ''] = parts
    list.push({
      pid: parseInt(pid, 10) || 0,
      name,
      memMB: parseFloat(mem) || 0,
      windowTitle: title,
      path,
      description: desc
    })
  }
  return list
}

/** 扫描后台进程，返回扁平列表（每个进程一行，按组总内存降序） */
export async function scanBackground(): Promise<ProcGroup[]> {
  const all = await enumerate()
  const groups = new Map<string, ProcInfo[]>()
  for (const p of all) {
    const key = p.name.toLowerCase()
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(p)
  }
  const result: ProcGroup[] = []
  for (const [name, procs] of groups) {
    const totalMemMB = Math.round(procs.reduce((s, p) => s + p.memMB, 0) * 10) / 10
    const info = classify(name, procs)
    result.push({
      name,
      procs: procs.sort((a, b) => b.memMB - a.memMB),
      totalMemMB,
      isDuplicate: procs.length > 1,
      safeToKill: info.safeToKill,
      category: info.category,
      reason: info.reason
    })
  }
  result.sort((a, b) => b.totalMemMB - a.totalMemMB)
  return result
}

/** 关闭指定 PID 列表（逐个 taskkill） */
export async function killPids(pids: number[]): Promise<{ killed: number; failed: number }> {
  let killed = 0
  let failed = 0
  for (const pid of pids) {
    const r = await runPowerShell(`Stop-Process -Id ${pid} -Force -ErrorAction SilentlyContinue; if($?){'ok'}else{'fail'}`, 10000)
    if (r.includes('ok')) killed++
    else failed++
  }
  return { killed, failed }
}
