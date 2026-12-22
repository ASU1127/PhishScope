import path from 'node:path'
import assert from 'node:assert/strict'
import { launch, project } from '../tests/launch.mjs'
// Use a new profile. Never touch the user's personal Chrome session.
// Abort any web request from the built-in exercises, and fail on such an attempt.
const dir = path.join(project, 'extension')
const { page, go, context, errors } = await launch({ dir })
const choose = (s, n = 0) => page.locator(s).nth(n)
const click = (s, n = 0) => choose(s, n).click()
const wait = (s, n = 0) => choose(s, n).waitFor()

let net = 0
await context.route(/^https?:\/\//, (r) => {
  net++
  return r.abort()
})
try {
  await go()
  if (await page.locator('html[lang=zh-CN],html[lang=zh]').count()) await click('.language')
  await wait('html[lang=en]')

  await click('.example')
  await wait('.verdict')

  const records = () =>
    page.evaluate(async () =>
      (await chrome.runtime.sendMessage({ op: 'state' })).value.records.map((x) => [
        x.report.channel,
        x.report.demo,
        x.report.score,
      ]),
    )

  assert.deepEqual(await records(), [['link', true, 87]])
  await click('.experiment')
  await wait('dialog')
  await page
    .locator('.score-choices input')
    .first()
    .evaluate((x) => x.click())
  assert.equal(await page.locator('.score-test-head>span:nth-child(3) b').textContent(), '34')
  await click('dialog .primary')
  assert.match(await choose('.verdict').innerText(), /87/)

  assert.deepEqual(await records(), [['link', true, 87]])
  await page.getByRole('button', { name: 'Remove from history' }).click()

  await page.getByRole('button', { name: 'Remove', exact: true }).click()
  await page.waitForFunction(
    async () => (await chrome.runtime.sendMessage({ op: 'state' })).value.records.length === 0,
  )
  console.log(
    'PASS A. The score trial changed 87 to 34 without editing the report. Removing the test record restored the empty session.',
  )
  await go('replay')

  await click('.replay-top .primary')
  await wait('.case-ready')
  assert.deepEqual(await page.locator('.step-value').allTextContents(), ['100', '71', '100'])
  for (let i = 0; i < 3; i++) {
    await click('.step', i)
  }
  await click('.case-ready .primary')
  await wait('.site-node')

  assert.deepEqual(await records(), [
    ['email', true, 100],
    ['qr', true, 71],
    ['page', true, 100],
  ])
  assert.equal(await page.locator('.map-source').count(), 3)
  assert.match(await choose('.site-node').innerText(), /verify-portal\.example/)
  await click('.map-source')
  assert.equal(await page.locator('.timeline .record').count(), 1)
  await go('replay')
  await click('.segments button', 1)
  await click('.replay-top .primary')
  await wait('.case-ready')
  assert.deepEqual(await page.locator('.step-value').allTextContents(), ['0', '0', '0'])
  console.log(
    'PASS B. Three sources at 100, 71 and 100 shared one site. Filtering gave one record. The control gave 0, 0 and 0.',
  )
  await go('lab')
  await wait('#threshold')
  const head = await choose('.lab-lower .matrix').innerText()

  assert.match(head.replaceAll(',', ''), /9891/)
  await choose('#threshold').focus()
  await page.keyboard.press('ArrowLeft')
  assert.equal(await choose('#threshold').inputValue(), '48')
  assert.equal(await choose('.lab-lower .matrix').innerText(), head)
  await click('.slider-row button')
  assert.equal(await choose('#threshold').inputValue(), '49')

  console.log('PASS C. Moving the validation slider left the held-out test counts unchanged.')
  await go('scan')
  await page.locator('.link-field input').fill('example.com')
  await click('.scan-submit')
  await wait('.verdict')
  await page.locator('#rdap-file').setInputFiles(path.join(dir, 'example.com.rdap.json'))
  await page.getByText('1995-08-14').first().waitFor()
  console.log('PASS Guide. Local example.com registration import showed 1995-08-14.')
  for (const [kind, filename, score] of [
    ['email', 'incident.eml', 100],
    ['qr', 'example.png', 71],
  ]) {
    await go('scan/' + kind)
    await page.locator('.scan-form input[type=file]').setInputFiles(path.join(dir, filename))
    await wait('.file-selected')
    await click('.scan-submit')
    await wait('.verdict')
    const v = await choose('.verdict').innerText()
    assert.equal(v.split('\n')[1], String(score))
    if (kind === 'email') await wait('.auth-grid')
    console.log('PASS Guide. Local file ' + filename + ' produced the expected score of ' + score + '.')
  }
  assert.deepEqual(errors, [])
  assert.equal(net, 0)
  console.log('PASS The complete rehearsal made no web requests and raised no browser errors.')
} catch (e) {
  console.log((await page.locator('body').innerText()).slice(0, 1400))
  throw e
} finally {
  await context.close()
}
