import fs from 'node:fs'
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
      // A physical microphone delivers samples throughout the quiet count.
      // Keep this synthetic stream connected even between oscillator bursts.
      const room = this.createConstantSource()
      room.offset.value = 0.000001
      room.connect(instrument)
      room.start()
      return instrument
    }
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (when, ...args) {
      const result = start.call(this, when, ...args)
      const counted = window.recordPhrase && this.buffer.duration === 2.5
      if (instrument && (counted || this.buffer.duration > 10)) {
        const beat = counted ? 0.625 : 0.8
        for (let i = 4; i < (counted ? 6 : 12); i++) {
          const at = when + i * beat + 0.175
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
  // Play the first note 175 ms after the count, simulating delayed earbuds.
  // Confirm a real exported take starts on the note, then restore and repair it.
  await click('Close')
  await page.evaluate(() => {
    window.recordPhrase = true
  })
  await click('Record track 1')
  await btn('Finish').waitFor()
  await page.waitForTimeout(1175)
  await click('Finish')
  await btn('Pause loop').waitFor()
  await page.evaluate(() => {
    window.recordPhrase = false
  })
  const exportTake = async () => {
    const download = page.waitForEvent('download')
    await click('Export WAV')
    const bytes = fs.readFileSync(await (await download).path())
    const samples = new Int16Array(bytes.buffer, bytes.byteOffset + 44, (bytes.length - 44) / 2)
    return { firstMs: samples.findIndex((v) => Math.abs(v) > 300) / 48, frames: samples.length }
  }
  const aligned = await exportTake()
  assert.ok(aligned.firstMs >= 0 && aligned.firstMs < 15, JSON.stringify(aligned))
  const edit = async () => {
    await click('Track 1 options')
    await click('Trim loop')
  }
  await edit()
  await click('Restore full loop')
  await click('Apply trim')
  const full = await exportTake()
  assert.ok(Math.abs(full.firstMs - 175) < 10, JSON.stringify(full))
  assert.equal(full.frames - aligned.frames, parseInt(setting) * 48)
  await edit()
  await click('Start at first note')
  await click('Preview loop join')
  await click('Stop preview')
  await click('Apply trim')
  const repaired = await exportTake()
  assert.ok(repaired.firstMs >= 0 && repaired.firstMs < 6, JSON.stringify(repaired))
  console.log(
    'First note in ms after calibration, restoration and repair',
    aligned.firstMs,
    full.firstMs,
    repaired.firstMs,
  )
  await click('Stop loop')
  await click('Audio settings')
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
