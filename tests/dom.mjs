import { launch, popup } from './launch.mjs'
import assert from 'node:assert/strict'
const { page, context, worker, errors, id, url } = await launch()
const site = 'https://id.luma.example/bulletin?x=privatevalue'
const network = []
const body = [
  '<!doctype html><html lang="en"><head><title>Northbridge College</title><base href="https://docs.luma.example/base/"></head><body>',
  '<p>Controlled test fixture. All fields are disabled.</p>',
  '<a href="https://target.example/session?item=LINK_MARKER">https://id.luma.example</a>',
  '<form id="demo" method="post" action="/session">',
  '<input disabled type="password" name="getAttribute"><input disabled type="text" name="elements">',
  '<input disabled name="shadowRoot"><input disabled name="localName">',
  '<button disabled type="submit" formaction="https://receive.example/ignored" formmethod="get">Test override</button>',
  '</form>',
  '<input disabled type="image" form="demo" formaction="https://image-target.example/write" alt="Disabled test">',
  '<button disabled form="demo" formaction="https://other.example/ignored">Outside form</button>',
  '<div id="embed"></div>',
  '<iframe title="internal" srcdoc="&lt;input disabled type=text autocomplete=cc-number&gt;"></iframe>',
  '<iframe title="external" src="https://frame.example/empty"></iframe>',
  '</body></html>',
].join('')
await context.route(/^https?:\/\//, (r) => {
  const dest = r.request().url()
  const headers = {
    'content-security-policy':
      "default-src 'none'; form-action 'none'; frame-src https://frame.example; base-uri https://docs.luma.example; connect-src 'none'",
  }
  if (dest === site) return r.fulfill({ status: 200, contentType: 'text/html', headers, body })
  if (dest === 'https://frame.example/empty')
    return r.fulfill({ status: 200, contentType: 'text/html', headers, body: '<p>separate frame</p>' })
  if (!dest.endsWith('/favicon.ico')) network.push(dest)
  return r.abort()
})
try {
  const options = await context.newPage()
  await options.goto(url + 'scope.html#settings')
  await options.locator('.settings-grid').waitFor()
  const saved = await options.evaluate(() =>
    chrome.runtime.sendMessage({
      op: 'settings',
      change: { profiles: [{ name: 'Northbridge College', domains: ['northbridge.example'] }] },
    }),
  )
  assert.equal(saved.value.profiles.length, 1)
  await options.close()
  await page.goto(site)
  await page.evaluate(() => {
    const root = document.getElementById('embed').attachShadow({ mode: 'open' })
    const input = document.createElement('input')
    input.disabled = true
    input.setAttribute('autocomplete', 'one-time-code')
    root.append(input)
    document.querySelector('input[type=password]').value = 'PRIVATE_FIXTURE'
  })
  const menu = await popup(context, id, page)
  const data = await worker.evaluate(async () => await chrome.storage.session.get(null))
  const report = data.records[0].report
  const p = report.page
  assert.equal(report.host, 'id.luma.example')
  assert.equal(p.forms, 1)
  assert.equal(p.passwords, 1)
  assert.equal(p.cards, 1)
  assert.equal(p.otps, 1)
  assert.equal(p.shadowRoots, 1)
  assert.equal(p.frames, 2)
  assert.equal(p.frameGaps, 1)
  assert.equal(report.checks.content, 'partial')
  assert(p.brands.some((x) => x.name === 'Northbridge College' && !x.aligned))
  assert(report.findings.some((x) => x.id === 'page.claim' && x.points === 65))
  assert(
    p.actions.some((x) => x.method === 'POST' && x.host === 'docs.luma.example' && x.relation === 'sibling'),
  )
  assert(
    p.actions.some((x) => x.method === 'GET' && x.host === 'receive.example' && x.relation === 'external'),
  )
  assert(p.actions.some((x) => x.host === 'image-target.example'))
  assert(p.actions.some((x) => x.host === 'other.example'))
  assert.deepEqual(p.mismatch, { shown: 'id.luma.example', actual: 'target.example' })
  assert(!/privatevalue|PRIVATE_FIXTURE|LINK_MARKER|ignored/.test(JSON.stringify(data)))
  assert.deepEqual(network, [])
  console.log(
    'PASS Closed submissions, button overrides, separate submitters, form name collisions, base URL, shadow root, embedded documents and redaction.',
  )
  const opened = context.waitForEvent('page', { timeout: 6000 })
  await menu
    .evaluate('document.querySelector(".pop-content .primary.fill").click();true', true)
    .catch(() => {})
  const details = await opened
  await details.locator('.verdict').waitFor()
  assert.equal(await details.locator('.dial-value').textContent(), '100')
  assert.equal(await details.locator('.flow').count(), 5)
  assert.deepEqual(errors, [])
  console.log('PASS Actual action popup to the full analysis page.')
} catch (e) {
  console.log(
    'Popup details',
    await worker.evaluate(async () => {
      const { records } = await chrome.storage.session.get('records')
      return records?.[0]?.report.page
    }),
    errors,
  )
  throw e
} finally {
  await context.close()
}
