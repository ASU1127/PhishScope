// A single optional live integration test. Default mode uses a local RDAP fixture.
import { launch, project, output } from './launch.mjs'
import { mkdtemp, cp, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
const dir = await mkdtemp(path.join(output, 'rdap-fixture-'))
await cp(path.join(project, 'extension'), dir, { recursive: true })
const file = path.join(dir, 'manifest.json')
const manifest = JSON.parse(await readFile(file, 'utf8'))
manifest.host_permissions = ['https://rdap.verisign.com/*']
await writeFile(file, JSON.stringify(manifest))
const online = process.argv.includes('--online')
const proxy = online && process.env.HTTPS_PROXY ? new URL(process.env.HTTPS_PROXY) : undefined
const extra = proxy && !proxy.username && !proxy.password ? ['--proxy-server=' + proxy.origin] : []
const { context, go, page, errors } = await launch({ dir, extra })
const expected = 'https://rdap.verisign.com/com/v1/domain/example.com'
const requests = []
const started = Date.now()
page.on('response', (response) => {
  if (response.url() === expected) console.log('Registry HTTP', response.status(), Date.now() - started)
})
const problems = []
context.on('requestfailed', (r) => {
  if (r.url() === expected) problems.push(r.failure()?.errorText)
})
await context.route(/^https?:\/\//, async (route) => {
  const r = route.request()
  const info = { url: r.url(), method: r.method(), referer: r.headers().referer, cookie: r.headers().cookie }
  requests.push(info)
  if (r.url() !== expected || info.referer || info.cookie || r.method() !== 'GET') return route.abort()
  if (online) return route.continue()
  return route.fulfill({
    status: 200,
    contentType: 'application/rdap+json',
    body: JSON.stringify({
      objectClassName: 'domain',
      ldhName: 'EXAMPLE.COM',
      events: [{ eventAction: 'registration', eventDate: '1995-08-14T04:00:00Z' }],
    }),
  })
})
try {
  await go()
  await page.locator('.link-field input').fill('https://mail.example.com/path/secret?nonce=SAMPLE_HIDDEN')
  await page.locator('.scan-submit').click()
  const prior = await page.locator('.dial-value').textContent()
  await page.locator('.left-stack button.secondary.fill').last().click()
  await page.locator('dialog[open]').waitFor()
  assert.equal(requests.length, 0)
  await page.locator('dialog .primary').click()
  await page.waitForFunction(
    () => document.body.innerText.includes('1995-08-14') || document.querySelector('.input-error'),
    null,
    { timeout: 25000 },
  )
  const failure = await page.locator('.input-error').count()
  if (failure) console.log('Registry response unavailable', problems, errors, Date.now() - started)
  assert.deepEqual(requests, [{ url: expected, method: 'GET', referer: undefined, cookie: undefined }])
  assert.equal(failure, 0)
  assert.equal(await page.locator('.dial-value').textContent(), prior)
  await page.reload()
  await page.getByText('1995-08-14', { exact: true }).waitFor()
  console.log(
    'PASS',
    online ? 'Live RDAP' : 'Offline RDAP',
    'Consent, exact egress, date, score and saved result',
  )
} finally {
  await context.close()
}
