/** IPC 注册：渲染进程唯一入口 */
import { ipcMain, app, BrowserWindow, dialog } from 'electron'
import { scanJunk, cleanJunk, cancelJunk, JUNK_IDS } from './core/junk'
import { scanPrivacy, cleanPrivacy } from './core/privacy'
import { listStartup, toggleStartup, listProcesses, killProcess } from './core/startup'
import { scanBackground, killPids } from './core/processScan'
import { findBigFiles, findDuplicates, deleteFiles, DEFAULT_BIG_ROOTS } from './core/files'
import { listApps, uninstallApp, scanLeftovers, cleanLeftovers } from './core/uninstall'
import { listPresets, listDrives as listMoveDrives, dirSize, defaultTarget, moveDirectory } from './core/move'
import { getScheduleStatus, saveSchedule, runAutoClean } from './core/schedule'
import {
  scanOptimize,
  applyOptimize,
  undoOptimize,
  undoAllOptimize,
  restartExplorer,
  runFullDiagnosis,
  OPTIMIZE_ITEMS
} from './core/optimize'
import { listDrives, analyzeDefrag, runDefrag, memoryInfo, memoryBoost } from './core/system'
import { scanRuntimes, summarize } from './core/runtime'
import { loadWhitelist, saveWhitelist } from './core/whitelist'
import { AppInfo, UninstallItem, LeftoverItem, ScheduleConfig, Lang } from '../shared/types'

function push(channel: string, payload: unknown): void {
  for (const win of BrowserWindow.getAllWindows()) {
    win.webContents.send(channel, payload)
  }
}

export function registerIpc(): void {
  ipcMain.handle('app:info', (): AppInfo => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    node: process.versions.node
  }))

  // ── 系统目录选择框 ──
  ipcMain.handle(
    'dialog:pickFolder',
    async (_e, opts: { title: string; defaultPath?: string }): Promise<string> => {
      const win = BrowserWindow.getAllWindows()[0]
      const options: Electron.OpenDialogOptions = {
        title: opts.title,
        defaultPath: opts.defaultPath,
        properties: ['openDirectory', 'createDirectory']
      }
      const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options)
      return res.canceled || !res.filePaths.length ? '' : res.filePaths[0]
    }
  )

  // ── 垃圾清理 ──
  ipcMain.handle('junk:scan', async (_e, ids: string[] | null) =>
    scanJunk(ids, (p) => push('junk:scan-progress', p))
  )
  ipcMain.handle('junk:clean', (_e, ids: string[]) =>
    cleanJunk(ids, (p) => push('junk:clean-progress', p))
  )
  ipcMain.handle('junk:ids', () => JUNK_IDS)
  ipcMain.handle('junk:cancel', () => cancelJunk())

  // ── 隐私清理 ──
  ipcMain.handle('privacy:scan', () => scanPrivacy())
  ipcMain.handle('privacy:clean', (_e, ids: string[]) => cleanPrivacy(ids))

  // ── 电脑加速 ──
  ipcMain.handle('startup:list', () => listStartup())
  ipcMain.handle('startup:toggle', (_e, id: string, enable: boolean, lang: Lang) => toggleStartup(id, enable, lang))
  ipcMain.handle('process:list', () => listProcesses())
  ipcMain.handle('process:kill', (_e, pid: number, lang: Lang) => killProcess(pid, lang))
  ipcMain.handle('process:scanBackground', () => scanBackground())
  ipcMain.handle('process:killPids', (_e, pids: number[]) => killPids(pids))

  // ── 大文件/重复文件 ──
  ipcMain.handle('files:bigRoots', () => DEFAULT_BIG_ROOTS)
  ipcMain.handle(
    'files:big',
    (_e, roots: string[], minMB: number) =>
      findBigFiles(roots, minMB, (current) => push('files:big-progress', current))
  )
  ipcMain.handle(
    'files:duplicates',
    (_e, roots: string[]) =>
      findDuplicates(roots, (scanned) => push('files:dup-progress', scanned))
  )
  ipcMain.handle('files:delete', (_e, paths: string[]) => deleteFiles(paths))

  // ── 软件卸载 ──
  ipcMain.handle('uninstall:list', () => listApps())
  ipcMain.handle('uninstall:remove', (_e, appItem: UninstallItem, lang: Lang) => uninstallApp(appItem, lang))
  ipcMain.handle('uninstall:leftovers', (_e, appItem: UninstallItem) => scanLeftovers(appItem))
  ipcMain.handle('uninstall:cleanLeftovers', (_e, items: LeftoverItem[]) => cleanLeftovers(items))

  // ── 目录搬移 ──
  ipcMain.handle('move:presets', () => listPresets())
  ipcMain.handle('move:drives', () => listMoveDrives())
  ipcMain.handle('move:size', (_e, dir: string) => dirSize(dir))
  ipcMain.handle('move:defaultTarget', (_e, src: string, drive: string) => defaultTarget(src, drive))
  ipcMain.handle(
    'move:run',
    (_e, src: string, dest: string, lang: Lang) =>
      moveDirectory(src, dest, (p) => push('move:progress', p), lang)
  )

  // ── 定时清理 ──
  ipcMain.handle('schedule:get', () => getScheduleStatus())
  ipcMain.handle('schedule:save', (_e, cfg: ScheduleConfig, lang: Lang) => saveSchedule(cfg, lang))
  ipcMain.handle('schedule:runNow', (_e, lang: Lang) => runAutoClean(lang))

  // ── 系统优化 ──
  ipcMain.handle('optimize:items', () => OPTIMIZE_ITEMS.map((o) => ({ id: o.id, group: o.group, needRestartExplorer: o.needRestartExplorer })))
  ipcMain.handle('optimize:scan', () => scanOptimize())
  ipcMain.handle('optimize:apply', (_e, ids: string[]) => applyOptimize(ids))
  ipcMain.handle('optimize:undo', (_e, ids: string[]) => undoOptimize(ids))
  ipcMain.handle('optimize:undoAll', () => undoAllOptimize())
  ipcMain.handle('optimize:restartExplorer', () => restartExplorer())

  // ── 全面体检 ──
  ipcMain.handle('diagnose:run', () => runFullDiagnosis())

  // ── 磁盘碎片整理 + 内存加速 ──
  ipcMain.handle('system:drives', () => listDrives())
  ipcMain.handle('system:defragAnalyze', (_e, drive: string) => analyzeDefrag(drive))
  ipcMain.handle('system:defragRun', async (_e, drive: string) => {
    return runDefrag(drive, (msg) => push('system:defrag-progress', { drive, msg }))
  })
  ipcMain.handle('system:memoryInfo', () => memoryInfo())
  ipcMain.handle('system:memoryBoost', async () => {
    return memoryBoost({ onProgress: (msg) => push('system:memory-progress', msg) })
  })

  // ── DLL / 运行库检测 ──
  ipcMain.handle('runtime:scan', async () => {
    const items = await scanRuntimes()
    return { items, summary: summarize(items) }
  })

  // ── 防误删白名单 ──
  ipcMain.handle('whitelist:get', () => loadWhitelist())
  ipcMain.handle('whitelist:set', (_e, patterns: string[]) => {
    saveWhitelist(patterns)
    return loadWhitelist()
  })
}
