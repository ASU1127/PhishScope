import { parseAddress, parseWatchRule } from './engine/domain'
import { scanMail } from './engine/mail'
import { maxProfiles, profileFrom } from './engine/organization'
import { scanPage } from './engine/page'
import { bounded, entry, maxPinned, samePage } from './engine/records'
import { scanUrl } from './engine/url'
import {
  allPatterns,
  originFor,
  protects,
  scanPolicy,
  scopeUrl,
  type Command,
  type GuardDecision,
  type PageCapture,
  type Reply,
} from './shared/messages'
import {
  DEFAULT_PREFERENCES,
  InspectionError,
  riskThreshold,
  type Preferences,
  type RecordItem,
  type Report,
} from './shared/schema'

const scriptId = 'scope-guard'
const flagError = new InspectionError(['That site permission was not granted.', '浏览器未授予该站点的权限。'])
const sessionError = new InspectionError([
  'This session item has expired or was removed.',
  '本次会话记录已过期或被移除。',
])
const baseUrl = chrome.runtime.getURL('')
const uiPages = new Set(['popup.html', 'scope.html', 'options.html'].map((p) => baseUrl + p))
let serial = Promise.resolve()
const enqueue = <T>(fn: () => Promise<T>) => {
  const task = serial.then(fn, fn)
  serial = task.then(
    () => undefined,
    () => undefined,
  )
  return task
}

async function preferences(): Promise<Preferences> {
  const stored = await chrome.storage.local.get('prefs')
  return { ...DEFAULT_PREFERENCES, language: 'zh', ...(stored.prefs as Partial<Preferences>) }
}
async function records(): Promise<RecordItem[]> {
  return ((await chrome.storage.session.get('records')).records as RecordItem[]) || []
}
async function storeReport(report: Report, prefs: Preferences, deduplicate = false): Promise<RecordItem> {
  const item = entry(report)
  if (!prefs.keepHistory) return item
  const list = await records()
  if (deduplicate) {
    const prev = list
      .slice(0, 8)
      .find((x) => Date.now() - x.report.time < 120000 && samePage(x.report, report))
    if (prev) return prev
  }
  await chrome.storage.session.set({ records: bounded([item, ...list]) })
  return item
}

async function open(route: string) {
  await chrome.tabs.create({ url: scopeUrl(route) })
}
// A short-lived tab handoff is needed if session history is off.
type Delivery = { item: RecordItem; expires: number }
async function deliveries() {
  const values = ((await chrome.storage.session.get('delivery')).delivery as Record<string, Delivery>) || {}
  return Object.fromEntries(
    Object.entries(values)
      .filter(([, d]) => d.expires > Date.now())
      .slice(-4),
  )
}
async function show(item: RecordItem) {
  const found = (await records()).some((x) => x.id === item.id)
  if (found) return open('r/' + item.id)
  const token = crypto.randomUUID()
  await chrome.storage.session.set({
    delivery: { ...(await deliveries()), [token]: { item, expires: Date.now() + 60000 } },
  })
  return open('take/' + token)
}

async function setBadge(tabId: number, report?: Report) {
  try {
    const show = report && report.band !== 'low'
    await chrome.action.setBadgeText({ tabId, text: show ? String(report.score) : '' })
    if (show)
      await chrome.action.setBadgeBackgroundColor({
        tabId,
        color: report.band === 'high' ? '#CE3449' : '#9A5C00',
      })
  } catch {
    /* A tab may already have navigated or closed. */
  }
}

async function configureGuard(prefs: Preferences) {
  const current = (await chrome.scripting.getRegisteredContentScripts({ ids: [scriptId] }))[0]
  const matches = prefs.guard === 'all' ? allPatterns : prefs.guard === 'sites' ? prefs.origins : []
  if (matches.length) {
    const spec: chrome.scripting.RegisteredContentScript = {
      id: scriptId,
      matches,
      js: ['guard.js'],
      allFrames: false,
      runAt: 'document_idle',
      persistAcrossSessions: true,
      world: 'ISOLATED',
    }
    if (!(await chrome.permissions.contains({ origins: matches }))) throw flagError
    if (current) await chrome.scripting.updateContentScripts([spec])
    else await chrome.scripting.registerContentScripts([spec])
  } else if (current) await chrome.scripting.unregisterContentScripts({ ids: [scriptId] })
}

async function syncTabs(prefs: Preferences, targetId?: number) {
  const tabs = await chrome.tabs.query({})
  await Promise.allSettled(
    tabs.map(async (tab) => {
      if (!tab.id || tab.discarded) return
      const allowed = Boolean(tab.url && protects(prefs, tab.url))
      const awake = await chrome.tabs
        .sendMessage(
          tab.id,
          { scope: 'guard-state', active: allowed, profiles: allowed ? prefs.profiles : [] },
          { frameId: 0 },
        )
        .catch(() => false)
      if (!allowed && awake) await setBadge(tab.id)
      if (allowed && !awake && (targetId === tab.id || tab.active)) {
        await chrome.scripting
          .executeScript({ target: { tabId: tab.id }, files: ['guard.js'] })
          .catch(() => {})
      }
    }),
  )
}
async function setGuard(old: Preferences, mode: Preferences['guard'], requested: string[], target?: number) {
  const origins = mode === 'sites' ? [...new Set(requested)] : []
  if (origins.length > 100 || origins.some((p) => p !== originFor(p) || p.includes('*.', 0))) throw flagError
  const guard = mode === 'sites' && !origins.length ? 'manual' : mode
  const next = { ...old, guard, origins, revision: old.revision + 1 }
  await configureGuard(next)
  await chrome.storage.local.set({ prefs: next })
  const remove =
    old.guard === 'all' && guard === 'manual'
      ? allPatterns
      : old.guard === 'sites' && guard !== 'all'
        ? old.origins.filter((p) => !origins.includes(p))
        : []
  if (remove.length) await chrome.permissions.remove({ origins: remove }).catch(() => false)
  await syncTabs(next, target)
  await refreshMenus(next)
  return next
}
async function reconcile() {
  const p = await preferences()
  if (p.guard === 'all' && !(await chrome.permissions.contains({ origins: allPatterns })))
    return setGuard(p, 'manual', [])
  if (p.guard === 'sites') {
    const granted: string[] = []
    for (const origin of p.origins)
      if (await chrome.permissions.contains({ origins: [origin] })) granted.push(origin)
    if (granted.length !== p.origins.length) return setGuard(p, 'sites', granted)
  }
  await configureGuard(p)
}
async function refreshMenus(prefs: Preferences) {
  await chrome.contextMenus.removeAll()
  chrome.contextMenus.create({
    id: 'link',
    title: prefs.language === 'zh' ? '用 PhishScope 检查链接' : 'Inspect link with PhishScope',
    contexts: ['link'],
    targetUrlPatterns: allPatterns,
  })
  chrome.contextMenus.create({
    id: 'selection',
    title:
      prefs.language === 'zh' ? '用 PhishScope 检查所选邮件文本' : 'Inspect selected message with PhishScope',
    contexts: ['selection'],
  })
  chrome.contextMenus.create({
    id: 'open',
    title: prefs.language === 'zh' ? '打开 PhishScope 检测中心' : 'Open PhishScope scan center',
    contexts: ['action'],
  })
}

type LiveItem = { item: RecordItem; fingerprint: string; documentId: string; time: number }
async function currentWarnings(): Promise<Record<string, LiveItem>> {
  const entries = ((await chrome.storage.session.get('warnings')).warnings as Record<string, LiveItem>) || {}
  return Object.fromEntries(
    Object.entries(entries)
      .filter(([, v]) => Date.now() - v.time < 900000)
      .slice(-25),
  )
}
async function removeWarning(tabId: number) {
  const all = await currentWarnings()
  if (!all[tabId]) return
  delete all[tabId]
  await chrome.storage.session.set({ warnings: all })
}
async function tabReport(tabId: number, capture: PageCapture, p: Preferences, source?: string) {
  const page = parseAddress(capture.url)
  const expected = source || (await chrome.tabs.get(tabId)).url
  const tabUrl = expected && parseAddress(expected)
  if (!page || !tabUrl || page.origin !== tabUrl.origin)
    throw new InspectionError(['Page changed. Run a new scan.', '页面已发生变化，请重新检测。'])
  const report = await scanPage(page, capture.snapshot, scanPolicy(p))
  await setBadge(tabId, report)
  return report
}
async function monitor(
  tabId: number,
  source: string,
  doc: string,
  capture: PageCapture,
  p: Preferences,
): Promise<GuardDecision> {
  if (!protects(p, source) || !(await chrome.permissions.contains({ origins: [originFor(source)] })))
    return { active: false }
  const report = await tabReport(tabId, capture, p, source)
  if (report.score < riskThreshold(p)) {
    await removeWarning(tabId)
    return { active: true }
  }
  const fingerprint =
    report.host +
    '/' +
    report.score +
    '/' +
    report.findings.map((f) => f.id).join('.') +
    '/' +
    (report.page?.actions.map((a) => a.host).join('.') || '')
  const warnings = await currentWarnings()
  const item = await storeReport(report, p, true)
  warnings[tabId] = { fingerprint, item, documentId: doc, time: Date.now() }
  await chrome.storage.session.set({ warnings })
  return {
    active: true,
    warning: {
      language: p.language,
      score: report.score,
      host: report.host,
      reasons: report.findings.slice(0, 2).map((hit) => hit.title[p.language === 'zh' ? 1 : 0]),
      fingerprint,
    },
  }
}

async function handle(msg: Command, sender: chrome.runtime.MessageSender) {
  if (sender.id !== chrome.runtime.id || !sender.url || typeof msg !== 'object' || !msg) throw flagError
  const prefs = await preferences()
  if (!uiPages.has(sender.url.split(/[?#]/)[0])) {
    const tab = sender.tab?.id
    if (!tab || sender.frameId !== 0 || !sender.documentId) throw flagError
    if (msg.op === 'monitor') return monitor(tab, sender.url, sender.documentId, msg.capture, prefs)
    if (msg.op === 'ping') return protects(prefs, sender.url)
    if (msg.op === 'profiles' && /^https?:\/\//i.test(sender.url)) return prefs.profiles
    if (msg.op === 'review') {
      const live = (await currentWarnings())[tab]
      if (
        !live ||
        live.documentId !== sender.documentId ||
        live.fingerprint !== msg.fingerprint ||
        !protects(prefs, sender.url)
      )
        throw sessionError
      return show(live.item)
    }
    throw flagError
  }
  switch (msg.op) {
    case 'state':
      return { prefs, records: await records() }
    case 'settings': {
      const change = msg.change
      const next: Preferences = { ...prefs, ...change, revision: prefs.revision + 1 }
      if (change.watchlist) {
        if (
          change.watchlist.length > 500 ||
          change.watchlist.some((r) => parseWatchRule(r.site, r.children)?.site !== r.site)
        )
          throw new InspectionError(['Use at most 500 valid host rules.', '最多可添加 500 条有效主机规则。'])
      }
      if (
        change.profiles &&
        (change.profiles.length > maxProfiles || change.profiles.some((p) => !profileFrom(p.name, p.domains)))
      )
        throw new InspectionError(['Invalid protected identity.', '受保护的身份规则不符合要求。'])
      await chrome.storage.local.set({ prefs: next })
      if (change.keepHistory === false)
        await chrome.storage.session.set({ records: [], delivery: {}, warnings: {} })
      if (change.language) await refreshMenus(next)
      if (next.guard !== 'manual') await syncTabs(next)
      return next
    }
    case 'guard':
      return setGuard(prefs, msg.mode, msg.origins, msg.tabId)
    case 'save':
      return storeReport(msg.report, prefs)
    case 'group': {
      const adds = msg.reports.slice(0, 12).map(entry)
      if (prefs.keepHistory)
        await chrome.storage.session.set({ records: bounded([...adds, ...(await records())]) })
      return adds
    }
    case 'scanPage':
      return storeReport(await tabReport(msg.tabId, msg.capture, prefs), prefs, true)
    case 'record':
    case 'amend': {
      const list = await records()
      const found = list.find((x) => x.id === msg.id)
      if (!found) throw sessionError
      if (msg.op === 'record') {
        if (msg.change.pinned && !found.pinned && list.filter((x) => x.pinned).length >= maxPinned)
          throw new InspectionError(['Up to 12 items can be pinned.', '最多置顶 12 条记录。'])
        Object.assign(found, msg.change)
      } else found.report = msg.report
      await chrome.storage.session.set({ records: bounded(list) })
      return found
    }
    case 'forget': {
      const list = await records()
      await chrome.storage.session.set({
        records: msg.id ? list.filter((x) => x.id !== msg.id) : [],
        delivery: {},
        warnings: {},
      })
      return
    }
    case 'show':
      return show({ id: msg.id || crypto.randomUUID(), report: msg.report, status: 'open', pinned: false })
    case 'open':
      return open(msg.route)
    case 'receive': {
      const current = await deliveries()
      const delivery = current[msg.token]
      if (!delivery) throw sessionError
      delete current[msg.token]
      await chrome.storage.session.set({ delivery: current })
      return delivery.item
    }
    default:
      throw flagError
  }
}

chrome.runtime.onMessage.addListener((msg: Command, sender, reply: (response: Reply<unknown>) => void) => {
  enqueue(() => handle(msg, sender)).then(
    (value) => reply({ value }),
    (error) =>
      reply({
        error:
          error instanceof InspectionError
            ? error.copy
            : ['Could not complete the action. Try again.', '操作未能完成，请重试。'],
      }),
  )
  return true
})
chrome.runtime.onInstalled.addListener(() => {
  void enqueue(async () => {
    await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })
    await refreshMenus(await preferences())
    await reconcile()
  })
})
chrome.runtime.onStartup.addListener(() => {
  void enqueue(reconcile)
})
chrome.permissions.onRemoved.addListener(() => {
  void enqueue(reconcile)
})
chrome.contextMenus.onClicked.addListener((info) => {
  void enqueue(async () => {
    if (info.menuItemId === 'link' && info.linkUrl && parseAddress(info.linkUrl)) {
      const prefs = await preferences()
      const report = await scanUrl(info.linkUrl, scanPolicy(prefs))
      return show(await storeReport(report, prefs))
    }
    if (info.menuItemId === 'selection' && info.selectionText) {
      try {
        const prefs = await preferences()
        const report = await scanMail(info.selectionText, scanPolicy(prefs))
        return show(await storeReport(report, prefs))
      } catch {
        return open('scan/email')
      }
    }
    return open('scan')
  })
})
chrome.commands.onCommand.addListener((cmd) => {
  if (cmd === 'open-scope') void open('scan')
})
chrome.tabs.onUpdated.addListener((id, info) => {
  if (info.status === 'loading' || info.url)
    void enqueue(async () => {
      await setBadge(id)
      await removeWarning(id)
    })
})
chrome.tabs.onRemoved.addListener((id) => {
  void enqueue(() => removeWarning(id))
})
