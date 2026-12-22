import { unzipSync } from 'fflate'
import { readFile, mkdtemp, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { strict as assert } from 'node:assert'
import { launch, output, project } from './launch.mjs'
const pkg = JSON.parse(await readFile(path.join(project, 'package.json'), 'utf8'))
const sums = await readFile(path.join(project, 'release', 'SHA256SUMS.txt'), 'utf8')
async function open(name) {
  const filename = 'PhishScope-' + name + '-' + pkg.version + '.zip'
  const zip = await readFile(path.join(project, 'release', filename))
  const digest = createHash('sha256').update(zip).digest('hex')
  assert(sums.includes(digest + '  ' + filename))
  return unzipSync(zip)
}
const browser = await open('Chrome')
const team = await open('Team')
const dir = await mkdtemp(path.join(output, 'release-'))
assert(team['PhishScope/src/engine/url.ts'])
assert(team['PhishScope/scripts/train.py'])
assert(team['PhishScope/demo/Start.cmd'])
assert(team['PhishScope/package-lock.json'])
for (const name of Object.keys(team)) {
  assert(
    !name.includes('..') &&
      !/(?:node_modules|\.zip$|\.csv$|\.ndjson$|\.git\/|\.env|__pycache__|\.log$)/i.test(name),
  )
  assert(name.startsWith('PhishScope/'))
}
for (const [file, bytes] of Object.entries(browser)) {
  assert(/^[a-z0-9.-]+$/.test(file) && !file.includes('..'))
  assert.equal(Buffer.compare(bytes, team['PhishScope/extension/' + file]), 0)
  await writeFile(path.join(dir, file), bytes)
}
const { go, page, context, errors } = await launch({ dir })
try {
  await go('replay')
  await page.locator('.replay-top .primary').click()
  await page.locator('.case-ready').waitFor()
  assert.deepEqual(await page.locator('.step-value').allTextContents(), ['100', '71', '100'])
  await page.locator('.case-ready .primary').click()
  await page.locator('.map-view').waitFor()
  assert.equal(await page.locator('.map-source').count(), 3)
  assert.deepEqual(errors, [])
  console.log(
    'PASS Both archives match, Chrome loaded the extracted extension and connected the three simulated scans.',
  )
} finally {
  await context.close()
}
