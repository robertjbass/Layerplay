import test from 'node:test'
import assert from 'node:assert/strict'
import { moveEdge, noteStarts, windowAt } from '../src/trim.ts'
import { RATE } from '../src/audio.ts'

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
