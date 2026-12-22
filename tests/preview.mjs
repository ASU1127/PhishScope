import { launch, shot } from './launch.mjs'
const { context, page, go, errors } = await launch()
try {
  await go()
  await shot(page, 'scan')
  console.log('UI', await page.title())
  await page.locator('.example').first().click()
  await page.locator('.verdict').waitFor()
  await shot(page, 'result', true)
  console.log(
    'Risk',
    await page
      .locator('.dial-value')
      .innerText()
      .catch(() => page.locator('.dial-value').textContent()),
  )
  console.log('UI errors', errors)
} finally {
  await context.close()
}
