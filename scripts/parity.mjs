import { build } from 'esbuild'
import { strict as assert } from 'node:assert'
import { readFile, writeFile } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'
import path from 'node:path'
const folder = path.resolve(process.argv[2])
const model = path.join(folder, 'scope-parity.mjs')
await build({
  entryPoints: ['src/engine/model.ts'],
  target: 'node20',
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: model,
})
const { predict, lookup, modelInputs } = await import(pathToFileURL(model))
const summary = JSON.parse(await readFile('src/models/evaluation.json', 'utf8'))
const index = await readFile('src/models/training.idx')
const tally = () => ({ tp: 0, tn: 0, fp: 0, fn: 0 })
const validation = summary.validation.map((v) => ({ threshold: v.threshold, ...tally() }))
const holdout = tally(),
  root = tally(),
  nested = tally()
let n = 0,
  matched = 0,
  unseen = 0
const counts = [0, 0, 0]
const partitions = new Map()
for await (const line of createInterface({
  input: createReadStream(path.join(folder, 'scope-v2-features.ndjson')),
  crlfDelay: Infinity,
})) {
  if (n++ === 0) continue
  const [split, label, bare, site, digest, base, grams] = JSON.parse(line)
  if (partitions.has(site)) assert.equal(partitions.get(site), split)
  partitions.set(site, split)
  const known = lookup(index, Buffer.from(digest, 'hex'))
  assert.equal(known, split === 0 && label === 1)
  if (known) matched++
  counts[split]++
  if (!split) continue
  unseen++
  const score = predict(modelInputs(base, grams))
  const cell = (cut) => (label ? (score >= cut ? 'tp' : 'fn') : score >= cut ? 'fp' : 'tn')
  if (split === 1) for (const v of validation) v[cell(v.threshold)]++
  else {
    const c = cell(summary.threshold)
    holdout[c]++
    ;(bare ? root : nested)[c]++
  }
}
assert.deepEqual(counts, [summary.train, summary.dev, summary.test])
assert.equal(matched, summary.known)
assert.deepEqual(holdout, summary.holdout)
assert.deepEqual(root, summary.root)
assert.deepEqual(nested, summary.path)
assert.deepEqual(validation, summary.validation)
console.log('Browser arithmetic matches Python for all validation thresholds and the locked test.', {
  counts,
  matched,
  unseen,
  holdout,
  sites: partitions.size,
})
