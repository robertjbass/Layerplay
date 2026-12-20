import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import fs from 'node:fs'
import { RATE, wav } from '../src/audio.ts'

const folder = fs.mkdtempSync(join(tmpdir(), 'layerplay-test-'))
const micFile = join(folder, 'chords.wav')
// A repeating synthetic strum gives a visible transient at every beat.
fs.writeFileSync(
  micFile,
  wav(
    Float32Array.from({ length: RATE * 8 }, (_, i) => {
      const t = i / RATE,
        local = t % 0.625
      const a = Math.floor(t / 0.625) % 2 ? 0.6 : 1
      return (
        a *
        Math.exp(-5 * local) *
        [110, 165, 220, 277, 330].reduce(
          (v, f, k) => v + (local > 0.018 * k ? 0.16 * Math.sin(2 * Math.PI * f * local) : 0),
          0,
        )
      )
    }),
  ),
)
const browser = await chromium.launch({
  channel: 'chrome',
  args: [
    '--use-fake-device-for-media-stream',
    '--use-fake-ui-for-media-stream',
    '--mute-audio',
    '--use-file-for-fake-audio-capture=' + micFile,
  ],
})
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
  page.setDefaultTimeout(8500)
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  await page.addInitScript(() => {
    class LocalSpeech {
      static async available() {
        return 'available'
      }
      start(track) {
        if (!this.processLocally || track.kind !== 'audio') throw Error('Expected local microphone track')
        this.timer = setTimeout(
          () => this.onresult?.({ resultIndex: 0, results: [[{ transcript: 'stop loop' }]] }),
          3800,
        )
      }
      abort() {
        clearTimeout(this.timer)
      }
    }
    LocalSpeech.prototype.processLocally = false
    Object.defineProperty(window, 'SpeechRecognition', { value: LocalSpeech })
  })
  await page.goto(process.env.LOOPER_URL || 'http://127.0.0.1:4173')
  await click('Audio settings')
  await click('Enable voice stop')
  await button('Disable voice stop').waitFor()
  await click('Close')
  await click('Loop setup')
  await click('Preset')
  await click('Disable count-in')
  await click('Close')
  await click('Record track 1')
  await page.getByText('Say “stop loop”').waitFor()
  await button('Stop loop').waitFor()
  await click('Track 1 options')
  await click('Trim loop')
  await page.waitForTimeout(330)
  const handle = page.locator('[aria-label="Start handle"]')
  const box = await handle.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 39, box.y + box.height / 2, { steps: 10 })
  await page.mouse.up()
  await page.getByText('0.63s', { exact: true }).waitFor({ timeout: 2000 })
  await click('Toggle beat snap')
  await click('Start earlier')
  await page.getByText('0.61s', { exact: true }).waitFor({ timeout: 2000 })
  await click('Start later')
  await click('Toggle beat snap')
  await click('End earlier')
  await click('Preview trim')
  await page.waitForTimeout(625)
  await page.screenshot({ path: join(tmpdir(), 'layerplay-grid.png') })
  await click('Apply trim')
  await button('Stop loop').waitFor()
  const downloaded = page.waitForEvent('download')
  await click('Export WAV')
  const bytes = fs.readFileSync(await (await downloaded).path())
  assert.equal(bytes.length, 44 + 2 * 4 * 30000)
  console.log('Verified simulated voice stop, handle drag, fine adjust, beat snap, preview and 4-beat WAV.')
} catch (e) {
  const page = browser.contexts()[0].pages()[0]
  console.log(await page.locator('body').innerText())
  await page.screenshot({ path: join(tmpdir(), 'layerplay-drag-error.png') })
  throw e
} finally {
  await browser.close()
  fs.unlinkSync(micFile)
  fs.rmdirSync(folder)
}
