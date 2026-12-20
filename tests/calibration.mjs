import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
})
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.setDefaultTimeout(4500)
const btn = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => btn(name).click()
try {
  await page.addInitScript(() => {
    // Inject plucks on the AudioContext clock. The actual click, capture
    // worklet, device selection, timeline and calibration UI all run normally.
    let instrument
    AudioContext.prototype.createMediaStreamSource = function () {
      instrument = this.createGain()
      return instrument
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (when, ...args) {
      const result = start.call(this, when, ...args)
      if (instrument && this.buffer.duration > 10) {
        for (let i = 4; i < 12; i++) {
          const at = when + i * 0.8 + 0.175
          const osc = this.context.createOscillator()
          osc.frequency.value = 110
          const amp = this.context.createGain()
          amp.gain.setValueAtTime(0.25, at)
          amp.gain.exponentialRampToValueAtTime(0.001, at + 0.15)
          osc.connect(amp).connect(instrument)
          osc.start(at)
          osc.stop(at + 0.16)
        }
      }
      return result
    }
  })
  await page.goto(process.env.LOOPER_URL || 'http://127.0.0.1:4173')
  await click('Audio settings')
  await click('Find inputs')
  await click('Record from Fake Audio Input 1')
  await click('Play through Fake Audio Output 1')
  await page.getByText('Last detected · Fake Audio Output 1').waitFor()
  await click('Start calibration')
  await page.getByText('Listen · 2 / 4').waitFor()
  await click('Cancel calibration')
  await click('Start calibration')
  await page.getByText('Play · 1 / 8').waitFor()
  await btn('Apply suggested offset').waitFor({ timeout: 9500 })
  const applied = await btn('Apply suggested offset').innerText()
  assert.match(applied, /Apply 1(70|75|80) ms/)
  await btn('Apply suggested offset').scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(tmpdir(), 'layerplay-calibration.png') })
  await click('Apply suggested offset')
  const setting = applied.replace('Apply ', '')
  await page.getByText(setting, { exact: true }).waitFor()
  await click('Play through System default')
  await page.getByText('0 ms', { exact: true }).waitFor()
  await click('Play through Fake Audio Output 1')
  await page.getByText(setting, { exact: true }).waitFor()
  await click('Reset offset')
  await page.getByText('0 ms', { exact: true }).waitFor()
  await click('Close')
  assert.deepEqual(errors, [])
  console.log(
    'Verified device selection, cancellation, calibration at ' +
      setting +
      ', apply, per-route recall and reset.',
  )
} catch (e) {
  console.error(await page.locator('body').innerText())
  throw e
} finally {
  await browser.close()
}
