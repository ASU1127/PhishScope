import { observe } from './engine/observe'
import { send, type GuardDecision } from './shared/messages'
import type { IdentityProfile } from './shared/schema'

const isolated = globalThis as typeof globalThis & { __scopeGuard?: { start: () => void } }
type Warning = NonNullable<GuardDecision['warning']>
const style = [
  ':host{all:initial!important;display:block!important;position:fixed!important;inset:16px 16px auto auto!important;z-index:2147483647!important;width:min(366px,calc(100vw - 32px))!important;max-height:calc(100vh - 32px)!important;overflow:auto!important;color-scheme:light!important;box-shadow:0 12px 50px #19224533!important;border-radius:19px!important;direction:ltr!important}',
  '*{box-sizing:border-box;letter-spacing:normal}',
  'article{font:14px/1.5 system-ui,"Microsoft YaHei UI",sans-serif;color:#16213a;background:#fff;padding:18px 19px 17px;border:1px solid #e4e7f0;border-radius:19px;text-align:left}',
  'header,footer,section{display:flex;align-items:center;gap:10px}',
  'header{font-size:15px;font-weight:760;letter-spacing:-.35px}',
  '.logo{display:grid;place-items:center;background:#4a55ed;color:white;border-radius:8px;width:25px;height:25px;font-size:18px}',
  'section{margin:16px 0 9px;gap:13px}',
  'strong{font-size:17px;line-height:1.4;display:block}',
  'b{font:bold 24px/52px system-ui;text-align:center;width:52px;flex:none;border-radius:15px;background:#ffeff1;color:#c62343}',
  '.review b{background:#fff5d7;color:#83500a}',
  'code{font:12px/1.4 Consolas,monospace;word-break:break-all;color:#53607b}',
  'ul{padding:0 0 0 19px;margin:10px 0 13px;font-size:13px;color:#3e4962}',
  'small{display:block;font-size:13px;color:#5d6780;margin:8px 0 15px}',
  'button{appearance:none;cursor:pointer;font:600 13px/1.4 system-ui,"Microsoft YaHei UI",sans-serif;border:0;background:#eff1fa;color:#424b64;padding:10px 14px;border-radius:10px;min-width:90px}',
  'button:first-child{background:#4149df;color:white;flex:1}',
  'button:hover{filter:brightness(.94)}button:focus-visible{outline:3px solid #97a1fb;outline-offset:2px}',
].join('')

function install() {
  let active = false,
    running = false,
    queued = false,
    lastRun = 0,
    href = '',
    lastSignature = '',
    dismissed = '',
    version = 0
  let timer = 0,
    interval = 0,
    panel: HTMLElement | undefined
  let profiles: IdentityProfile[] = []
  const observer = new MutationObserver((entries) => {
    if (
      entries.some(
        (e) =>
          e.target !== panel &&
          (e.type !== 'childList' ||
            [...e.addedNodes, ...e.removedNodes].some(
              (node) => node !== panel && (node.nodeType === 1 || node.nodeType === 3),
            )),
      )
    )
      schedule(360)
  })
  function hide() {
    panel?.remove()
    panel = undefined
  }
  function warn(data: Warning) {
    if (dismissed === data.fingerprint || (panel?.isConnected && lastSignature === data.fingerprint)) return
    hide()
    lastSignature = data.fingerprint
    const host = document.createElement('div')
    const root = host.attachShadow({ mode: 'closed' })
    const css = new CSSStyleSheet()
    css.replaceSync(style)
    root.adoptedStyleSheets = [css]
    const zh = data.language === 'zh'
    const high = data.score >= 65
    const t = (en: string, cn: string) => (zh ? cn : en)
    function add(tag: string, text: string, parent: Node, cls = '') {
      const node = document.createElement(tag)
      node.textContent = text
      if (cls) node.className = cls
      parent.appendChild(node)
      return node
    }
    const alert = add('article', '', root, high ? 'high' : 'review')
    alert.setAttribute('role', 'alert')
    alert.lang = zh ? 'zh-CN' : 'en'
    const header = add('header', '', alert)
    const logo = add('span', '', header, 'logo')
    const vector = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    vector.setAttribute('width', '21')
    vector.setAttribute('height', '21')
    vector.setAttribute('viewBox', '0 0 24 24')
    vector.setAttribute('aria-hidden', 'true')
    const eye = document.createElementNS(vector.namespaceURI, 'path')
    eye.setAttribute(
      'd',
      'M3 8V5Q3 3 5 3H8 M16 3H19Q21 3 21 5V8 M21 16V19Q21 21 19 21H16 M8 21H5Q3 21 3 19V16 M4 12Q12 2 20 12Q12 22 4 12 M10 12A2 2 0 1 1 14 12A2 2 0 1 1 10 12',
    )
    eye.setAttribute('stroke', 'white')
    eye.setAttribute('stroke-width', '1.8')
    eye.setAttribute('fill', 'none')
    eye.setAttribute('stroke-linecap', 'round')
    vector.append(eye)
    logo.append(vector)
    add('span', 'PhishScope', header)
    const summary = add('section', '', alert)
    const score = add('b', String(data.score), summary)
    score.setAttribute('aria-label', t('Risk score ', '风险分 ') + data.score + '/100')
    const detail = add('div', '', summary)
    add(
      'strong',
      high ? t('High phishing risk', '检测到高风险页面') : t('Check before continuing', '建议核实当前页面'),
      detail,
    )
    add('code', data.host, detail)
    const list = add('ul', '', alert)
    for (const reason of data.reasons) add('li', reason, list)
    const hint = add(
      'small',
      t(
        'Pause before entering a password or code. Verify through a trusted channel.',
        '请暂停输入密码或验证码，通过已知官方渠道核实。',
      ),
      alert,
    )
    const footer = add('footer', '', alert)
    add('button', t('Review evidence', '查看风险证据'), footer).addEventListener('click', async (e) => {
      if (!e.isTrusted) return
      try {
        await send({ op: 'review', fingerprint: data.fingerprint })
      } catch {
        hint.textContent = t(
          'Use the toolbar icon to scan this page again.',
          '请点击浏览器工具栏图标重新检测。',
        )
        schedule(10)
      }
    })
    add('button', t('Dismiss', '暂时关闭'), footer).addEventListener('click', (e) => {
      if (!e.isTrusted) return
      dismissed = data.fingerprint
      hide()
    })
    panel = host
    document.documentElement.append(host)
  }
  function schedule(delay = 0) {
    if (!active || document.visibilityState === 'hidden' || timer) return
    if (running) {
      queued = true
      return
    }
    timer = window.setTimeout(
      () => {
        timer = 0
        void check()
      },
      Math.max(delay, lastRun + 1000 - performance.now()),
    )
  }
  async function check() {
    if (!active || running) return
    const revision = version
    running = true
    lastRun = performance.now()
    try {
      if (!chrome.runtime?.id) {
        stop()
        return
      }
      const url = location.href
      if (href !== url) {
        hide()
        dismissed = ''
        lastSignature = ''
        href = url
      }
      const { snapshot, watched } = observe(document, new URL(url), profiles)
      observer.disconnect()
      for (const node of watched)
        observer.observe(node, {
          subtree: true,
          childList: true,
          attributes: true,
          characterData: true,
          attributeFilter: [
            'action',
            'method',
            'type',
            'href',
            'formaction',
            'formmethod',
            'form',
            'autocomplete',
            'src',
            'content',
            'hidden',
          ],
        })
      const reply = await send<GuardDecision>({ op: 'monitor', capture: { url, snapshot } })
      if (revision !== version || !active || url !== location.href) return
      if (!reply.active) {
        stop()
        return
      }
      if (reply.warning) warn(reply.warning)
      else {
        hide()
        dismissed = ''
        lastSignature = ''
      }
    } catch {
      if (!chrome.runtime?.id) stop()
    } finally {
      running = false
      if (queued) {
        queued = false
        schedule(350)
      }
    }
  }
  const changed = () => schedule(80)
  const onFrame = (e: Event) => {
    if ((e.target as Element)?.localName === 'iframe') changed()
  }
  function stop() {
    active = false
    version++
    observer.disconnect()
    clearTimeout(timer)
    clearInterval(interval)
    interval = timer = 0
    document.removeEventListener('visibilitychange', changed)
    window.removeEventListener('pageshow', changed)
    window.removeEventListener('hashchange', changed)
    window.removeEventListener('popstate', changed)
    document.removeEventListener('load', onFrame, true)
    hide()
    dismissed = href = lastSignature = ''
  }
  function start() {
    if (active) {
      lastSignature = ''
      schedule()
      return
    }
    active = true
    version++
    lastRun = -1000
    document.addEventListener('visibilitychange', changed)
    window.addEventListener('pageshow', changed)
    window.addEventListener('hashchange', changed)
    window.addEventListener('popstate', changed)
    document.addEventListener('load', onFrame, true)
    interval = window.setInterval(() => {
      if (location.href !== href) changed()
    }, 1100)
    schedule()
  }
  chrome.runtime.onMessage.addListener((msg, sender, respond) => {
    if (sender.id !== chrome.runtime.id || msg?.scope !== 'guard-state') return
    if (msg.active) {
      profiles = msg.profiles || []
      start()
    } else {
      profiles = []
      stop()
    }
    respond(true)
  })
  return {
    start: () => {
      void send<IdentityProfile[]>({ op: 'profiles' })
        .then((value) => {
          profiles = value
          start()
        })
        .catch(() => {})
    },
  }
}
if (window.top === window) {
  isolated.__scopeGuard ||= install()
  const guard = isolated.__scopeGuard
  void send<boolean>({ op: 'ping' })
    .then((ok) => {
      if (ok) guard.start()
    })
    .catch(() => {})
}
