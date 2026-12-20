import test from 'node:test'
import assert from 'node:assert/strict'
import { countedTake, firstNoteStart, moveEdge, noteStarts, windowAt } from '../src/trim.ts'
import { RATE, empty, frames, loopRegion, placeTake, sourceLength, trimLoop } from '../src/audio.ts'

test('Snap to actual attacks, not sustain or silence', () => {
  const notes = [4800, 36000, 66000]
  const samples = new Float32Array(RATE * 2)
  for (const at of notes)
    for (let i = 0; i < 22000; i++) samples[at + i] = Math.cos(i * 0.04) * Math.exp(-i / 12000) * 0.5
  const hits = noteStarts(samples)
  assert.deepEqual(hits, notes)
  assert.deepEqual(noteStarts(new Float32Array(RATE)), [])
  const range = { from: 0, to: samples.length }
  assert.equal(moveEdge(range, 'from', 35120, samples.length, 30000, 'Note', hits).from, 36000)
  assert.equal(moveEdge(range, 'to', 0, samples.length, 30000, 'Note', hits, -1).to, 66000)
})
test('Beat nudges use the next real grid point even after a freeform finish', () => {
  const total = 2.88 * RATE
  const d = { from: 15300, to: total }
  assert.equal(moveEdge(d, 'to', 0, total, 30000, 'Beat', [], -1).to, 120000)
  assert.equal(moveEdge(d, 'from', 0, total, 30000, 'Beat', [], 1).from, 30000)
  assert.equal(moveEdge(d, 'to', 18000, total, 30000, 'Beat', []).to, 30000)
  assert.equal(moveEdge(d, 'from', 15348, total, 30000, 'Fine', []).from, 15348)
})
test('Zoom and pan preserve the requested scale at both boundaries', () => {
  assert.deepEqual(windowAt(RATE, 8, 0), { from: 0, to: 6000 })
  assert.deepEqual(windowAt(RATE, 8, RATE), { from: 42000, to: 48000 })
  assert.deepEqual(windowAt(RATE, 1, 0), { from: 0, to: 48000 })
  assert.deepEqual(windowAt(RATE, 32, 12000), { from: 11250, to: 12750 })
})

function delayedPhrase(delay, duration, bpm = 96) {
  const start = Math.round((RATE * 240) / bpm)
  const pcm = new Float32Array(start + delay + duration + RATE)
  for (let at = start + delay; at < start + delay + duration; at += Math.round((RATE * 60) / bpm)) {
    for (let i = 0; i < RATE / 6; i++) pcm[at + i] = 0.45 * Math.cos(i * 0.04) * Math.exp(-i / 4000)
  }
  return { pcm, start: start / RATE, finish: (start + delay + duration) / RATE }
}

test('a counted first phrase starts on the delayed strum and loops without adding the delay to its tail', () => {
  for (const [ms, bpm] of [
    [175, 96],
    [90, 120],
    [230, 113],
    [40, 180],
  ]) {
    const duration = frames(bpm, 2)
    const delay = (RATE * ms) / 1000
    const { pcm, start, finish } = delayedPhrase(delay, duration, bpm)
    for (const offset of [0, ms]) {
      const take = countedTake(pcm, start, finish, bpm, offset)
      assert.equal(take.raw.length, duration)
      assert.ok(take.raw.subarray(0, RATE * 0.005).some((v) => Math.abs(v) > 0.1))
      assert.equal(take.source.raw.length, duration + delay)
      const tracks = [{ ...empty(), take }]
      assert.equal(sourceLength(tracks, 0), duration + delay)
      const full = trimLoop(tracks, { from: 0, to: duration + delay })[0].take
      assert.equal(
        full.raw.findIndex((v) => v !== 0),
        delay,
      )
      const region = loopRegion(tracks, 0)
      const next = placeTake({ raw: take.raw }, region, duration + delay)
      assert.equal(next.raw.length, duration)
      assert.equal(next.from, take.from)
    }
  }
})

test('counted first phrase leaves deliberate rests, uncertain endings and short noise alone', () => {
  const duration = frames(96, 2)
  for (const [delay, n] of [
    [0, duration],
    [30000, duration],
    [8400, duration - 8400],
    [8400, duration + 7000],
  ]) {
    const { pcm, start, finish } = delayedPhrase(delay, n)
    const take = countedTake(pcm, start, finish, 96, 0)
    assert.equal(take.raw.length, n + delay)
    assert.equal(take.from, undefined)
  }
  const noise = new Float32Array(duration)
  noise[8400] = 0.8
  assert.equal(firstNoteStart(noise, 96), undefined)
  assert.equal(firstNoteStart(noise.fill(0.04), 96), undefined)
})
