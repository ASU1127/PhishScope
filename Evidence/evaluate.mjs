// Only local files, no DNS, HTTP, page render, or stored URL list.
// The host grouping and normalization follow scripts/extract.ts in 2.0.0.
import { createInterface } from 'node:readline'
import { createHash } from 'node:crypto'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'

const require = createRequire(resolve('package.json'))
const { build } = require('esbuild')
const compiled = await build({
  stdin: {
    contents: [
      "export {scanUrl} from './src/engine/url'",
      "export {describeHost, parseAddress} from './src/engine/domain'",
      "export {DEFAULT_PREFERENCES, HIGH, REVIEW} from './src/shared/schema'",
      "export {predict,hostFeatures,lookup} from './src/engine/model'",
    ].join('\n'),
    resolveDir: process.cwd(),
    loader: 'ts',
  },
  write: false,
  platform: 'node',
  target: 'node20',
  format: 'esm',
  bundle: true,
})
const {
  scanUrl,
  describeHost,
  parseAddress,
  DEFAULT_PREFERENCES,
  HIGH,
  REVIEW,
  predict,
  hostFeatures,
  lookup,
} = await import(
  'data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].contents).toString('base64')
)
const meta = JSON.parse(readFileSync('src/models/evaluation.json', 'utf8'))
const localIndex = readFileSync('src/models/training.idx')
assert.equal(localIndex.length, meta.known * 32)
assert.equal(DEFAULT_PREFERENCES.model, true)
assert.equal(HIGH, 65)
assert.equal(REVIEW, 30)
// Serve the built-in hash table exactly once from local memory.
// Fail closed if anything tries to access another resource.
let fetchCalls = 0,
  foreign = 0
globalThis.chrome = { runtime: { getURL: (name) => 'chrome-extension://offline-eval/' + name } }
globalThis.fetch = async (url) => {
  if (String(url) !== 'chrome-extension://offline-eval/training.idx') {
    foreign++
    throw Error('Network disabled.')
  }
  fetchCalls++
  return new Response(localIndex, { status: 200 })
}
const hash = (x) => createHash('sha256').update(x).digest()
const data = new Map()
let invalid = 0,
  duplicates = 0,
  conflicts = 0,
  input = 0
for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  input++
  const [refLabel, address] = JSON.parse(line)
  assert.ok(refLabel === '0' || refLabel === '1')
  const u = parseAddress(address)
  if (!u || u.username || u.password) {
    invalid++
    continue
  }
  u.hash = ''
  const key = hash(u.href).toString('hex'),
    positive = refLabel === '0'
  const prior = data.get(key)
  if (prior) {
    if (prior.positive !== null && prior.positive !== positive) {
      conflicts++
      prior.positive = null
    } else duplicates++
    continue
  }
  const site = describeHost(u.hostname).site
  const bucket = hash('scope:2/host/' + site).readUInt32BE(0) % 100
  data.set(key, { positive, href: bucket >= 85 ? u.href : null })
}
for (const [name, n] of Object.entries({ invalid, duplicates, conflicts, input }))
  assert.equal(n, meta[name])
const tally = () => ({ tp: 0, fp: 0, tn: 0, fn: 0 })
const group = () => ({
  n: 0,
  modelOnly: tally(),
  rules30: tally(),
  default30: tally(),
  rules65: tally(),
  default65: tally(),
})
const agg = { all: group(), root: group(), pathOrQuery: group() }
const sites = new Set()
const cell = (m, p, h) => m[p ? (h ? 'tp' : 'fn') : h ? 'fp' : 'tn']++
let sourceHits = 0,
  modelSkipped = 0
for (const [key, row] of data) {
  if (!row.href || row.positive === null) continue
  const u = new URL(row.href),
    p = row.positive
  sites.add(describeHost(u.hostname).site)
  if (lookup(localIndex, Buffer.from(key, 'hex'))) sourceHits++
  const standAlone = predict(hostFeatures(u.hostname)) >= meta.threshold
  const full = await scanUrl(u, DEFAULT_PREFERENCES, 'link', false)
  const rules = await scanUrl(u, { ...DEFAULT_PREFERENCES, model: false }, 'link', false)
  if (!full.model) modelSkipped++
  assert.ok(!full.findings.some((f) => f.id === 'source.hit'))
  assert.equal(full.score, Math.min(100, rules.score + (full.model && standAlone ? 17 : 0)))
  for (const s of [agg.all, u.pathname === '/' && !u.search ? agg.root : agg.pathOrQuery]) {
    s.n++
    cell(s.modelOnly, p, standAlone)
    cell(s.rules30, p, rules.score >= REVIEW)
    cell(s.default30, p, full.score >= REVIEW)
    cell(s.rules65, p, rules.score >= HIGH)
    cell(s.default65, p, full.score >= HIGH)
  }
}
assert.equal(agg.all.n, meta.test)
assert.deepEqual(agg.all.modelOnly, meta.holdout)
assert.deepEqual(agg.root.modelOnly, meta.root)
assert.deepEqual(agg.pathOrQuery.modelOnly, meta.path)
assert.equal(sites.size, meta.sites[2])
assert.equal(sourceHits, 0)
assert.equal(fetchCalls, 1)
assert.equal(foreign, 0)
console.log(
  JSON.stringify(
    {
      version: require('./package.json').version,
      source: meta.source,
      sourceSHA256: meta.sha256,
      input,
      invalid,
      duplicates,
      conflicts,
      testSites: sites.size,
      modelSkipped,
      sourceHits,
      networkAttempts: foreign,
      thresholds: { model: meta.threshold, review: REVIEW, high: HIGH },
      groups: agg,
    },
    null,
    2,
  ),
)
