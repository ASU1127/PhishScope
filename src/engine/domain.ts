import { toUnicode } from 'punycode/'
import { parse } from 'tldts'
import type { Endpoint, Role, WatchRule } from '../shared/schema'

export const cleanHost = (host: string) => host.toLowerCase().replace(/\.$/, '')
const hostnameLabel = /^[a-z0-9](?:[a-z\d-]{0,61}[a-z\d])?$/i
const scheme = /^https?:\/\//i

export function parseAddress(input: string, infer = false): URL | null {
  if (typeof input !== 'string' || input.length > 8192) return null
  const raw = input.trim()
  if (!raw || /[\x00-\x20\x7f\\]/.test(raw) || /^https?:\/{3}/i.test(raw)) return null
  let text = raw
  if (!scheme.test(text)) {
    if (!infer || /^[a-z][a-z\d+.\-]*:(?!\d+(?:[/?#]|$))/i.test(text) || text.startsWith('/')) return null
    if (text.split(/[/?#]/, 1)[0].includes('@')) return null
    text = 'https://' + raw
  }
  try {
    const parsed = new URL(text)
    const host = cleanHost(parsed.hostname)
    if (!host || host.length > 253) return null
    if (!host.startsWith('[') && host.split('.').some((label) => !hostnameLabel.test(label))) return null
    if (!scheme.test(raw) && !host.includes('.') && !host.startsWith('[') && host !== 'localhost') return null
    parsed.hostname = host
    return parsed
  } catch {
    return null
  }
}

export function describeHost(input: string) {
  const host = cleanHost(input)
  const data = parse(host, { allowPrivateDomains: true, extractHostname: false, validateHostname: true })
  const ip = Boolean(data.isIp || host.startsWith('['))
  const local = host === 'localhost' || host.endsWith('.localhost') || /^127\./.test(host) || host === '[::1]'
  const site = ip || local ? host : (data.domain ?? host)
  const subdomain = site !== host ? host.slice(0, -site.length - 1) : ''
  let decoded = host
  try {
    if (host.includes('xn--')) decoded = toUnicode(host)
  } catch {
    /* Keep ASCII for malformed input. */
  }
  return {
    host,
    site,
    ip,
    local,
    subdomain,
    decoded,
    privateSuffix: Boolean(data.isPrivate),
    domainLabel: data.domainWithoutSuffix || host,
    suffix: data.publicSuffix || '',
    levels: subdomain ? subdomain.split('.').length : 0,
  }
}

export function isWithin(host: string, parent: string) {
  return host === parent || host.endsWith('.' + parent)
}

export function related(a: string, b: string) {
  return Boolean(a && b && describeHost(a).site === describeHost(b).site)
}

export function endpoint(role: Role, host: string): Endpoint {
  const info = describeHost(host)
  return { role, host: info.host, site: info.site }
}

export function parseWatchRule(value: string, children: boolean): WatchRule | null {
  const name = value.trim()
  if (!name || /[\/@?#\\]/.test(name)) return null
  const url = parseAddress('https://' + name)
  if (!url || url.port || (!name.startsWith('[') && name.includes(':'))) return null
  const info = describeHost(url.hostname)
  if ((!info.ip && !info.local && !info.suffix) || info.host === info.suffix) return null
  if (info.ip && !name.startsWith('[') && !/^\d+\.\d+\.\d+\.\d+$/.test(name)) return null
  return { site: info.host, children: children && !info.ip }
}

export function matchedRule(host: string, rules: WatchRule[]) {
  return rules.find((rule) => (rule.children ? isWithin(host, rule.site) : host === rule.site))
}
