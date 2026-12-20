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
  assert.equal(await button('Select track 2').count(), 0)
  await click('Metronome Visual')
  await click('Play loop')
  await until('Stop loop')
  await click('Stop loop')
  await click('Metronome Audio')
  await click('Record track 1')
  await page.getByText('Count in', { exact: true }).nth(1).waitFor({ timeout: 4000 })
  await snap('count')
  await until('Stop loop')
  await click('Metronome Visual')
  await click('Disable count-in')
  await click('Add track')
  await click('Enable bleed reduction')
  await click('Record track 2')
  await page.getByText('Stay quiet for one pass').waitFor({ timeout: 8000 })
  await page.getByText('Play now').waitFor({ timeout: 5000 })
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
  await until('Record track 2')
  await click('Metronome Off')
  await click('Disable bleed reduction')
  await click('Record track 2')
  await page.getByText('Play now').waitFor({ timeout: 2000 })
  await click('Cancel take')
  await click('Remove track 2')
  for (let i = 2; i <= 5; i++) {
    await click('Add track')
    await until('Record track ' + i)
  }
  await click('Clear all tracks')
  await click('Confirm')
  await until('Record track 1')
  assert.equal(await button('Select track 2').count(), 0)
  await click('Record track 1')
  await page.getByText('Play now').waitFor({ timeout: 2000 })
  await page.waitForTimeout(810)
  await click('Finish')
  await until('Stop loop')
  await click('Trim track 1')
  await click('Restore full loop')
  await click('End earlier')
  await click('Preview trim')
  await until('Stop preview')
  await page.waitForTimeout(430)
  await snap('trim')
  await click('Stop preview')
  await click('Apply trim')
  await until('Stop loop')
  const exported = page.waitForEvent('download', { timeout: 5000 })
  await click('Export WAV')
  const trimmed = fs.readFileSync(await (await exported).path())
  assert.equal(trimmed.length, 44 + 2 * 90000)
  await click('Undo last change')
  await click('Stop loop')
  assert.equal(errors.length, 0)
  console.log('Passed two recordings, bleed pass, mute, WAV export, stop, undo, cancel and clear.')
} catch (e) {
  console.log(await page.locator('body').innerText())
  await snap('error')
  throw e
} finally {
  await browser.close()
}
