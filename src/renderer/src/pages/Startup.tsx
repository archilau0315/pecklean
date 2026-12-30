import { useEffect, useState } from 'react'
import { formatBytes } from './fmt'
import { useI18n } from '../i18n'
import { startupLocation } from '../i18n/helpers'
import type { StartupItem, ProcessItem, ProcGroupResult } from '../../../shared/types'

export default function Startup(): React.JSX.Element {
  const { t, lang } = useI18n()
  const [tab, setTab] = useState<'startup' | 'process' | 'background'>('startup')
  const [items, setItems] = useState<StartupItem[]>([])
  const [procs, setProcs] = useState<ProcessItem[]>([])
  const [bgGroups, setBgGroups] = useState<ProcGroupResult[]>([])
  const [msg, setMsg] = useState('')
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<Set<number>>(new Set())

  const loadStartup = async (): Promise<void> => {
    setLoading(true)
    try {
      setItems(await window.api.startupList())
    } finally {
      setLoading(false)
    }
  }
  const loadProcs = async (): Promise<void> => {
    setLoading(true)
    try {
      setProcs(await window.api.processList())
    } finally {
      setLoading(false)
    }
  }
  const loadBg = async (): Promise<void> => {
    setLoading(true)
    try {
      setBgGroups(await window.api.processScanBackground())
      setSelected(new Set())
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (tab === 'startup') loadStartup()
    else if (tab === 'process') loadProcs()
    else loadBg()
  }, [tab])

  const toggle = async (item: StartupItem): Promise<void> => {
    if (item.hive === 'HKLM' && !confirm(t('startup.uacConfirm', { name: item.name }))) return
    const r = await window.api.startupToggle(item.id, !item.enabled, lang)
    setMsg(`${item.name}: ${r.message}`)
    loadStartup()
  }

  const kill = async (p: ProcessItem): Promise<void> => {
    if (!confirm(t('startup.killConfirm', { name: p.name, pid: p.pid }))) return
    const r = await window.api.processKill(p.pid, lang)
    setMsg(`${p.name}: ${r.message}`)
    loadProcs()
  }

  const toggleSelect = (pid: number): void => {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(pid)) next.delete(pid)
      else next.add(pid)
      return next
    })
  }

  const killSelected = async (): Promise<void> => {
    if (selected.size === 0) return
    if (!confirm(`确定关闭选中的 ${selected.size} 个进程？`)) return
    const r = await window.api.processKillPids(Array.from(selected))
    setMsg(`已关闭 ${r.killed} 个，失败 ${r.failed} 个`)
    loadBg()
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>{t('startup.title')}</h1>
        <div className="tabs">
          <button className={`tab ${tab === 'startup' ? 'active' : ''}`} onClick={() => setTab('startup')}>
            {t('startup.tab.startup')}
          </button>
          <button className={`tab ${tab === 'process' ? 'active' : ''}`} onClick={() => setTab('process')}>
            {t('startup.tab.process')}
          </button>
          <button className={`tab ${tab === 'background' ? 'active' : ''}`} onClick={() => setTab('background')}>
            {t('startup.tab.background')}
          </button>
        </div>
      </div>
      {msg && <div className="result-box">{msg}</div>}
      {loading && <div className="progress-line">{t('startup.loading')}</div>}

      {tab === 'startup' && !loading && (
        <div className="category">
          {items.map((i) => (
            <div key={i.id} className="item-row">
              <span className="item-name">
                {i.name}
                <span className={`badge ${i.enabled ? 'on' : 'off'}`}>
                  {i.enabled ? t('startup.enabled') : t('startup.disabled')}
                </span>
              </span>
              <span className="item-samples" title={i.command}>
                {t('startup.commandWithLoc', { command: i.command, location: startupLocation(t, i) })}
              </span>
              <button className="btn small" onClick={() => toggle(i)}>
                {i.enabled ? t('startup.disable') : t('startup.enable')}
              </button>
            </div>
          ))}
          {items.length === 0 && <div className="empty-state">{t('startup.empty')}</div>}
        </div>
      )}

      {tab === 'process' && !loading && (
        <div className="category">
          {procs.map((p) => (
            <div key={p.pid} className="item-row">
              <span className="item-name">{p.name}</span>
              <span className="item-samples">{t('startup.pid', { pid: p.pid })}</span>
              <span className="item-size">{formatBytes(p.memMB * 1024 * 1024)}</span>
              <button className="btn small danger" onClick={() => kill(p)}>
                {t('startup.kill')}
              </button>
            </div>
          ))}
        </div>
      )}

      {tab === 'background' && !loading && (
        <div className="category">
          <div style={{ marginBottom: 12, display: 'flex', gap: 8 }}>
            <button className="btn small danger" disabled={selected.size === 0} onClick={killSelected}>
              关闭选中 ({selected.size})
            </button>
            <button className="btn small" onClick={loadBg}>刷新</button>
          </div>
          {bgGroups.map((g) => (
            <div key={g.name} className="item-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="item-name">
                  {g.name}
                  <span className={`badge ${g.safeToKill ? 'on' : 'off'}`}>
                    {g.category === 'safe-kill' ? '可关' : g.category === 'system' ? '系统' : g.isDuplicate ? '重复' : '应用'}
                  </span>
                </span>
                <span className="item-samples">{g.reason}</span>
                <span className="item-size">{g.totalMemMB} MB</span>
              </div>
              {g.procs.map((p) => (
                <div key={p.pid} style={{ display: 'flex', alignItems: 'center', gap: 8, paddingLeft: 24, fontSize: 12, color: '#888' }}>
                  <input type="checkbox" checked={selected.has(p.pid)} onChange={() => toggleSelect(p.pid)} />
                  <span>PID {p.pid}</span>
                  <span>{p.memMB} MB</span>
                  <span>{p.windowTitle || '(后台)'}</span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
