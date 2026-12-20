import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readWav, frames } from '../src/audio.ts'

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
})
const page = await browser.newPage()
const errors = []
page.on('pageerror', (err) => {
  errors.push(err)
  console.error(err)
})
page.on('console', (msg) => {
  if (msg.type() === 'error') console.error(msg.text())
})
const button = (name) => page.getByRole('button', { name, exact: true })
const click = (name) => button(name).click({ timeout: 3000 })
const until = (name) => button(name).waitFor({ timeout: 15000 })
const snap = (name) =>
  page.screenshot({ path: join(tmpdir(), 'layerplay-' + name + '.png'), fullPage: true })
try {
  await page.goto(process.env.LOOPER_URL || 'http://127.0.0.1:4173')
  await until('Record track 1')
  await snap('wide')
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 844 })
    await snap(String(width))
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  await click('Audio settings')
  await click('Find inputs')
  await until('Find inputs')
  await page.getByText('Checking…').waitFor({ state: 'hidden' })
  await page.waitForTimeout(320)
  await snap('settings')
  await click('Close')
  await click('1 bar')
  await click('Record track 1')
  await until('Stop loop')
  await click('Enable bleed reduction')
  await click('Record track 2')
  await page.getByText('Stay quiet for one pass').waitFor({ timeout: 8000 })
  await until('Stop loop')
  await snap('loop')
  await click('Mute track 1')
  await click('Unmute track 1')
  const download = page.waitForEvent('download', { timeout: 5000 })
  await click('Export WAV')
  const bytes = fs.readFileSync(await (await download).path())
  const data = readWav(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
  assert.equal(data.length, frames(96, 1))
  assert.ok(data.some((x) => Math.abs(x) > 0.001))
  await click('Stop loop')
  await click('Undo last change')
  await until('Add track 2')
  await click('Add track 2')
  await click('Cancel take')
  await click('Clear all tracks')
  await click('Confirm')
  await until('Record track 1')
  assert.equal(errors.length, 0)
  console.log('Passed two recordings, bleed pass, mute, WAV export, stop, undo, cancel and clear.')
} catch (e) {
  console.log(await page.locator('body').innerText())
  await snap('error')
  throw e
} finally {
  await browser.close()
}
