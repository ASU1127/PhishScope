import type { Endpoint, RecordItem, Report } from '../shared/schema'

export const maxRecords = 48
export const maxPinned = 12
const historySize = 4_800_000
export function bounded(items: RecordItem[]) {
  const sorted = [...items.filter((x) => x.pinned), ...items.filter((x) => !x.pinned)]
  let total = 0
  const kept = new Set<string>()
  for (const item of sorted) {
    if (kept.size >= maxRecords) break
    const bytes = new TextEncoder().encode(JSON.stringify(item)).length
    if (bytes + total > historySize) continue
    kept.add(item.id)
    total += bytes
  }
  return items.filter((x) => kept.has(x.id))
}
export function entry(report: Report): RecordItem {
  return { id: crypto.randomUUID(), report, status: 'open', pinned: false }
}
// Keys returned by extension storage can be ordered differently than fresh objects.
function evidenceKey(r: Report) {
  return JSON.stringify([r.page, r.address, r.findings, r.endpoints], (_, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, value[k]]),
    )
  })
}
export function samePage(previous: Report, next: Report) {
  return (
    previous.host === next.host &&
    previous.channel === 'page' &&
    next.channel === 'page' &&
    !previous.demo &&
    !next.demo &&
    previous.policyRevision === next.policyRevision &&
    previous.score === next.score &&
    evidenceKey(previous) === evidenceKey(next)
  )
}

export interface CaseStudy {
  site: string
  records: RecordItem[]
  roles: Map<string, Endpoint['role'][]>
  score: number
  channels: number
  demo: boolean
}
// A displayed label is not a destination. Group by demonstrated technical relationships only.
export function correlate(items: RecordItem[]): CaseStudy[] {
  const groups = new Map<string, CaseStudy>()
  for (const item of items) {
    for (const edge of item.report.endpoints) {
      if (edge.role === 'label' || edge.role === 'return' || !edge.site) continue
      const key = String(Boolean(item.report.demo)) + '/' + edge.site
      const c =
        groups.get(key) ||
        ({
          site: edge.site,
          records: [],
          roles: new Map<string, Endpoint['role'][]>(),
          score: 0,
          channels: 0,
          demo: Boolean(item.report.demo),
        } as CaseStudy)
      const links = c.roles.get(item.id) || []
      if (!links.length) c.records.push(item)
      if (!links.includes(edge.role)) links.push(edge.role)
      c.roles.set(item.id, links)
      c.score = Math.max(c.score, item.report.score)
      groups.set(key, c)
    }
  }
  const cases = [...groups.values()].filter((c) => c.records.length >= 2)
  for (const c of cases) c.channels = new Set(c.records.map((x) => x.report.channel)).size
  return cases.sort(
    (a, b) => b.channels - a.channels || b.score - a.score || b.records.length - a.records.length,
  )
}
