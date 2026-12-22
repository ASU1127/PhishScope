import {
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Globe2,
  GlobeLock,
  Link2,
  RefreshCw,
  ScanEye,
  Settings2,
  ShieldCheck,
} from 'lucide-preact'
import { useEffect, useState } from 'preact/hooks'
import { originFor, protects, scanPolicy, send } from '../shared/messages'
import type { InputMode, RecordItem } from '../shared/schema'
import { inspectTab, toggleSite } from './actions'
import { useScope } from './context'
import {
  Brand,
  IconButton,
  LangButton,
  RadarArtwork,
  RiskDial,
  Switch,
  actionText,
  bandIcons,
  bandName,
  channelIcons,
  channelName,
} from './kit'

export function Popup() {
  const { prefs, t, complain, refresh } = useScope()
  const [tab, setTab] = useState<chrome.tabs.Tab>()
  const [item, setItem] = useState<RecordItem>()
  const [loading, setLoading] = useState(true)
  const [permission, setPermission] = useState(false)
  const [restricted, setRestricted] = useState(false)
  const [disabled, setDisabled] = useState(false)
  const [value, input] = useState('')
  const [bad, invalid] = useState(false)
  async function rescan() {
    setLoading(true)
    setItem(undefined)
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      setTab(tab)
      const available = Boolean(tab?.id && tab.url && originFor(tab.url))
      setRestricted(!available)
      if (available) setItem(await inspectTab(tab.id!))
    } catch {
      setRestricted(true)
    } finally {
      setLoading(false)
    }
  }
  useEffect(() => {
    void rescan()
  }, [])
  async function go(route: string) {
    try {
      await send({ op: 'open', route })
      window.close()
    } catch (e) {
      complain(e)
    }
  }
  async function show() {
    if (!item) return
    try {
      await send({ op: 'show', report: item.report, id: item.id })
      window.close()
    } catch (e) {
      complain(e)
    }
  }
  async function checkLink(e: Event) {
    e.preventDefault()
    if (disabled) return
    invalid(false)
    setDisabled(true)
    try {
      const { work } = await import('./actions')
      const report = await work({ mode: 'link', payload: value, policy: scanPolicy(prefs) })
      const item = await send<RecordItem>({ op: 'save', report })
      await send({ op: 'show', report, id: item.id })
      window.close()
    } catch {
      invalid(true)
    } finally {
      setDisabled(false)
    }
  }
  const monitored = Boolean(tab?.url && protects(prefs, tab.url))
  async function guard() {
    if (prefs.guard === 'all') return go('settings')
    if (!tab?.url || !tab.id) return
    setPermission(true)
    try {
      await toggleSite(prefs, tab.url, tab.id)
      await refresh()
    } catch (e) {
      complain(e)
    } finally {
      setPermission(false)
    }
  }
  const report = item?.report
  const Icon = report ? bandIcons[report.band] : ScanEye
  const partial = report?.checks.content === 'partial'
  return (
    <main class="popup">
      <div class="popup-head">
        <Brand compact />
        <div class="button-row">
          <LangButton />
          <IconButton label={t('Settings', '防护设置')} icon={Settings2} onClick={() => go('settings')} />
        </div>
      </div>
      {loading ? (
        <div class="pop-loading">
          <RefreshCw size={26} class="spin" />
          {t('Inspecting this page…', '正在检查当前页面…')}
        </div>
      ) : report && !restricted ? (
        <div class="pop-content">
          <div class="pop-host">
            <span class="mini-icon">
              {report.address?.scheme === 'https' ? <GlobeLock size={17} /> : <Globe2 size={17} />}
            </span>
            <div>
              <strong title={report.host} class="host-label">
                {report.address?.subdomain && <span>{report.address.subdomain}.</span>}
                <b>{report.address?.site || report.host}</b>
              </strong>
              <small>
                {t('Current page', '当前页面')}
                <i /> {report.address?.scheme.toUpperCase()}{' '}
                {partial ? ' · ' + t('Partial scan', '部分检查') : ''}
              </small>
            </div>
            <IconButton label={t('Rescan', '重新检测')} icon={RefreshCw} onClick={rescan} />
          </div>
          <div class={'pop-summary ' + report.band}>
            <RiskDial score={report.score} small />
            <div>
              <h1>
                <Icon size={20} />
                {bandName(report.band, t)}
              </h1>
              <p>{actionText(report, t)}</p>
            </div>
          </div>
          <div class="pop-hits">
            <div class="tiny-head">
              {t('Key evidence', '关键证据')}
              <span>
                {report.findings.length
                  ? t('Signals', '风险项') + ' ' + report.findings.length
                  : t('Page checks', '页面检查')}
              </span>
            </div>
            {report.findings.length > 0 ? (
              report.findings.slice(0, 2).map((f) => (
                <button class="pop-row" onClick={show} title={t(...f.reason)} key={f.id}>
                  <CircleAlert size={16} />
                  <span>{t(...f.title)}</span>
                  <b>+{f.points}</b>
                  <ChevronRight size={15} />
                </button>
              ))
            ) : (
              <>
                <div class="pop-row ok">
                  <CheckCircle2 size={16} />
                  <span>{t('URL structure', '网址结构')}</span>
                  <em>{t('No flags', '未见异常')}</em>
                </div>
                <div class={'pop-row ' + (partial ? '' : 'ok')}>
                  {partial ? <CircleAlert size={16} /> : <CheckCircle2 size={16} />}
                  <span>{t('Forms and links', '表单与链接')}</span>
                  <em>
                    {partial
                      ? t('Partial', '覆盖有限')
                      : (report.page?.forms || 0) +
                        t(' forms · ', ' 个表单 · ') +
                        (report.page?.links || 0) +
                        t(' links', ' 条链接')}
                  </em>
                </div>
              </>
            )}
          </div>
          <div class="guard-line">
            <span class={'mini-icon' + (monitored ? ' enabled' : '')}>
              <ShieldCheck size={19} />
            </span>
            <div>
              <strong>
                {prefs.guard === 'all'
                  ? t('Protect all sites', '全站实时防护')
                  : t('Protect this site', '本站实时防护')}
              </strong>
              <small>
                {monitored
                  ? t('Checking page changes', '监测页面和表单变化')
                  : t('Scan on demand', '当前仅手动检测')}
              </small>
            </div>
            {prefs.guard === 'all' ? (
              <IconButton icon={ChevronRight} label={t('Manage protection', '管理防护')} onClick={guard} />
            ) : (
              <Switch
                label={t('Protect this site', '本站实时防护')}
                checked={monitored}
                disabled={permission}
                onChange={guard}
              />
            )}
          </div>
          <button class="primary fill" onClick={show}>
            {t('Review full analysis', '查看完整分析')}
            <ArrowUpRight size={17} />
          </button>
        </div>
      ) : (
        <div class="pop-content restricted">
          <div class="pop-hero">
            <RadarArtwork small />
            <div>
              <span class="kicker">PHISHSCOPE</span>
              <h1>{t('Check before you click', '点击之前，先查一步')}</h1>
              <p>{t('Open a web page to inspect it here.', '打开普通网页即可进行页面检测。')}</p>
            </div>
          </div>
          <form onSubmit={checkLink}>
            <label for="quick-url">{t('Check a URL', '快速检测网址')}</label>
            <div class="inline-field">
              <Link2 size={17} />
              <input
                id="quick-url"
                spellcheck={false}
                autocomplete="off"
                value={value}
                onInput={(e) => {
                  input(e.currentTarget.value)
                  invalid(false)
                }}
                placeholder="https://example.com"
              />
              <button
                class="primary"
                disabled={disabled || !value.trim()}
                aria-label={t('Scan URL', '检测网址')}
              >
                <ArrowRight size={18} />
              </button>
            </div>
            {bad && (
              <p class="input-error" role="alert">
                {t('Use a valid web address.', '请输入有效的网页地址。')}
              </p>
            )}
          </form>
          <p class="info-line">
            <CircleAlert size={15} />
            {t(
              'Browser pages and other protected tabs cannot be inspected.',
              '浏览器内置页面和部分受保护页面限制扩展访问。',
            )}
          </p>
          <button class="primary fill" onClick={() => go('scan')}>
            {t('Open scan center', '打开检测中心')}
            <ArrowUpRight size={17} />
          </button>
        </div>
      )}
      {!loading && (
        <div class="pop-tools">
          {(['link', 'email', 'qr', 'batch'] as InputMode[]).map((key) => {
            const Tool = channelIcons[key]
            return (
              <button class="pop-tool" key={key} onClick={() => go('scan/' + key)}>
                <Tool size={18} />
                {channelName(key, t)}
              </button>
            )
          })}
        </div>
      )}
    </main>
  )
}
