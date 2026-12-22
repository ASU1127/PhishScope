// Run with PHISHSCOPE_CHROME pointing at a local Chrome for Testing binary.
import { chromium } from 'playwright-core'
import os from 'node:os'
import path from 'node:path'
import { existsSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
export const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const home = process.env.PHISHSCOPE_TEMP || os.tmpdir()
export const output = path.join(home, 'phishscope-qa')
mkdirSync(output, { recursive: true })
function binary() {
  if (process.env.PHISHSCOPE_CHROME) return process.env.PHISHSCOPE_CHROME
  const base = path.join(os.homedir(), '.cache', 'puppeteer', 'chrome')
  if (existsSync(base))
    for (const folder of readdirSync(base).sort().reverse()) {
      for (const name of [
        'chrome-win64/chrome.exe',
        'chrome-linux64/chrome',
        'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing',
      ]) {
        const here = path.join(base, folder, name)
        if (existsSync(here)) return here
      }
    }
  if (existsSync(chromium.executablePath())) return chromium.executablePath()
  throw new Error('Set PHISHSCOPE_CHROME to a Chrome for Testing binary.')
}
export async function launch({
  dir = path.join(project, 'extension'),
  width = 1440,
  height = 970,
  extra = [],
} = {}) {
  const profile = mkdtempSync(path.join(output, 'profile-'))
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    executablePath: binary(),
    headless: true,
    viewport: { width, height },
    deviceScaleFactor: 1,
    locale: 'zh-CN',
    acceptDownloads: true,
    args: [
      '--no-first-run',
      '--disable-background-networking',
      '--disable-component-update',
      '--disable-extensions-except=' + dir,
      '--load-extension=' + dir,
      '--enable-unsafe-extension-debugging',
      ...extra,
    ],
  })
  const errors = []
  context.on('weberror', (event) => errors.push(String(event.error())))
  context.on('console', (msg) => {
    if (msg.type() === 'error' && (msg.location().url || '').startsWith('chrome-extension:'))
      errors.push(msg.text().slice(0, 400))
  })
  try {
    const worker =
      context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 15000 }))
    const id = new URL(worker.url()).host
    const url = 'chrome-extension://' + id + '/'
    const page = context.pages()[0] || (await context.newPage())
    page.setDefaultTimeout(8000)
    const go = async (route = 'scan') => {
      await page.goto(url + 'scope.html#' + route)
      await page.locator('.content').waitFor()
      await page.evaluate(() => document.fonts.ready)
    }
    return { context, page, worker, url, id, go, errors, profile }
  } catch (error) {
    await context.close()
    throw error
  }
}
export async function shot(page, name, fullPage = false) {
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: path.join(output, name + '.png'), animations: 'disabled', fullPage })
}
export async function popup(context, id, site) {
  await site.bringToFront()
  const cdp = await context.browser().newBrowserCDPSession()
  const tabs = await cdp.send('Target.getTargets', { filter: [{ type: 'tab', exclude: false }] })
  const target = tabs.targetInfos.find((tab) => tab.url === site.url())
  if (!target) throw new Error('Missing test tab ' + JSON.stringify(tabs.targetInfos.map((x) => x.url)))
  await cdp.send('Extensions.triggerAction', { id, targetId: target.targetId })
  const task = async () => {
    for (let i = 0; i < 80; i++) {
      const { targetInfos } = await cdp.send('Target.getTargets')
      const found = targetInfos.find(
        (t) => t.url === 'chrome-extension://' + id + '/popup.html' && t.type === 'page',
      )
      if (found) return found
      await new Promise((r) => setTimeout(r, 50))
    }
    throw new Error('Action popup unavailable')
  }
  const targetId = (await task()).targetId
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: false })
  let seq = 0
  const pending = new Map()
  cdp.on('Target.receivedMessageFromTarget', (data) => {
    if (data.sessionId !== sessionId) return
    const obj = JSON.parse(data.message)
    const match = pending.get(obj.id)
    if (match) {
      pending.delete(obj.id)
      clearTimeout(match.timer)
      if (obj.error) match.reject(new Error(obj.error.message))
      else match.resolve(obj.result)
    }
  })
  const command = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq
      const timer = setTimeout(() => reject(new Error('Popup command timed out: ' + method)), 9000)
      pending.set(id, { resolve, reject, timer })
      cdp
        .send('Target.sendMessageToTarget', { sessionId, message: JSON.stringify({ id, method, params }) })
        .catch(reject)
    })
  const evaluate = async (expression, userGesture = false) => {
    const r = await command('Runtime.evaluate', {
      expression,
      userGesture,
      awaitPromise: true,
      returnByValue: true,
    })
    if (r.exceptionDetails)
      throw new Error(r.exceptionDetails.exception?.description || 'CDP evaluation failed')
    return r.result.value
  }
  const wait = async (expression) => {
    for (let i = 0; i < 100; i++) {
      if (await evaluate('Boolean(' + expression + ')')) return
      await new Promise((r) => setTimeout(r, 50))
    }
    throw new Error(
      'Popup condition not reached ' + expression + ' ' + (await evaluate('document.body?.innerText')),
    )
  }
  const picture = async (name) => {
    await evaluate('document.fonts.ready.then(()=>true)')
    const { data } = await command('Page.captureScreenshot', { format: 'png' })
    writeFileSync(path.join(output, name + '.png'), Buffer.from(data, 'base64'))
  }
  const close = async () => {
    await evaluate('setTimeout(()=>window.close(),0);true').catch(() => {})
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => setTimeout(r, 50))
      if (!(await cdp.send('Target.getTargets')).targetInfos.some((x) => x.targetId === targetId)) break
      if (i === 8) await cdp.send('Target.closeTarget', { targetId }).catch(() => {})
    }
    await cdp.detach().catch(() => {})
  }
  await wait('document.querySelector(".pop-content")')
  return { command, evaluate, wait, picture, close, cdp, targetId }
}
