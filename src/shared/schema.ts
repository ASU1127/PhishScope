export type Language = 'en' | 'zh'
export type Copy = readonly [english: string, chinese: string]
export type Channel = 'link' | 'page' | 'email' | 'qr'
export type InputMode = 'link' | 'email' | 'qr' | 'batch'
export type Band = 'low' | 'review' | 'high'
export type Category = 'address' | 'identity' | 'credentials' | 'message' | 'attachment' | 'policy' | 'model'
export type Role =
  | 'origin'
  | 'target'
  | 'label'
  | 'action'
  | 'sender'
  | 'reply'
  | 'return'
  | 'redirect'
  | 'qr'
export type Check = 'url' | 'content' | 'auth' | 'links' | 'attachment' | 'qr' | 'ml' | 'domain' | 'source'
export type Coverage = 'ok' | 'partial' | 'missing' | 'skip'

export interface Finding {
  id: string
  category: Category
  title: Copy
  reason: Copy
  points: number
}

export interface Endpoint {
  role: Role
  host: string
  site: string
}

export interface Route {
  host: string
  site: string
  scheme: 'http' | 'https'
  port: string
  length: number
  encodings: number
  punctuation: number
  parameters: number
  levels: number
  subdomain: string
  unicode: boolean
  ip: boolean
  privateSuffix: boolean
  destinations: string[]
}

export interface ModelTrace {
  output: number
  limit: number
  influences: { name: string; delta: number }[]
}

export interface FormTarget {
  host: string
  method: 'GET' | 'POST' | 'DIALOG'
  scheme: 'https' | 'http' | 'other'
  relation: 'same' | 'sibling' | 'external' | 'unknown'
  kind: 'password' | 'otp' | 'card'
}

export interface PageProof {
  forms: number
  passwords: number
  otps: number
  cards: number
  unbound: number
  actions: FormTarget[]
  brands: { name: string; aligned: boolean }[]
  mismatch?: { shown: string; actual: string }
  links: number
  frames: number
  frameGaps: number
  shadowRoots: number
  limited: boolean
}

export interface LinkProof {
  host: string
  shown: string
  scheme: 'http' | 'https'
  source: 'text' | 'html' | 'qr'
  score: number
  findings: Finding[]
  redirects: string[]
}

export interface MailProof {
  sender: string
  reply: string
  bounce: string
  trace: number
  receivedClaims: number
  auth: Record<'spf' | 'dkim' | 'dmarc', string[]>
  files: { extension: string; kind: string; size: number; sha256: string }[]
  links: LinkProof[]
  flags: string[]
  limited: boolean
  headers: boolean
  inlineImages: number
  qrCount: number
}

export interface Registration {
  source: 'online' | 'file'
  registry: string
  domain: string
  date: string
  age: number
}

export interface Report {
  channel: Channel
  host: string
  time: number
  score: number
  band: Band
  findings: Finding[]
  endpoints: Endpoint[]
  checks: Partial<Record<Check, Coverage>>
  address?: Route
  registration?: Registration
  model?: ModelTrace
  page?: PageProof
  mail?: MailProof
  demo?: boolean
  policyRevision: number
}

export type Disposition = 'open' | 'verified' | 'reported'
export interface RecordItem {
  id: string
  report: Report
  status: Disposition
  pinned: boolean
}

export interface WatchRule {
  site: string
  children: boolean
}
export interface IdentityProfile {
  name: string
  domains: string[]
}
export interface Preferences {
  language: Language
  theme: 'light' | 'dark' | 'system'
  watchlist: WatchRule[]
  profiles: IdentityProfile[]
  guard: 'manual' | 'sites' | 'all'
  origins: string[]
  sensitivity: 'balanced' | 'strict'
  model: boolean
  keepHistory: boolean
  revision: number
}

export const DEFAULT_PREFERENCES: Preferences = {
  language: 'en',
  theme: 'light',
  guard: 'manual',
  origins: [],
  sensitivity: 'balanced',
  watchlist: [],
  profiles: [],
  model: true,
  keepHistory: true,
  revision: 0,
}

export type Policy = Pick<Preferences, 'watchlist' | 'profiles' | 'model' | 'revision'>
export const REVIEW = 30
export const HIGH = 65
export const bandFor = (score: number): Band => (score >= HIGH ? 'high' : score >= REVIEW ? 'review' : 'low')

export function aggregate(findings: Finding[]) {
  const total = findings.reduce((sum, finding) => sum + finding.points, 0)
  const score = Math.min(100, total)
  return { total, score, band: bandFor(score) }
}

export function result(fields: Omit<Report, 'score' | 'band' | 'time'>): Report {
  const unique = new Map<string, Finding>()
  for (const hit of fields.findings) {
    if (!unique.has(hit.id) || hit.points > unique.get(hit.id)!.points) unique.set(hit.id, hit)
  }
  const findings = [...unique.values()].sort((a, b) => b.points - a.points)
  const { score, band } = aggregate(findings)
  const endpoints = [...new Map(fields.endpoints.map((item) => [item.role + '/' + item.host, item])).values()]
  return { ...fields, findings, endpoints, score, band, time: Date.now() }
}

export class InspectionError extends Error {
  constructor(public readonly copy: Copy) {
    super(copy[0])
  }
}

export function riskThreshold(preferences: Preferences) {
  return preferences.sensitivity === 'strict' ? REVIEW : HIGH
}
