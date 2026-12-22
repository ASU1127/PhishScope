import { launch, shot, popup } from './launch.mjs'
import assert from 'node:assert/strict'
import { serve } from '../demo/serve.mjs'
const demo = await serve()
const { context, id, page, worker, errors } = await launch()
try {
  await page.goto(demo.url)
  await page.locator('[data-mode=high]').click()
  await shot(page, 'practice')
  const menu = await popup(context, id, page)
  assert.equal(await menu.evaluate('document.querySelector(".dial-value").textContent'), '100')
  await menu.wait('document.fonts.status==="loaded"')
  await menu.evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))')
  assert(
    await menu.evaluate(
      'document.querySelector(".pop-tools button").getBoundingClientRect().bottom<=innerHeight',
    ),
  )
  await menu.picture('popup')
  await menu.close()
  await page.bringToFront()
  await page.locator('[data-mode=clean]').click()
  const second = await popup(context, id, page)
  assert.notEqual(menu.targetId, second.targetId)
  assert.equal(await second.evaluate('document.querySelector(".dial-value").textContent'), '0')
  await second.evaluate('document.querySelector(".pop-host .icon-button")?.click()')
  await second.wait('document.querySelector(".pop-content")')
  assert.equal(await second.evaluate('document.querySelector(".dial-value").textContent'), '0')
  assert(
    await worker.evaluate(async () =>
      ((await chrome.storage.session.get('records')).records ?? []).some((x) => x.report.score === 100),
    ),
  )
  await second.picture('popup-clean')
  await second.close()
  assert.deepEqual(errors, [])
  console.log(
    'PASS Real toolbar action on the live safe fixture. High and low risk, rescan and popup height verified.',
  )
} finally {
  await context.close()
  await demo.close()
}
