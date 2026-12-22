import { createHash } from 'node:crypto'
import { createInterface } from 'node:readline'
import { describeHost, parseAddress } from '../src/engine/domain'
import { siteFeatures } from '../src/engine/features'

const split = (site: string) =>
  createHash('sha256')
    .update('scope:2/host/' + site)
    .digest()
    .readUInt32BE(0) % 100
const digest = (text: string) => createHash('sha256').update(text).digest('hex')

async function prepare() {
  const seen = new Map<string, { label: number; host: string; bare: boolean }>()
  let duplicates = 0,
    invalid = 0,
    conflicts = 0,
    input = 0
  for await (const sample of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
    input++
    const [sourceLabel, raw] = JSON.parse(sample) as [string, string]
    if (sourceLabel !== '1' && sourceLabel !== '0') throw new Error('Bad source label')
    const url = parseAddress(raw)
    if (!url || url.username || url.password) {
      invalid++
      continue
    }
    url.hash = ''
    const key = digest(url.href)
    const label = sourceLabel === '0' ? 1 : 0
    const prior = seen.get(key)
    if (prior) {
      if (prior.label !== label && prior.label !== -1) {
        conflicts++
        prior.label = -1
      } else duplicates++
      continue
    }
    seen.set(key, { label, host: url.hostname, bare: url.pathname === '/' && !url.search })
  }
  console.log(JSON.stringify({ input, invalid, duplicates, conflicts }))
  for (const [fingerprint, row] of seen.entries()) {
    if (row.label < 0) continue
    const site = describeHost(row.host).site
    const bucket = split(site)
    const group = bucket < 70 ? 0 : bucket < 85 ? 1 : 2
    const { base, grams } = siteFeatures(row.host)
    console.log(JSON.stringify([group, row.label, row.bare, digest(site), fingerprint, base, grams]))
  }
}
prepare().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
