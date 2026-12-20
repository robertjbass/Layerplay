import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RATE, wav } from '../src/audio.ts'

const dir = fs.mkdtempSync(join(tmpdir(), 'lp-freeform-'))
const sound = join(dir, 'guitar.wav')
fs.writeFileSync(
  sound,
  wav(
    Float32Array.from({ length: RATE * 12 }, (_, i) => {
      const f = i / RATE
      return (
        Math.exp(-5 * (f % 0.63)) *
        (0.23 * Math.sin(220 * f * Math.PI * 2) + 0.1 * Math.sin(333 * f * Math.PI * 2))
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
    '--use-file-for-fake-audio-capture=' + sound,
  ],
})
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
page.setDefaultTimeout(5500)
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
const btn = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => btn(name).click()
const visible = (name) => btn(name).waitFor()
const shot = (name) => page.screenshot({ path: join(tmpdir(), 'layerplay-' + name + '.png') })
const exportFrames = async () => {
  const download = page.waitForEvent('download')
  await click('Export WAV')
  return (fs.statSync(await (await download).path()).size - 44) / 2
}
try {
  await page.addInitScript(() => {
    window.openCount = 0
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = (opts) => {
      window.openCount++
      return open(opts)
    }
  })
  await page.goto(process.env.LOOPER_URL || 'http://127.0.0.1:4173')
  await visible('Record track 1')
  assert.equal(await btn('Preset').count(), 0)
  const location = async (name) => {
    const { x, y, width, height } = await btn(name).boundingBox()
    return [x + width / 2, y + height / 2]
  }
  const anchor = await location('Record track 1')
  await shot('freeform')
  await click('Loop setup')
  await click('Disable count-in')
  await click('Close')
  await click('Record track 1')
  await visible('Finish')
  assert.deepEqual(await location('Finish'), anchor)
  await page.waitForTimeout(3150)
  assert.ok(await btn('Finish').isVisible())
  await click('Finish')
  await visible('Record new layer')
  assert.deepEqual(await location('Record new layer'), anchor)
  const n = await exportFrames()
  assert.ok(n > RATE * 2.5 && n < RATE * 4.8)
  assert.equal(await btn('Select track 2').count(), 0)
  await click('Record new layer')
  await page.getByText('Recording layer 2').waitFor({ timeout: 1800 })
  await page.waitForTimeout(900)
  await click('Finish')
  await visible('Mute track 2')
  await visible('Record new layer')
  await shot('performance')
  assert.equal(await exportFrames(), n)
  await click('Track 1 options')
  await click('Trim loop')
  await page.getByText('Fine · 10 ms').waitFor()
  await click('Close')
  await click('Clear all tracks')
  await click('Confirm')
  await click('Loop setup')
  await visible('Layer immediately')
  await shot('setup')
  await click('Layer immediately')
  await click('Metronome Audio')
  await click('Enable count-in')
  await click('Close')
  const before = await page.evaluate(() => window.openCount)
  await click('Record track 1')
  await page.getByText('Count in', { exact: true }).waitFor()
  await visible('Finish')
  await page.waitForTimeout(1310)
  await click('Finish')
  await page.getByText('Recording layer 2').waitFor({ timeout: 1500 })
  assert.equal(await page.evaluate(() => window.openCount), before + 1)
  await page.waitForTimeout(1800)
  assert.deepEqual(await location('Finish'), anchor)
  await shot('layering')
  await click('Finish')
  await visible('Record new layer')
  await visible('Mute track 2')
  const n2 = await exportFrames()
  assert.ok(n2 > RATE && n2 < 2.3 * RATE)
  await click('Undo last change')
  await visible('Mute track 1')
  assert.equal(await btn('Mute track 2').count(), 0)
  await click('Record new layer')
  await page.getByText('Recording layer 2').waitFor({ timeout: 1800 })
  await click('Cancel take')
  await visible('Mute track 1')
  assert.deepEqual(errors, [])
  console.log(
    'Freeform passed both paths, first-take duration, optional metronome and count-in, continuous mic, layered export, undo and cancel.',
  )
} catch (e) {
  console.error(errors, await page.locator('body').innerText())
  await shot('freeform-error')
  throw e
} finally {
  await browser.close()
  fs.unlinkSync(sound)
  fs.rmdirSync(dir)
}
