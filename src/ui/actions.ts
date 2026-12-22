import { observe } from '../engine/observe'
import {
  allPatterns,
  type Job,
  originFor,
  type PageCapture,
  type Reply,
  type ScanResult,
  send,
} from '../shared/messages'
import { goodUrl, incidentUrl } from '../shared/samples'
import { InspectionError, type Preferences, type RecordItem, type Report } from '../shared/schema'

export function work<T extends ScanResult = Report>(
  job: Job,
  progress?: (n: number, total: number) => void,
  signal?: AbortSignal,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const thread = new Worker(chrome.runtime.getURL('analyzer.js'))
    const finish = () => {
      clearTimeout(timer)
      thread.terminate()
      signal?.removeEventListener('abort', abort)
    }
    function abort() {
      finish()
      reject(new DOMException('Aborted', 'AbortError'))
    }
    const timer = setTimeout(() => {
      finish()
      reject(
        new InspectionError(['Analysis took too long. Try a smaller input.', '检测耗时过长，请缩小输入。']),
      )
    }, 30000)
    if (signal?.aborted) return abort()
    signal?.addEventListener('abort', abort)
    thread.onmessage = (event: MessageEvent<Reply<T> & { progress?: { done: number; total: number } }>) => {
      const { value, error, progress: p } = event.data
      if (p) {
        progress?.(p.done, p.total)
        return
      }
      finish()
      if (error) reject(new InspectionError(error))
      else resolve(value!)
    }
    thread.onerror = () => {
      finish()
      reject(new InspectionError(['The local analyzer could not start.', '本地检测引擎未能启动。']))
    }
    thread.postMessage(job)
  })
}

export async function inspectTab(tabId: number) {
  const [injected] = await chrome.scripting.executeScript({
    target: { tabId, allFrames: false },
    files: ['probe.js'],
  })
  if (!injected?.result) throw new InspectionError(['No page data was returned.', '页面未返回可用结构。'])
  return send<RecordItem>({ op: 'scanPage', tabId, capture: injected.result as PageCapture })
}

export async function requestGuard(
  prefs: Preferences,
  mode: Preferences['guard'],
  origins: string[] = [],
  tabId?: number,
) {
  const request = mode === 'all' ? allPatterns : origins.filter((p) => !prefs.origins.includes(p))
  if (request.length) {
    const allowed = await chrome.permissions.request({ origins: request }).catch(() => false)
    if (!allowed)
      throw new InspectionError([
        'Access was not granted. Manual scans remain available.',
        '未获得站点权限，仍可手动检测。',
      ])
  }
  return send<Preferences>({ op: 'guard', mode, origins, tabId })
}
export async function toggleSite(prefs: Preferences, href: string, tabId: number) {
  const pattern = originFor(href)
  if (!pattern || prefs.guard === 'all') return
  const origins = prefs.origins.includes(pattern)
    ? prefs.origins.filter((p) => p !== pattern)
    : [...prefs.origins, pattern]
  return requestGuard(prefs, origins.length ? 'sites' : 'manual', origins, tabId)
}
export function download(name: string, text: string, type = 'application/json') {
  const link = document.createElement('a')
  const url = URL.createObjectURL(new Blob([text], { type }))
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}
export function exportRecords(items: RecordItem[]) {
  download(
    'PhishScope-' + new Date().toISOString().slice(0, 10) + '-' + items.length + '.json',
    JSON.stringify(
      {
        schema: 'phishscope/report-v2',
        exportedAt: new Date().toISOString(),
        items,
      },
      null,
      2,
    ),
  )
}

// Construct a known, inert fixture. Untrusted mail never enters the DOM.
export function simulatedPage(clean: boolean): PageCapture {
  const url = new URL(clean ? goodUrl : incidentUrl)
  const doc = document.implementation.createHTMLDocument('Luma Campus')
  const p = doc.createElement('p')
  p.textContent = clean ? 'Campus library sign in' : 'Final notice. Verify your account within 2 hours.'
  doc.body.append(p)
  const form = doc.createElement('form')
  form.method = 'post'
  form.action = clean ? 'https://id.luma.example/session' : 'https://receive.verify-box.example/form'
  for (const type of clean ? ['password'] : ['password', 'text']) {
    const input = doc.createElement('input')
    input.type = type
    if (type === 'text') input.setAttribute('autocomplete', 'one-time-code')
    input.disabled = true
    form.append(input)
  }
  doc.body.append(form)
  return { url: url.href, snapshot: observe(doc, url).snapshot }
}
