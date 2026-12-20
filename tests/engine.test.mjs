import test from 'node:test'
import assert from 'node:assert/strict'
import { RATE, guide, frames, mix, cut, subtract, readWav, wav, resample, empty } from '../src/audio.ts'

test('a four-beat count and two bars at 96 BPM have exact positions', () => {
  const plan = guide(96, 2, new Float32Array(), true)
  assert.equal(plan.start, 120000)
  assert.equal(plan.length, 240000)
  assert.equal(plan.learn, false)
  for (let i = 0; i < 4; i++) assert.notEqual(plan.samples[i * 30000 + 1], 0)
  assert.ok(!plan.samples.subarray(plan.start).some(Boolean))
  assert.equal(frames(113, 4), Math.round((48000 * 960) / 113))
})

test('listen pass subtracts captured speaker response without changing the dry take', () => {
  const length = frames(120, 1)
  const backing = Float32Array.from({ length }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 220 * i) / RATE))
  const plan = guide(120, 1, backing, true)
  assert.equal(plan.start, 2 * length)
  assert.deepEqual(plan.samples.slice(length, length * 2), backing)
  const data = new Float32Array(plan.samples.length)
  const lead = 480
  const guitar = Float32Array.from({ length }, (_, i) => 0.2 * Math.sin((2 * Math.PI * 523 * i) / RATE))
  for (let i = 0; i < length; i++) {
    const room = (backing[i - 220] ?? 0) * 0.7 + (backing[i - 630] ?? 0) * 0.25
    data[lead + length + i] = room
    data[lead + 2 * length + i] = room + guitar[i]
  }
  const { raw, clean } = cut(data, plan, lead / RATE)
  assert.ok(clean)
  let before = 0,
    after = 0
  for (let i = 128; i < length - 128; i++) {
    before += (guitar[i] - raw[i]) ** 2
    after += (guitar[i] - clean[i]) ** 2
  }
  assert.ok(after < before * 0.001)
  const tracks = [{ ...empty(), take: { raw, clean } }]
  assert.ok(mix(tracks, false).every((x, i) => x === raw[i]))
  assert.ok(mix(tracks, true).every((x, i) => x === clean[i]))
})

test('silence, unrelated input and truncated recordings do not produce a fake take', () => {
  const plan = guide(120, 1, new Float32Array(), false)
  assert.throws(() => cut(new Float32Array(10), plan, 0), /interrupted/)
  assert.throws(() => cut(plan.samples, plan, 0), /No signal/)
  const signal = Float32Array.from({ length: RATE }, (_, i) => Math.sin((2 * Math.PI * 220 * i) / RATE))
  const other = Float32Array.from({ length: RATE }, (_, i) => Math.sin((2 * Math.PI * 165 * i) / RATE))
  assert.equal(subtract(signal, other), undefined)
  assert.equal(subtract(signal, new Float32Array(RATE)), undefined)
})

test('mute and gain preserve frame count and prevent mix clipping', () => {
  const track = { ...empty(), take: { raw: Float32Array.of(1, 0.5, -1) } }
  assert.deepEqual([...mix([track, track], false)], [1, 0.5, -1])
  assert.deepEqual([...mix([{ ...track, muted: true }], false)], [0, 0, 0])
  assert.deepEqual([...mix([{ ...track, gain: 0.5 }], false)], [0.5, 0.25, -0.5])
})

test('48 kHz WAV roundtrip and capture rate conversion preserve duration', () => {
  const input = Float32Array.of(1, 0.25, -0.3, -1)
  const bytes = wav(input)
  const output = readWav(bytes.buffer)
  assert.ok(output.every((s, i) => Math.abs(s - input[i]) < 0.0001))
  assert.equal(resample(new Float32Array(44100), 44100).length, RATE)
  assert.throws(() => readWav(new ArrayBuffer(36)), /PCM WAV/)
})
