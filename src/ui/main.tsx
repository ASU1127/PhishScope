import {
  ChevronRight,
  CirclePlay,
  FlaskConical,
  FolderSearch,
  LockKeyhole,
  Menu,
  ScanLine,
  Settings2,
  ShieldCheck,
  X,
} from 'lucide-preact'
import { render } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { type BatchRow } from '../shared/messages'
import { Provider, useScope } from './context'
import { CaseView, Investigations } from './investigations'
import { Brand, IconButton, LangButton, ThemeButton } from './kit'
import { Lab } from './lab'
import { Popup } from './popup'
import { Replay } from './replay'
import { Analysis, Transfer } from './report'
import { BatchResults, modeFrom, Scanner } from './scanner'
import { Settings } from './settings'

function Workspace() {
  const { t, prefs, records, navigate } = useScope()
  const [route, move] = useState(location.hash.slice(1) || 'scan')
  const [open, toggle] = useState(false)
  const [rows, batch] = useState<BatchRow[]>([])
  const [page, arg] = route.split('/')
  const [prev, before] = useState('')
  const nav = [
    { id: 'scan', icon: ScanLine, title: t('Scan center', '检测中心') },
    { id: 'history', icon: FolderSearch, title: t('Investigations', '调查记录') },
    { id: 'replay', icon: CirclePlay, title: t('Incident replay', '事件演示') },
    { id: 'lab', icon: FlaskConical, title: t('Model evaluation', '模型评估') },
    { id: 'settings', icon: Settings2, title: t('Protection settings', '防护设置') },
  ]
  const parent = page === 'r' ? prev.split('/')[0] : page
  const section =
    parent === 'case'
      ? 'history'
      : ['replay', 'history', 'settings', 'lab'].includes(parent)
        ? parent
        : 'scan'
  const current =
    page === 'r'
      ? t('Analysis', '检测详情')
      : page === 'batch'
        ? t('Batch results', '批量结果')
        : nav.find((x) => x.id === section)?.title || nav[0].title
  useEffect(() => {
    function changed(e: HashChangeEvent) {
      before(new URL(e.oldURL).hash.slice(1))
      move(location.hash.slice(1) || 'scan')
      window.scrollTo(0, 0)
      toggle(false)
    }
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [])
  useEffect(() => {
    document.title = current + ' · PhishScope'
  }, [current])
  useEffect(() => {
    const paste = (e: ClipboardEvent) => {
      if (route !== 'scan/qr' || !e.clipboardData?.files.length || e.defaultPrevented) return
      const form = document.querySelector('.scan-form')
      if (!form || form.contains(e.target as Node)) return
      e.preventDefault()
      form.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: e.clipboardData }),
      )
    }
    const drag = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') toggle(false)
    }
    window.addEventListener('paste', paste)
    window.addEventListener('drop', drag)
    window.addEventListener('dragover', drag)
    window.addEventListener('keydown', handleEsc)
    return () => {
      window.removeEventListener('paste', paste)
      window.removeEventListener('drop', drag)
      window.removeEventListener('dragover', drag)
      window.removeEventListener('keydown', handleEsc)
    }
  }, [route])
  // Keep the source view while drilling down. Raw messages and selected files are never kept here.
  const view = page === 'r' ? prev : route
  const [kind, argument, site] = view.split('/')
  const source =
    kind === 'history' ? (
      <Investigations />
    ) : kind === 'case' ? (
      <CaseView site={site} demo={argument === 'd'} />
    ) : kind === 'replay' ? (
      <Replay />
    ) : kind === 'batch' ? (
      <BatchResults
        rows={rows}
        clear={() => {
          batch([])
          navigate('scan/batch')
        }}
      />
    ) : null
  const content =
    page === 'r' ? (
      <Analysis key={arg} id={arg} previous={prev} />
    ) : page === 'take' ? (
      <Transfer token={arg} />
    ) : page === 'lab' ? (
      <Lab />
    ) : page === 'settings' ? (
      <Settings />
    ) : source ? null : (
      <Scanner
        mode={modeFrom(arg)}
        onBatch={(result) => {
          batch(result)
          navigate('batch')
        }}
        hasBatch={rows.length > 0}
      />
    )
  const links = nav.map(({ id, icon: Icon, title }) => (
    <a
      class={'nav-link' + (section === id ? ' active' : '')}
      aria-current={section === id ? 'page' : undefined}
      key={id}
      href={'#' + id}
      onClick={() => toggle(false)}
    >
      <Icon size={19} />
      <span>{title}</span>
      {id === 'history' && !!records.length && <small>{records.length}</small>}
    </a>
  ))
  return (
    <div class={'workspace' + (open ? ' menu-open' : '')}>
      <a
        class="skip"
        href="#content"
        onClick={(e) => {
          e.preventDefault()
          document.getElementById('content')?.focus()
        }}
      >
        {t('Skip to content', '跳转至内容')}
      </a>
      {open && (
        <button class="scrim" onClick={() => toggle(false)} aria-label={t('Close menu', '关闭导航')} />
      )}
      <aside class="rail">
        <div class="rail-header">
          <a href="#scan" onClick={() => toggle(false)}>
            <Brand />
          </a>
          <IconButton
            label={t('Close', '关闭')}
            className="menu-toggle"
            icon={X}
            onClick={() => toggle(false)}
          />
        </div>
        <nav aria-label={t('Workspace', '工作区')}>
          <div class="nav-caption">{t('Workspace', '工作区')}</div>
          {links.slice(0, 2)}
          <div class="nav-caption">{t('Lab', '实验室')}</div>
          {links.slice(2, 4)}
          <div class="rail-spacer" />
          {links[4]}
        </nav>
        <div class="rail-bottom">
          <div class="device">
            <div class="device-icon">
              <ShieldCheck size={21} />
              <i />
            </div>
            <div>
              <b>
                {prefs.guard === 'all'
                  ? t('All sites', '全站实时防护')
                  : prefs.guard === 'manual'
                    ? t('On demand', '手动检测模式')
                    : prefs.origins.length + t(' sites protected', ' 个站点已防护')}
              </b>
              <span>
                {t('Local engine', '本地引擎')} · v{chrome.runtime.getManifest().version}
              </span>
            </div>
          </div>
        </div>
      </aside>
      <div class="work">
        <header class="top">
          <div class="crumb">
            <IconButton
              className="menu-toggle"
              label={t('Open menu', '打开导航')}
              icon={Menu}
              onClick={() => toggle(true)}
            />
            <span class="crumb-root">
              {section === 'lab' || section === 'replay' ? t('Lab', '实验室') : t('Workspace', '工作区')}
            </span>
            <ChevronRight size={14} />
            <span>{current}</span>
          </div>
          <div class="button-row">
            <span class="local">
              <LockKeyhole size={14} />
              {t('On-device', '本机处理')}
            </span>
            <span class="divider" />
            <LangButton />
            <ThemeButton />
          </div>
        </header>
        <main id="content" tabIndex={-1} class="content">
          <div hidden={page === 'r'}>{source}</div>
          {content}
        </main>
      </div>
    </div>
  )
}
const popup = location.pathname.endsWith('/popup.html')
if (location.pathname.endsWith('/options.html') && !location.hash) history.replaceState(null, '', '#settings')
document.body.className = popup ? 'popup-body' : 'app-body'
render(<Provider>{popup ? <Popup /> : <Workspace />}</Provider>, document.getElementById('app')!)
