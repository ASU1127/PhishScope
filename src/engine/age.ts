import registries from '../models/rdap.json'
import { InspectionError, result, type Registration, type Report } from '../shared/schema'
import { describeHost } from './domain'
import { collect } from './url'

const table: Record<string, string> = registries.table
export const zoneCount = Object.keys(table).length
export const published = registries.published
export function registryFor(host: string) {
  const info = describeHost(host)
  if (!host || info.ip || info.local || info.privateSuffix || info.site === info.suffix || !info.suffix)
    return null
  const zone = host.split('.').at(-1)!
  if (!Object.hasOwn(table, zone)) return null
  const base = new URL(table[zone])
  return {
    domain: info.site,
    registry: base.hostname,
    origin: base.origin + '/*',
    url: new URL('domain/' + encodeURIComponent(info.site), base).href,
  }
}
export function parseRegistration(raw: unknown, host: string, now = Date.now()): Registration | null {
  const expected = registryFor(host)
  if (!expected || !raw || typeof raw !== 'object') return null
  const obj = raw as { ldhName?: unknown; objectClassName?: unknown; events?: unknown }
  if (
    typeof obj.ldhName !== 'string' ||
    obj.ldhName.toLowerCase().replace(/\.$/, '') !== expected.domain ||
    obj.objectClassName !== 'domain' ||
    !Array.isArray(obj.events)
  )
    return null
  const days = obj.events
    .filter(
      (event) =>
        event &&
        event.eventAction === 'registration' &&
        typeof event.eventDate === 'string' &&
        validDate(event.eventDate),
    )
    .map((event) => Date.parse(event.eventDate))
    .filter((when) => Number.isFinite(when) && when <= now && when >= Date.UTC(1980, 0, 1))
  if (!days.length) return null
  const first = Math.min(...days)
  return {
    source: 'online',
    registry: expected.registry,
    domain: expected.domain,
    date: new Date(first).toISOString().slice(0, 10),
    age: Math.floor((now - first) / 86400000),
  }
}

function validDate(input: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i.test(input)) return false
  const date = input.slice(0, 10)
  const plain = new Date(date + 'T00:00:00Z')
  return Number.isFinite(plain.getTime()) && plain.toISOString().slice(0, 10) === date
}

export function importRegistration(text: string, host: string): Registration {
  try {
    if (text.length > 800000) throw new RangeError()
    const data = parseRegistration(JSON.parse(text.replace(/^\uFEFF/, '')), host)
    if (data) return { ...data, source: 'file' }
  } catch {
    /* Do not echo file contents in an error. */
  }
  throw new InspectionError([
    'Use a matching RDAP domain response with a valid registration date (up to 800 KB).',
    '请提供对应域名的 RDAP JSON，需含有效注册日期且不超过 800 KB。',
  ])
}

export async function queryRegistration(host: string): Promise<Registration> {
  const entry = registryFor(host)
  if (!entry)
    throw new InspectionError(['No supported registry for this site.', '该站点没有受支持的注册局。'])
  try {
    const response = await fetch(entry.url, {
      headers: { Accept: 'application/rdap+json, application/json' },
      referrerPolicy: 'no-referrer',
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(18000),
    })
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > 800000)
      throw new Error('RDAP unavailable')
    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let size = 0,
      text = ''
    while (true) {
      const part = await reader.read()
      if (part.done) break
      size += part.value.byteLength
      if (size > 800000) {
        await reader.cancel()
        throw new Error('Oversize response')
      }
      text += decoder.decode(part.value, { stream: true })
    }
    const registration = parseRegistration(JSON.parse(text + decoder.decode()), host)
    if (registration) return registration
  } catch {
    /* Missing data is not a positive or negative signal. */
  }
  throw new InspectionError([
    'No verified registration date returned. The score is unchanged.',
    '未取得可核对的注册日期，风险分保持不变。',
  ])
}

export function addRegistration(input: Report, registration: Registration): Report {
  const expected = registryFor(input.host)
  if (!expected || registration.domain !== expected.domain || registration.registry !== expected.registry)
    return input
  const findings = input.findings.filter((h) => h.id !== 'domain.recent')
  if (registration.age < 90)
    collect(findings)(
      'domain.recent',
      'address',
      registration.age < 7 ? 24 : registration.age < 30 ? 17 : 8,
      ['Recently registered site', '站点近期注册'],
      [
        (registration.source === 'file' ? 'The imported file indicates ' : 'The registry reports ') +
          registration.age +
          ' days since registration. New sites may still be legitimate.',
        (registration.source === 'file' ? '导入文件' : '注册局') +
          '显示域名已注册 ' +
          registration.age +
          ' 天。新注册本身不能证明恶意。',
      ],
    )
  return {
    ...result({ ...input, findings, registration, checks: { ...input.checks, domain: 'ok' } }),
    time: input.time,
  }
}
