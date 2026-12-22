// Simulate a denied browser prompt in the test tab. The extension remains unmodified on disk.
import { launch } from './launch.mjs'
import assert from 'node:assert/strict'
const { page, context, go, errors } = await launch()
try {
  await go('settings')
  await page.evaluate(() => {
    window.requested = []
    chrome.permissions.request = async (permission) => {
      window.requested.push(permission)
      return false
    }
  })
  await page.locator('.settings-grid .switch').first().click()
  await page.locator('dialog[open] .primary').click()
  await page.locator('.toast.error').waitFor()
  assert.deepEqual(await page.evaluate(() => window.requested), [{ origins: ['http://*/*', 'https://*/*'] }])
  assert.deepEqual(await page.evaluate(() => chrome.scripting.getRegisteredContentScripts()), [])
  assert.equal(
    await page.evaluate(async () => (await chrome.runtime.sendMessage({ op: 'state' })).value.prefs.guard),
    'manual',
  )
  await go('scan')
  await page.locator('.link-field input').fill('https://example.com/')
  await page.locator('.scan-submit').click()
  await page.getByRole('button', { name: '查询注册日期' }).click()
  await page.locator('dialog[open] .primary').click()
  await page.locator('.input-error').waitFor()
  assert.deepEqual((await page.evaluate(() => window.requested)).at(-1), {
    origins: ['https://rdap.verisign.com/*'],
  })
  assert.equal(await page.locator('.verdict .dial-value').textContent(), '0')
  assert.equal((await page.evaluate(() => chrome.permissions.getAll())).origins.length, 0)
  assert.deepEqual(errors, [])
  console.log('PASS Simulated browser denial leaves site monitoring off and unknown registration neutral.')
} finally {
  await context.close()
}
