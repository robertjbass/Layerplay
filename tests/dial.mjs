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
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.signal = this.buffer.getChannelData(0).some((v) => v !== 0)
      window.guide = { loop: this.loop, duration: this.buffer.duration, signal: window.signal }
      window.resumePosition = args[1]
      return start.apply(this, args)
    }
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
  const bpm = page.getByLabel('Tempo in BPM', { exact: true })
  await bpm.fill('144')
  await bpm.press('Enter')
  assert.equal(await bpm.inputValue(), '144')
  await bpm.fill('999')
  await bpm.press('Enter')
  assert.equal(await bpm.inputValue(), '144')
  await tap('Tap tempo')
  await page.waitForTimeout(740)
  await tap('Tap tempo')
  assert.ok(Number(await bpm.inputValue()) < 100)
  await bpm.fill('96')
  await bpm.press('Enter')
  await tap('Preview tempo')
  await btn('Stop tempo preview').waitFor()
  await tap('Increase BPM')
  assert.equal(await bpm.inputValue(), '97')
  await btn('Preview tempo').waitFor()
  await tap('Decrease BPM')
  assert.equal(await page.evaluate(() => window.opens), 0)
  await tap('Close')
  await tap('Metronome Visual, switch to Audio')
  await tap('Metronome Audio, switch to Off')
  assert.equal(await btn('Play loop').isDisabled(), true)
  await tap('Metronome Off, switch to Visual')
  await btn('Turn count-in off').waitFor()
  assert.equal(await btn('Play loop').isDisabled(), false)
  await page.evaluate(() => {
    window.guide = null
  })
  await tap('Record track 1')
  await page.getByText('Count in', { exact: true }).waitFor()
  const count = page.getByTestId('dial-count')
  await count.waitFor()
  assert.deepEqual(await page.evaluate(() => window.guide), { loop: false, duration: 2.5, signal: true })
  await btn('Finish').waitFor()
  assert.equal(await btn('Metronome Visual, switch to Audio').isDisabled(), true)
  const rect = await btn('Finish').boundingBox()
  const points = []
  for (let n = 1; n <= 4; n++) {
    await page.waitForFunction((n) => {
      const el = document.querySelector('[data-testid=dial-count]')
      return el && el.innerText === String(n) && Number(getComputedStyle(el).opacity) > 0.8
    }, n)
    const pos = await count.boundingBox()
    assert.ok(pos.width > 34)
    const x = pos.x + pos.width / 2 - rect.x - rect.width / 2,
      y = pos.y + pos.height / 2 - rect.y - rect.height / 2
    points.push([Math.round(x), Math.round(y)])
    if (n === 2) await shot('beat')
    await page.waitForFunction(
      (n) => document.querySelector('[data-testid=dial-count]')?.innerText !== String(n),
      n,
    )
  }
  assert.ok(points[0][1] < -70 && points[1][0] > 70 && points[2][1] > 70 && points[3][0] < -70)
  await tap('Finish')
  await btn('Stop loop').waitFor()
  await tap('Stop loop')
  assert.equal(await count.count(), 0)
  await tap('Clear all tracks')
  await tap('Confirm')
  await tap('Loop setup')
  await tap('Preset')
  await tap('4 bars')
  await tap('Metronome Visual')
  await tap('Close')
  await tap('Play loop')
  const pulse = page.getByTestId('beat-pulse')
  await pulse.waitFor()
  assert.equal(await page.evaluate(() => window.signal), false)
  // The outer hand is still on its first turn when the inner count repeats.
  for (const n of [1, 2, 3, 4, 1, 2]) {
    await page.waitForFunction((n) => {
      const label = document.querySelector('[data-testid=dial-count]')
      return label && label.innerText === String(n)
    }, n)
    if (n === 1) await shot('four-bars')
    await page.waitForFunction(
      (n) => document.querySelector('[data-testid=dial-count]')?.innerText !== String(n),
      n,
    )
  }
  await tap('Stop loop')
  await tap('Loop setup')
  await tap('2 bars')
  await tap('Metronome Audio')
  await tap('Beat sound Bass')
  await tap('Bass note C♯')
  await tap('Bass note A')
  await shot('bass')
  assert.equal(await btn('Enable playback click').count(), 0)
  await tap('Disable count-in')
  await tap('Close')
  await tap('Record track 1')
  await btn('Finish').waitFor()
  await pulse.waitFor()
  assert.equal(await page.evaluate(() => window.signal), true)
  await btn('Stop loop').waitFor({ timeout: 9000 })
  await page.waitForTimeout(550)
  assert.equal(await pulse.count(), 0)
  await tap('Pause loop')
  await btn('Resume loop').waitFor()
  await shot('paused')
  await tap('Resume loop')
  await page.waitForFunction(() => window.resumePosition > 0.3)
  await tap('Mute track 1')
  await page.waitForFunction(() => window.signal === false)
  await tap('Metronome Audio, switch to Off')
  await tap('Metronome Off, switch to Visual')
  await tap('Metronome Visual, switch to Audio')
  assert.equal(await page.evaluate(() => window.signal), false)
  await tap('Pause loop')
  await tap('Stop loop')
  await tap('Play loop')
  await page.waitForFunction(() => window.resumePosition === 0 && !window.signal)
  await tap('Stop loop')
  assert.equal(await pulse.count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'Passed preview, four-bar pulse, recording-only click, pause/resume and stop resets position',
    points,
  )
} catch (e) {
  console.log(errors, await page.locator('body').innerText())
  await shot('dial-error')
  throw e
} finally {
  await browser.close()
}
