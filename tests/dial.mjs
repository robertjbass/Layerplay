import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
})
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
page.setDefaultTimeout(5500)
const btn = (name) => page.getByRole('button', { name, exact: true })
const tap = (name) => btn(name).click()
const shot = (name) => page.screenshot({ path: join(tmpdir(), 'layerplay-' + name + '.png') })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
try {
  await page.addInitScript(() => {
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    window.opens = 0
    navigator.mediaDevices.getUserMedia = (opts) => {
      window.opens++
      return open(opts)
    }
  })
  await page.goto(process.env.LOOPER_URL || 'http://127.0.0.1:4173')
  await tap('Loop setup')
  await btn('Disable count-in').waitFor()
  await shot('tempo')
  await tap('Preview tempo')
  await btn('Stop tempo preview').waitFor()
  await tap('Increase BPM')
  await page.getByText('97 BPM', { exact: true }).last().waitFor()
  await btn('Preview tempo').waitFor()
  await tap('Decrease BPM')
  assert.equal(await page.evaluate(() => window.opens), 0)
  await tap('Close')
  assert.equal(await btn('Play loop').isDisabled(), true)
  await tap('Record track 1')
  await page.getByText('Count in', { exact: true }).waitFor()
  const count = page.getByTestId('dial-count')
  await count.waitFor()
  await btn('Finish').waitFor()
  const rect = await btn('Finish').boundingBox()
  const points = []
  for (let n = 1; n <= 4; n++) {
    await page.waitForFunction((n) => {
      const el = document.querySelector('[data-testid=dial-count]')
      return el && el.innerText === String(n) && Number(getComputedStyle(el).opacity) > 0.8
    }, n)
    const pos = await count.boundingBox()
    const x = pos.x + pos.width / 2 - rect.x - rect.width / 2,
      y = pos.y + pos.height / 2 - rect.y - rect.height / 2
    points.push([Math.round(x), Math.round(y)])
    if (n === 2) await shot('beat')
    await count.waitFor({ state: 'hidden' })
  }
  assert.ok(points[0][1] < -70 && points[1][0] > 70 && points[2][1] > 70 && points[3][0] < -70)
  await tap('Finish')
  await btn('Stop loop').waitFor()
  await tap('Stop loop')
  assert.equal(await count.count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'Passed four-click preview, tempo change, automatic stop, no mic, silent-mode dial positions and fade',
    points,
  )
} catch (e) {
  console.log(errors, await page.locator('body').innerText())
  await shot('dial-error')
  throw e
} finally {
  await browser.close()
}
