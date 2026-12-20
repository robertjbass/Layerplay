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
  await click('Restore full loop')
  const handle = page.locator('[aria-label="Start handle"]')
  const box = await handle.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 39, box.y + box.height / 2, { steps: 10 })
  await page.mouse.up()
  await page.getByText('0.63s', { exact: true }).waitFor({ timeout: 2000 })
  await click('Snap Fine')
  await click('Start earlier')
  await page.getByText('0.61s', { exact: true }).waitFor({ timeout: 2000 })
  await click('Start later')
  await click('Snap Beat')
  for (let i = 0; i < 3; i++) await click('End earlier')
  await click('Focus End')
  await click('Zoom in')
  await click('Zoom in')
  await click('Zoom in')
  await page.getByText('8×').waitFor()
  await click('Snap Fine')
  await page.getByText('Fine · 1 ms').waitFor()
  await click('End earlier')
  await page.getByText('3.124s').waitFor()
  await click('End later')
  await page.screenshot({ path: join(tmpdir(), 'layerplay-zoom.png') })
  await click('Preview loop join')
  await button('Pause preview').waitFor()
  await page.waitForTimeout(320)
  await page.screenshot({ path: join(tmpdir(), 'layerplay-join.png') })
  await click('Stop preview')
  const end = page.locator('[aria-label="End handle"]')
  const position = await end.boundingBox()
  const touch = await page.context().newCDPSession(page)
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true })
  const move = (type, dx) =>
    touch.send('Input.dispatchTouchEvent', {
      type,
      touchPoints:
        type === 'touchEnd'
          ? []
          : [{ x: position.x + position.width / 2 + dx, y: position.y + position.height / 2 }],
    })
  await move('touchStart', 0)
  await move('touchMove', -28)
  await page.waitForTimeout(160)
  const drag = (await end.boundingBox()).x
  assert.ok(drag < position.x - 20, 'Handle should move during drag')
  await move('touchMove', -26)
  await move('touchEnd', 0)
  await page.waitForTimeout(120)
  assert.ok(Math.abs((await end.boundingBox()).x - drag) < 0.1, 'Finger lift should not move handle')
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: false })
  await click('Snap Beat')
  await click('End later')
  await page.getByText('3.125s').waitFor()
  await click('Zoom in')
  await click('Zoom in')
  await page.getByText('32×').waitFor()
  await click('Focus Start')
  await handle.waitFor()
  const wave = await page.locator('[aria-label="Waveform"]').boundingBox()
  const x = wave.x + wave.width * 0.7,
    y = wave.y + wave.height * 0.6
  const atStart = (await handle.boundingBox()).x
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 45, y, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(140)
  assert.ok(
    Math.abs((await handle.boundingBox()).x - atStart - 45) < 1,
    'Pan waveform without shifting trim point',
  )
  await page.getByText('0.625s', { exact: true }).waitFor()
  await click('Fit waveform')
  await click('Snap Note')
  await page.getByText('Snap to detected note starts').waitFor()
  await click('Snap Beat')
  const scrub = await page.getByTestId('trim-scrub').boundingBox()
  const startX = scrub.x + scrub.width * 0.15
  await page.mouse.move(startX, scrub.y + 18)
  await page.mouse.down()
  await page.mouse.move(scrub.x + scrub.width * 0.66, scrub.y + 18, { steps: 7 })
  await page.mouse.up()
  const readTime = () =>
    page.getByTestId('trim-scrub').evaluate((node) => parseFloat(node.previousElementSibling.innerText))
  await button('Preview trim').waitFor()
  const cursor = await readTime()
  assert.ok(cursor > 1.5 && cursor < 1.8, 'scrub parks the selected position, got ' + cursor)
  await page.waitForTimeout(180)
  assert.equal(await readTime(), cursor)
  await click('Preview trim')
  await button('Pause preview').waitFor()
  await page.waitForTimeout(140)
  await click('Pause preview')
  const paused = await readTime()
  assert.ok(paused > cursor && paused < 2.5)
  await page.waitForTimeout(150)
  assert.equal(await readTime(), paused)
  await click('Preview trim')
  await page.waitForTimeout(90)
  assert.ok((await readTime()) > paused)
  const targetWave = await page.locator('[aria-label="Waveform"]').boundingBox()
  await page.mouse.click(targetWave.x + targetWave.width * 0.32, targetWave.y + 30)
  await button('Preview trim').waitFor()
  const tapped = await readTime()
  await page.waitForTimeout(120)
  assert.equal(await readTime(), tapped)
  assert.ok(tapped > 0 && tapped < cursor)
  await click('Stop preview')
  assert.equal(await readTime(), 0)
  await click('Preview trim')
  await page.waitForTimeout(625)
  await page.screenshot({ path: join(tmpdir(), 'layerplay-grid.png') })
  await click('Apply trim')
  await button('Stop loop').waitFor()
  const downloaded = page.waitForEvent('download')
  await click('Export WAV')
  const bytes = fs.readFileSync(await (await downloaded).path())
  assert.equal(bytes.length, 44 + 2 * 4 * 30000)
  console.log(
    'Verified simulated voice stop, finger lift, 32x zoom, 1ms nudge, beat and note options, join playback and 4-beat WAV.',
  )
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
