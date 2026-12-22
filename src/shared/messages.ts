import type { Observation } from '../engine/observe'
import type { Copy, Disposition, InputMode, Policy, Preferences, RecordItem, Report } from './schema'
import { InspectionError } from './schema'

export interface State {
  prefs: Preferences
  records: RecordItem[]
}
export interface PageCapture {
  url: string
  snapshot: Observation
}
export interface GuardDecision {
  active: boolean
  warning?: { language: 'en' | 'zh'; score: number; host: string; reasons: string[]; fingerprint: string }
}
export const allPatterns = ['http://*/*', 'https://*/*']
export const scopeUrl = (route = 'scan') => chrome.runtime.getURL('scope.html#' + route)
export const originFor = (page: string) => {
  try {
    const { hostname, protocol } = new URL(page)
    return /^https?:$/.test(protocol) && hostname && !hostname.includes('*')
      ? protocol + '//' + hostname + '/*'
      : ''
  } catch {
    return ''
  }
}
export function protects(prefs: Preferences, url: string) {
  const pattern = originFor(url)
  return Boolean(
    pattern && (prefs.guard === 'all' || (prefs.guard === 'sites' && prefs.origins.includes(pattern))),
  )
}
export function scanPolicy(p: Preferences): Policy {
  return { watchlist: p.watchlist, profiles: p.profiles, model: p.model, revision: p.revision }
}
export type SettingsChange = Partial<
  Pick<Preferences, 'model' | 'language' | 'theme' | 'sensitivity' | 'watchlist' | 'profiles' | 'keepHistory'>
>
export type Command =
  | { op: 'state' }
  | { op: 'settings'; change: SettingsChange }
  | { op: 'guard'; mode: Preferences['guard']; origins: string[]; tabId?: number }
  | { op: 'save'; report: Report }
  | { op: 'group'; reports: Report[] }
  | { op: 'scanPage'; tabId: number; capture: PageCapture }
  | { op: 'amend'; id: string; report: Report }
  | { op: 'record'; id: string; change: { status?: Disposition; pinned?: boolean } }
  | { op: 'forget'; id?: string }
  | { op: 'show'; report: Report; id?: string }
  | { op: 'receive'; token: string }
  | { op: 'open'; route: string }
  | { op: 'monitor'; capture: PageCapture }
  | { op: 'review'; fingerprint: string }
  | { op: 'profiles' }
  | { op: 'ping' }
export interface Reply<T> {
  value?: T
  error?: Copy
}
export const offlineError: Copy = [
  'The extension could not respond. Reload the page and try again.',
  '扩展未能响应，请刷新网页重试。',
]
export async function send<T = void>(command: Command): Promise<T> {
  let response: Reply<T> | undefined
  try {
    response = await chrome.runtime.sendMessage(command)
  } catch {
    throw new InspectionError(offlineError)
  }
  if (!response || response.error) throw new InspectionError(response?.error || offlineError)
  return response.value as T
}

export interface BatchRow {
  line: number
  report?: Report
  duplicate?: number
  invalid?: boolean
}
export type Job =
  | { mode: 'link' | 'email' | 'qr'; payload: string | Uint8Array; policy: Policy }
  | { mode: 'batch'; payload: string; policy: Policy }
  | { mode: 'page'; payload: PageCapture; policy: Policy }
export type ScanResult = Report | BatchRow[]
export const limits: Record<InputMode, number> = {
  link: 8192,
  email: 8 * 1024 * 1024,
  qr: 8 * 1024 * 1024,
  batch: 1000000,
}
export const batchSize = 150
