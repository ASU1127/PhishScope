// Local-only optional-host fixture. Chrome's native grant prompt is outside the headless DOM.
// The only permission added to the test copy is for the local synthetic origin.
import { launch, shot, popup, project, output } from './launch.mjs'
import { mkdtemp, cp, writeFile, readFile } from 'node:fs/promises'
import path from 'node:path'
import { strict as assert } from 'node:assert'
import { serve } from '../demo/serve.mjs'
const dir = await mkdtemp(path.join(output, 'guard-fixture-'))
await cp(path.join(project, 'extension'), dir, { recursive: true })
const file = path.join(dir, 'manifest.json')
const manifest = JSON.parse(await readFile(file, 'utf8'))
manifest.host_permissions = ['http://127.0.0.1/*']
await writeFile(file, JSON.stringify(manifest))
const demo = await serve()
const { context, id, page, worker, errors, url } = await launch({ dir })
const waitFor = async (test, why) => {
  const start = Date.now()
  while (Date.now() - start < 7000) {
    if (await test()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error('Condition failed: ' + why)
}
const state = () =>
  worker.evaluate(async () => {
    const { prefs } = await chrome.storage.local.get('prefs')
    const { records = [], warnings = {} } = await chrome.storage.session.get(['warnings', 'records'])
    const scripts = await chrome.scripting.getRegisteredContentScripts()
    return {
      guard: prefs?.guard,
      origins: prefs?.origins,
      registered: scripts.map((s) => s.matches),
      scores: records.map((r) => r.report.score),
      warnings: Object.keys(warnings).length,
    }
  })
const badge = () =>
  worker.evaluate(async () =>
    chrome.action.getBadgeText({
      tabId: (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id,
    }),
  )
const banner = () =>
  page.evaluate(() =>
    Array.from(document.documentElement.children).some((x) => getComputedStyle(x).zIndex === '2147483647'),
  )
try {
  await page.goto(demo.url)
  const menu = await popup(context, id, page)
  assert.equal(await menu.evaluate('document.querySelector(".dial-value").textContent'), '0')
  await menu.evaluate('document.querySelector(".switch").click();true', true)
  await waitFor(async () => (await state()).guard === 'sites', 'register guard')
  await menu.wait('document.querySelector(".switch").getAttribute("aria-checked")==="true"')
  await menu.picture('guard-enabled')
  await menu.close()
  await page.bringToFront()
  assert.deepEqual((await state()).registered, [['http://127.0.0.1/*']])
  await page.locator('[data-mode=check]').click()
  await waitFor(async () => (await badge()) === '31', 'review badge')
  assert.equal(await banner(), false)
  await page.locator('[data-mode=high]').click()
  await waitFor(banner, 'dynamic warning')
  await shot(page, 'alert')
  assert.equal(await badge(), '100')
  const clickAlert = async (offset) => {
    const box = await page.evaluate(() => {
      const node = [...document.documentElement.children].find(
        (x) => getComputedStyle(x).zIndex === '2147483647',
      )
      const r = node.getBoundingClientRect()
      return { x: r.x, y: r.y, width: r.width, height: r.height }
    })
    await page.mouse.click(box.x + offset * box.width, box.y + box.height - 37)
  }
  const detailOpen = context.waitForEvent('page', { timeout: 5500 })
  await clickAlert(0.36)
  const detail = await detailOpen
  await detail.locator('.verdict.high').waitFor()
  assert(detail.url().startsWith(url + 'scope.html#r/'))
  await detail.close()
  await page.bringToFront()
  await clickAlert(0.83)
  await waitFor(async () => !(await banner()), 'dismiss warning')
  await page.evaluate(() => document.body.append(document.createElement('hr')))
  await page.waitForTimeout(1300)
  assert.equal(await banner(), false)
  assert.deepEqual((await state()).scores, [100, 0])
  await page.locator('[data-mode=clean]').click()
  await waitFor(async () => !(await banner()), 'warning clears')
  await page.reload()
  await page.locator('[data-mode=high]').click()
  await waitFor(banner, 'warning on navigation')
  await page.locator('[data-mode=clean]').click()
  await waitFor(async () => !(await banner()), 'warning clears after reload')
  const connected = await popup(context, id, page)
  await connected.evaluate('document.querySelector(".switch").click();true', true)
  await waitFor(async () => (await state()).guard === 'manual', 'revoke guard')
  await connected.close()
  await page.locator('[data-mode=high]').click()
  await page.waitForTimeout(1450)
  assert.equal(await banner(), false)
  assert.equal((await state()).registered.length, 0)
  console.log('Automatic monitoring, threshold, dynamic form, reload and revocation verified.', await state())
  assert.deepEqual(errors, [])
} catch (e) {
  console.log('Guard details', await state(), errors, await badge())
  await shot(page, 'guard-debug')
  throw e
} finally {
  await context.close()
  await demo.close()
}
