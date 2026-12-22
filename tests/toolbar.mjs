import { launch, popup } from './launch.mjs'
import assert from 'node:assert/strict'
const { page, context, worker, id, errors, url } = await launch()
const host =
  'login.accounts.security.many.labels.in.this.safely.reserved.host.domain-name-for-display.example'
const requested = []
await context.route(/^https?:\/\//, (route) => {
  requested.push(route.request().url())
  return route.fulfill({
    status: 200,
    contentType: 'text/html',
    body: '<title>Reserved URL for layout tests</title><p>Local test</p>',
  })
})
try {
  await page.goto('https://' + host + '/')
  const menu = await popup(context, id, page)
  await menu.wait('document.fonts.status==="loaded"')
  assert.equal(
    await menu.evaluate('document.querySelector(".host-label b").textContent'),
    'domain-name-for-display.example',
  )
  assert(
    await menu.evaluate(
      'document.querySelector(".host-label b").getBoundingClientRect().right < innerWidth - 28',
    ),
  )
  assert((await menu.evaluate('document.querySelector(".host-label").getAttribute("title")')) === host)
  await menu.picture('long-domain')
  await menu.evaluate('document.querySelector(".language").click();true', true)
  await menu.wait('document.documentElement.lang==="en"')
  await menu.picture('english-popup')
  await menu.close()
  await page.goto(url + 'scope.html#scan')
  await page.locator('.scan-hero').waitFor()
  const fallback = await popup(context, id, page)
  await fallback.wait('document.querySelector("#quick-url")')
  await fallback.picture('restricted-page')
  const open = context.waitForEvent('page', { timeout: 6000 })
  await fallback.evaluate(
    '(()=>{const field=document.querySelector("#quick-url");field.value="https://verify.example";field.dispatchEvent(new Event("input",{bubbles:true}));return true})()',
    true,
  )
  await fallback.wait('!document.querySelector(".inline-field button").disabled')
  await fallback.evaluate('document.querySelector(".inline-field button").click();true', true).catch(() => {})
  const report = await open
  await report.locator('.verdict').waitFor()
  assert.equal(await report.locator('.result-heading h1').textContent(), 'verify.example')
  assert.equal(requested.filter((s) => new URL(s).host === 'verify.example').length, 0)
  assert.equal((await worker.evaluate(async () => chrome.permissions.getAll())).origins.length, 0)
  assert.deepEqual(errors, [])
  console.log(
    'PASS Registrable domain remains visible. Protected tabs allow manual link analysis without visiting a destination.',
  )
} finally {
  await context.close()
}
