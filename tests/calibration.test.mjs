import test from 'node:test'
import { mismatch } from '../src/routes.ts'
import assert from 'node:assert/strict'
import { RATE, captureRange } from '../src/audio.ts'
import { calibrationClicks, beatSeconds, estimateOffset } from '../src/calibration.ts'

function simulate(offsets, spill = false) {
  const ref = calibrationClicks()
  const pcm = new Float32Array(ref.length + RATE)
  if (spill)
    pcm.set(
      ref.map((v) => v * 0.4),
      Math.round(0.26 * RATE),
    )
  offsets.forEach((ms, i) => {
    if (ms === null) return
    const start = Math.round((0.2 + (4 + i) * beatSeconds + ms / 1000) * RATE)
    for (let k = 0; k < RATE / 4; k++)
      pcm[start + k] += 0.25 * Math.sin((2 * Math.PI * 110 * k) / RATE) * Math.exp(-k / 4000)
  })
  return pcm
}

test('Calibrate late plucks despite click spill, missing notes and outliers', () => {
  const pcm = simulate([175, 180, 410, 190, 180, null, 185, 175], true)
  const { ms, count } = estimateOffset(pcm, 0.2)
  assert.ok(Math.abs(ms - 180) <= 5)
  assert.equal(count, 6)
  const take = captureRange(pcm, 3.4, 4.2, ms)
  assert.ok(take.raw.slice(0, 500).some((v) => v > 0.1))
})
test('Allow early notes and zero offset', () => {
  for (const ms of [-65, 0, 490]) assert.equal(estimateOffset(simulate(Array(8).fill(ms)), 0.2).ms, ms)
})
test('Reject silence, metronome alone and inconsistent playing', () => {
  for (const pcm of [simulate([]), simulate([], true), simulate([50, 160, 250, 100, 310, 410, 60, 195])])
    assert.throws(() => estimateOffset(pcm, 0.2), /Timing unclear/)
})

test('Detect headset mic fallback without inventing missing route information', () => {
  const input = { uid: 'mic', name: 'Phone mic' },
    output = { uid: 'stereo', name: 'Earbuds' }
  const selected = { input, output }
  assert.equal(mismatch(selected, {}), '')
  assert.equal(mismatch(selected, { input, output }), '')
  assert.match(
    mismatch(selected, { input: { uid: 'hfp', name: 'Earbud mic' } }),
    /Earbud mic instead of Phone mic/,
  )
  assert.match(
    mismatch(selected, { output: { uid: 'speaker', name: 'Speaker' } }),
    /Speaker instead of Earbuds/,
  )
})
