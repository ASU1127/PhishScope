import { launch, shot, project } from './launch.mjs'
import assert from 'node:assert/strict'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import QRCode from 'qrcode'
import sharp from 'sharp'
const { context, page, go, errors, url } = await launch({ width: 1366, height: 850 })
const network = []
const check = async (label, test) => {
  try {
    await test()
    console.log('PASS', label)
  } catch (e) {
    console.error('FAIL', label)
    throw e
  }
}
const text = (selector) => page.locator(selector).first().textContent()
const visible = (selector) => page.locator(selector).first().waitFor({ state: 'visible' })
const click = (selector) => page.locator(selector).first().click()
const next = (condition) => page.waitForFunction(condition)
const submit = () => click('.scan-submit')
const report = async () => {
  await visible('.verdict')
  return page.evaluate(async () => {
    const id = location.hash.split('/').at(-1)
    const msg = await chrome.runtime.sendMessage({ op: 'state' })
    return msg.value.records.find((x) => x.id === id)?.report
  })
}
const state = () => page.evaluate(async () => (await chrome.runtime.sendMessage({ op: 'state' })).value)
const file = (name) => path.join(project, 'extension', name)
const paste = async (str) => page.locator('.scan-form textarea').fill(str)
const dataFile = async (name) => {
  await page.locator('.scan-form input[type=file]').setInputFiles(file(name))
  await visible('.file-selected')
}
const write = (s) => page.locator('.link-field input').fill(s)
const save = async (selector) => {
  const [file] = await Promise.all([page.waitForEvent('download'), click(selector)])
  return readFile(await file.path(), 'utf8')
}
const storageString = () =>
  page.evaluate(async () =>
    JSON.stringify([await chrome.storage.session.get(null), await chrome.storage.local.get(null)]),
  )
try {
  await context.route(/^https?:\/\//, (route) => {
    network.push(route.request().url())
    return route.abort()
  })
  await go('scan')
  await check('Default settings are least privilege', async () => {
    const perm = await page.evaluate(() => chrome.permissions.getAll())
    assert.equal(perm.origins.length, 0)
    assert.equal((await state()).prefs.guard, 'manual')
    assert.equal((await state()).records.length, 0)
    assert.equal(await page.locator('.mode-tabs button').count(), 4)
  })
  await check('Reject invalid schemes and recover without navigation', async () => {
    await write('javascript:void(0)')
    await submit()
    await visible('.form-warning')
    assert.equal((await state()).records.length, 0)
    await write('https://safe.example/privatepath?token=DO_NOT_STORE')
    await submit()
    const r = await report()
    assert.equal(r.band, 'low')
    assert.equal(await page.locator('.coverage-state.skip:visible').count(), 2)
    assert(!/DO_NOT_STORE|privatepath/.test(await storageString()))
  })
  await check('Active model, bundled fingerprints and optional registry consent', async () => {
    await go()
    await write('https://example.com/id?test=privatepath')
    await submit()
    const r = await report()
    assert.equal(r.checks.source, 'ok')
    assert.equal(r.checks.ml, 'ok')
    assert.equal(r.checks.domain, 'skip')
    assert.equal(typeof r.model.output, 'number')
    await page.getByRole('button', { name: '查询注册日期' }).click()
    await visible('dialog[open]')
    assert.match(await text('dialog'), /rdap.verisign.com/)
    await page.keyboard.press('Escape')
    await page.locator('dialog').waitFor({ state: 'detached' })
    assert.equal(network.length, 0)
    await page.locator('#rdap-file').setInputFiles({
      name: 'other.json',
      mimeType: 'application/json',
      buffer: Buffer.from('{"ldhName":"different.example"}'),
    })
    await visible('.left-stack .input-error')
    await page.locator('#rdap-file').setInputFiles(file('example.com.rdap.json'))
    await page.getByText('1995-08-14', { exact: true }).waitFor()
    assert.equal((await state()).records[0].report.registration.source, 'file')
    assert.equal(network.length, 0)
  })
  await check('Synthetic .eml, malformed metadata, QR attachment and safe exports', async () => {
    await go('scan/email')
    await dataFile('incident.eml')
    await submit()
    const r = await report()
    assert.equal(r.mail.qrCount, 1)
    assert.equal(r.mail.files[0].kind, 'image')
    assert.equal(r.mail.files[0].sha256.length, 64)
    assert(r.mail.links.some((x) => x.source === 'qr' && x.host === 'luma.example.verify-portal.example'))
    assert(r.mail.links.some((x) => x.source === 'html' && x.shown === 'id.luma.example'))
    assert.equal(r.band, 'high')
    await click('.experiment')
    await visible('dialog[open]')
    await page.locator('.score-choices input').evaluateAll((list) => list.forEach((x) => x.click()))
    await next(() => document.querySelector('.score-test-head>span:nth-child(3) b')?.textContent === '0')
    await click('dialog .primary')
    assert.equal(await text('.verdict .dial-value'), '100')
    const json = await save('.detail-top .secondary')
    assert.equal(JSON.parse(json).items.length, 1)
    assert(!/notice@|learner@|account\/verify|<img|Account notice|base64|cid:scope-qr/.test(json))
    await go('scan/email')
    await dataFile('control.eml')
    await submit()
    const clean = await report()
    assert.equal(clean.score, 0)
  })
  await check('Mail HTML, tracking images and embedded markup remain inert', async () => {
    await go('scan/email')
    const raw =
      '<html><body><img src="https://pixel.example/tracker?id=HIDDEN_ID"><script>document.title="MODIFIED"</script><a href="https://receive.example/path?t=VALUE">https://id.luma.example</a><p>DO_NOT_KEEP_ME</p></body></html>'
    await paste(raw)
    await submit()
    const r = await report()
    assert.equal(r.mail.links[0].host, 'receive.example')
    assert(r.findings.some((x) => x.id === 'mail.mask'))
    assert(r.mail.flags.includes('remote'))
    assert.equal(network.length, 0)
    assert(!/HIDDEN_ID|DO_NOT_KEEP_ME|MODIFIED|token=|t=VALUE/.test(await storageString()))
    assert.equal(await page.locator('img[src^=http]').count(), 0)
  })
  await check('QR image upload, invalid image, unsupported QR, JPEG and paste', async () => {
    await go('scan/qr')
    const picker = page.locator('.scan-form input[type=file]')
    const upload = async (name, mimeType, buffer) => {
      await picker.setInputFiles({ name, mimeType, buffer })
      await visible('.file-selected')
      await submit()
    }
    await upload('empty.png', 'image/png', Buffer.alloc(24))
    await visible('.form-warning')
    await upload('text.png', 'image/png', await QRCode.toBuffer('contact information only'))
    await visible('.form-warning')
    await upload('control.jpg', 'image/jpeg', await sharp(file('control.png')).jpeg().toBuffer())
    assert.equal((await report()).score, 0)
    await go('scan/qr')
    await page.evaluate(async () => {
      const data = new DataTransfer()
      data.items.add(new File([await (await fetch('example.png')).blob()], 'q.png', { type: 'image/png' }))
      document.body.dispatchEvent(
        new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }),
      )
    })
    await visible('.file-selected')
    await submit()
    const qr = await report()
    assert.equal(qr.channel, 'qr')
    assert.equal(qr.band, 'high')
    assert.equal(network.length, 0)
  })
  await check('Batch filter, deduplication, CSV and drill-down', async () => {
    await go('scan/batch')
    await click('.scan-foot button')
    await visible('.batch-row')
    assert.equal(await page.locator('.batch-row').count(), 9)
    assert.equal(await page.locator('.batch-row[disabled]').count(), 2)
    await page.locator('.filter').nth(1).click()
    const csv = await save('.heading .primary')
    assert(!csv.includes('invalid') && !csv.includes('duplicate"') && !csv.includes('https://'))
    assert(csv.includes('high'))
    await click('.batch-row')
    const r = await report()
    assert.equal(r.band, 'high')
    await click('.detail-top .text-button')
    await visible('.batch-row')
    assert.match(await text('.filter.active'), /高风险/)
  })
  await check('Replay suspicious and control paths, group, filter and open', async () => {
    await go('replay')
    await click('.replay-top .primary')
    await visible('.case-ready')
    assert.deepEqual(await page.locator('.step-value').allTextContents(), ['100', '71', '100'])
    await page.locator('.step').nth(1).click()
    await click('.replay-grid .next-scan')
    await visible('.verdict')
    await click('.detail-top .text-button')
    await visible('.case-ready')
    assert.match(await text('.step.selected'), /二维码/)
    await click('.case-ready .primary')
    await visible('.map-view')
    // The batch demo already supplied one URL on the same site.
    assert.equal(await page.locator('.map-source').count(), 4)
    await click('.map-source')
    assert.equal(await page.locator('.timeline .record').count(), 1)
    await click('.timeline .record')
    await visible('.verdict')
    await go('replay')
    await page.locator('.segments button').nth(1).click()
    await click('.replay-top .primary')
    await visible('.case-ready')
    assert.deepEqual(await page.locator('.step-value').allTextContents(), ['0', '0', '0'])
    await click('.case-ready .primary')
    await visible('.map-view')
    assert.equal(await text('.site-node b'), 'luma.example')
  })
  await check('Interactive validation threshold leaves held-out values fixed', async () => {
    await go('lab')
    const frozen = await text('.lab-lower .matrix')
    const start = await text('.lab-top .matrix')
    await page.locator('#threshold').fill('12')
    assert.notEqual(await text('.lab-top .matrix'), start)
    assert.equal(await text('.lab-lower .matrix'), frozen)
    await click('.slider-row button')
    assert.equal(await text('.lab-top .matrix'), start)
    await page.locator('.lab-lower .segments button').nth(2).click()
    assert.match(await text('.lab-lower .lab-stats'), /—/)
  })
  await check('Cancelling the all-sites consent does not register monitoring', async () => {
    await go('settings')
    await click('.settings-grid .switch')
    await visible('dialog[open]')
    await click('dialog .secondary')
    await page.locator('dialog').waitFor({ state: 'detached' })
    assert.equal((await state()).prefs.guard, 'manual')
    assert.equal((await page.evaluate(() => chrome.permissions.getAll())).origins.length, 0)
    assert.equal((await page.evaluate(() => chrome.scripting.getRegisteredContentScripts())).length, 0)
  })
  await check('Watchlist editor, invalid rules, imported policy and persisted status', async () => {
    await go('settings')
    const box = page.locator('.rule-form input').first()
    await box.fill('co.uk')
    await click('.rule-form .primary')
    await visible('.input-error')
    await box.fill('target.example')
    await click('.rule-form .check input')
    await click('.rule-form .primary')
    await visible('.rules code')
    const data = JSON.parse(await save('.rule-tools button:nth-of-type(2)'))
    assert.equal(data.rules[0].children, true)
    const picker = page.locator('.rule-tools input')
    const importJson = async (data) =>
      picker.setInputFiles({
        name: 'rules.json',
        mimeType: 'application/json',
        buffer: Buffer.from(JSON.stringify(data)),
      })
    await importJson({ ...data, rules: [{ site: 'bad*.example', children: true }] })
    await visible('.input-error')
    await importJson({ ...data, rules: [{ site: 'second.example', children: false }] })
    await click('dialog .primary')
    await next(() => document.querySelectorAll('.rules code').length === 2)
    await go('scan')
    await write('https://foo.target.example')
    await submit()
    const r = await report()
    assert.equal(r.score, 85)
    await click('.detail-top .icon-button')
    await next(() => document.querySelector('.detail-top .icon-button.selected'))
    await page.locator('.status-select select').selectOption('verified')
    await next(() => document.querySelector('.status-select select').value === 'verified')
    await go('history')
    await page.locator('.tools select').last().selectOption('pinned')
    assert.equal(await page.locator('.timeline .record').count(), 1)
    assert.equal((await state()).records.filter((x) => x.pinned)[0].status, 'verified')
  })
  await check('Custom identity across URL and email plus policy export', async () => {
    await go('settings')
    await click('.add-profile')
    await page.locator('.org-form input').fill('Northbridge College')
    await page.locator('.org-form textarea').fill('northbridge.example, northbridge.edu')
    await click('.org-form button.primary')
    await visible('.org-panel .rules')
    const config = JSON.parse(await save('.rule-tools button:nth-of-type(2)'))
    assert.equal(config.profiles[0].domains.length, 2)
    await go('scan')
    await write('https://northbridge-college.example/login')
    await submit()
    assert.equal((await report()).band, 'high')
    await go('scan/email')
    await paste(
      'From: Northbridge College <support@third.example>\r\nSubject: New bulletin\r\n\r\nNew course details.',
    )
    await submit()
    const mismatch = await report()
    assert(mismatch.findings.some((x) => x.id === 'mail.brand' && x.points === 44))
    await go('scan/email')
    await paste(
      'From: Northbridge College <office@help.northbridge.example>\r\nSubject: Campus bulletin\r\n\r\nHello.',
    )
    await submit()
    assert.equal((await report()).score, 0)
  })
  await check('History off removes records and avoids retaining the next input', async () => {
    await go('settings')
    await click('.settings-grid>.stack:nth-child(2) .switch')
    await click('dialog .danger')
    await next(() => !document.querySelector('dialog'))
    await go('scan')
    assert.equal((await state()).records.length, 0)
    await write('https://private-history.example/SECRET')
    await submit()
    await visible('.verdict')
    assert.equal((await state()).records.length, 0)
    assert(!/private-history|SECRET/.test(await storageString()))
  })
  await check('Language, dark mode, browser preferences and narrow viewport', async () => {
    await go('settings')
    await click('.language')
    await next(() => document.documentElement.lang === 'en')
    await page.locator('.themes button').nth(1).click()
    await next(() => document.documentElement.dataset.theme === 'dark')
    await page.reload()
    await visible('.settings-grid')
    assert.equal(await page.getAttribute('html', 'lang'), 'en')
    assert.equal(await page.getAttribute('html', 'data-theme'), 'dark')
    const sizes = [360, 768, 960, 1280]
    for (const width of sizes) {
      await page.setViewportSize({ width, height: 810 })
      for (const route of ['scan', 'scan/email', 'scan/qr', 'history', 'settings', 'lab', 'replay']) {
        await go(route)
        const size = await page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth])
        assert(size[0] <= size[1] + 1, route + ' overflows at ' + width + ': ' + size)
      }
    }
  })
  assert.deepEqual(network, [])
  assert.deepEqual(errors, [])
  console.log('PASS No outgoing web requests during the offline workflow. No uncaught browser errors.')
} catch (e) {
  console.log(
    'Page state:',
    (await page.locator('body').innerText()).slice(0, 480),
    'Errors:',
    errors,
    'Requests:',
    network.length,
  )
  await shot(page, 'browser-failure')
  throw e
} finally {
  await context.close()
}
