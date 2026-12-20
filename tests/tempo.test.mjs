import test from 'node:test'
import assert from 'node:assert/strict'
import { tapTempo } from '../src/tempo.ts'

test('tap tempo averages four intervals, ignores double taps and resets after a pause', () => {
  let taps = []
  const tap = (time) => {
    const result = tapTempo(taps, time)
    taps = result.taps
    return result.bpm
  }
  assert.equal(tap(0), undefined)
  assert.equal(tap(625), 96)
  assert.equal(tap(675), undefined)
  assert.equal(tap(1250), 96)
  for (const time of [1750, 2250, 2750, 3250]) tap(time)
  assert.equal(tap(3750), 120)
  assert.equal(tap(6000), undefined)
  assert.equal(tap(7110), 60)
  assert.equal(tap(9800), undefined)
  assert.equal(tap(10100), 180)
})
