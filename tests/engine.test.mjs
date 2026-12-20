import test from 'node:test'
import assert from 'node:assert/strict'
import {
  RATE,
  guide,
  guideClock,
  monitor,
  frames,
  mix,
  cut,
  subtract,
  readWav,
  wav,
  resample,
  empty,
} from '../src/audio.ts'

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
  assert.deepEqual(plan.samples.slice(0, length), backing)
  const data = new Float32Array(plan.samples.length)
  const lead = 480
  const guitar = Float32Array.from({ length }, (_, i) => 0.2 * Math.sin((2 * Math.PI * 523 * i) / RATE))
  for (let i = 0; i < length; i++) {
    const room = (backing[i - 220] ?? 0) * 0.7 + (backing[i - 630] ?? 0) * 0.25
    data[lead + i] = room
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

test('all modes count in audibly and only Audio continues clicking during recording', () => {
  for (const mode of ['Off', 'Visual', 'Audio']) {
    for (const count of [true, false]) {
      const plan = guide(97, 2, new Float32Array(), false, mode, count)
      assert.equal(plan.start, count ? frames(97, 1) : 0)
      if (count) {
        for (let i = 0; i < 4; i++) {
          const clock = guideClock(plan, Math.ceil((plan.count * i) / 4), 2)
          assert.equal(clock.phase, 'Count in')
          assert.equal(clock.beat, i + 1)
        }
        assert.deepEqual(plan.samples.subarray(0, plan.count), monitor(new Float32Array(), 97, 1, 'Audio'))
      }
      assert.equal(guideClock(plan, plan.start, 2).phase, 'Recording')
      assert.equal(guideClock(plan, plan.start, 2).beat, 1)
      assert.equal(plan.samples.subarray(plan.start).some(Boolean), mode === 'Audio')
    }
  }
})

test('audio click is on every beat, accents each bar and leaves the source unchanged', () => {
  const backing = new Float32Array(frames(119, 4))
  const clicked = monitor(backing, 119, 4, 'Audio')
  for (let i = 0; i < 16; i++) {
    const at = Math.round((i * backing.length) / 16)
    assert.equal(clicked[at + 1], clicked[i % 4 === 0 ? 1 : Math.round(backing.length / 16) + 1])
    assert.notEqual(clicked[at + 1], 0)
  }
  assert.notEqual(clicked[1], clicked[Math.round(backing.length / 16) + 1])
  assert.ok(!backing.some(Boolean))
})

test('no count-in preserves the first beat when mic capture starts slightly late', () => {
  const plan = guide(120, 1, new Float32Array(), false, 'Off', false)
  const input = new Float32Array(plan.length)
  input[100] = 0.75
  const take = cut(input, plan, -0.01)
  assert.equal(take.raw[580], 0.75)
  assert.equal(take.raw.length, plan.length)
})

test('loop trim keeps originals, aligns new layers and makes the guide and export match', async () => {
  const { trimLoop, placeTake, loopRegion } = await import('../src/audio.ts')
  const full = frames(120, 2),
    region = { from: 24000, to: 96000 }
  const raw = Float32Array.from({ length: full }, (_, i) => Math.sin(i / 200) * 0.2)
  const clean = Float32Array.from(raw, (x) => x / 2)
  const original = [{ ...empty(), take: { raw, clean } }]
  const trimmed = trimLoop(original, region)
  assert.equal(trimmed[0].take.raw.length, 72000)
  assert.equal(trimmed[0].take.clean[200], clean[24200])
  assert.equal(trimmed[0].take.raw[0], 0)
  assert.equal(trimmed[0].take.raw.at(-1), 0)
  const part = new Float32Array(72000)
  part[9000] = 0.5
  trimmed.push({ ...empty(), take: placeTake({ raw: part }, region, full) })
  assert.deepEqual(loopRegion(trimmed, full), region)
  const plan = guide(120, 2, mix(trimmed, true), true, 'Audio')
  assert.equal(plan.length, 72000)
  assert.equal(plan.beats, 3)
  assert.equal(plan.start, 72000 + 96000)
  assert.equal(readWav(wav(mix(trimmed, true)).buffer).length, 72000)
  const restored = trimLoop(trimmed, { from: 0, to: full })
  assert.equal(restored[0].take.raw, raw)
  assert.equal(restored[1].take.raw[33000], 0.5)
  assert.equal(restored[1].take.raw[9000], 0)
  assert.throws(() => trimLoop(trimmed, { from: 5, to: 4 }), /Invalid/)
})
test('finishing early makes the first loop shorter and pads subsequent overdubs', async () => {
  const { placeTake } = await import('../src/audio.ts')
  const raw = Float32Array.from({ length: 24000 }, () => 0.1)
  const first = placeTake({ raw }, { from: 0, to: 24000 }, 96000)
  assert.equal(first.raw.length, 24000)
  const other = placeTake({ raw }, { from: 0, to: 96000 }, 96000)
  assert.equal(other.raw.length, 96000)
  assert.equal(other.raw[24100], 0)
})

test('voice stop refuses remote recognition and only finishes on its keyword', async () => {
  const { voiceAvailable, listenForStop } = await import('../src/voice.web.ts')
  let instance,
    finished = 0,
    failed = 0
  class Stub {
    static async available(opts) {
      assert.equal(opts.processLocally, true)
      return 'available'
    }
    start(track) {
      this.track = track
      instance = this
    }
    abort() {
      this.aborted = true
    }
  }
  globalThis.SpeechRecognition = Stub
  try {
    assert.equal(await voiceAvailable(), false)
    Stub.prototype.processLocally = false
    assert.equal(await voiceAvailable(), true)
    const mic = {}
    const close = listenForStop(
      mic,
      () => finished++,
      () => failed++,
    )
    assert.equal(instance.track, mic)
    assert.equal(instance.processLocally, true)
    instance.onresult({ resultIndex: 0, results: [[{ transcript: 'Stop looping' }]] })
    assert.equal(finished, 0)
    instance.onresult({ resultIndex: 0, results: [[{ transcript: 'Stop loop.' }]] })
    assert.equal(finished, 1)
    assert.ok(instance.aborted)
    assert.equal(failed, 0)
    close()
  } finally {
    delete globalThis.SpeechRecognition
  }
})

test('freeform keeps exact non-grid length and places layers relative to the playback head', async () => {
  const { captureRange, layerTake, sourceLength, layerIndex, trimLoop } = await import('../src/audio.ts')
  const pcm = new Float32Array(180000)
  pcm[48000 + 900] = 0.6
  const take = captureRange(pcm, 1, 1 + 83127 / RATE, 0)
  assert.equal(take.raw.length, 83127)
  const tracks = [{ ...empty(), take }]
  assert.equal(layerIndex(tracks, 0), 1)
  assert.equal(layerIndex([...tracks, empty()], 0), 1)
  const r = { from: 121, to: 70000 }
  const length = r.to - r.from
  assert.equal(sourceLength(trimLoop(tracks, r), 100), 83127)
  const raw = new Float32Array(length + 1000)
  raw[100] = 0.25
  raw[length + 100] = 0.25
  raw[900] = 0.2
  const layered = layerTake({ raw }, -500 / RATE, r, 83127)
  assert.equal(layered.raw.length, length)
  assert.equal(layered.raw[length - 400], 0.5)
  assert.equal(layered.raw[400], raw[900])
  assert.equal(layered.source.raw[400 + r.from], raw[900])
  assert.ok(take.raw[900] > 0.5)
})

test('the input trace follows actual peaks, handles PCM16 and returns to silence', async () => {
  const { peakMeter } = await import('../src/audio.ts')
  const meter = peakMeter()
  assert.equal(meter.level(), 0)
  meter.feed(Int16Array.of(0, -16384, 20))
  meter.feed(Int16Array.of(0, 30))
  assert.equal(meter.level(), 0.5)
  meter.feed(Float32Array.of(-0.75, 0.3))
  assert.equal(meter.level(), 0.75)
  meter.feed(new Float32Array(480))
  assert.equal(meter.level(), 0)
})

test('a 30.21 second take wraps its last 210 ms under the opening of exactly twelve bars', async () => {
  const { trimLoop, loopRegion, placeTake } = await import('../src/audio.ts')
  const { smoothBar } = await import('../src/trim.ts')
  const end = RATE * 30,
    full = end + 10080
  const original = { from: 0, to: full }
  const smooth = smoothBar(original, 96)
  assert.deepEqual(smooth, { from: 0, to: end, overlap: 10080 })
  const raw = new Float32Array(full)
  raw.fill(0.25, 0, 12000)
  raw.fill(0.5, end - 150)
  const tracks = [{ ...empty(), take: { raw, clean: raw.map((v) => v / 2) } }]
  const result = trimLoop(tracks, smooth)
  const out = result[0].take.raw
  assert.equal(out.length, end)
  assert.equal(out.at(-1), out[0])
  assert.ok(out[200] > 0.7 && out[8000] < 0.5)
  assert.equal(out[10079], 0.25)
  assert.equal(result[0].take.clean[1], out[1] / 2)
  assert.equal(readWav(wav(mix(result, false)).buffer).length, end)
  assert.equal(trimLoop(result, original)[0].take.raw, raw)
  assert.deepEqual(
    loopRegion([{ ...empty(), take: placeTake({ raw: new Float32Array(end) }, smooth, full) }], full),
    smooth,
  )
  assert.equal(smoothBar({ from: 0, to: end }, 96), undefined)
  assert.equal(smoothBar({ from: 0, to: end - 1 }, 96), undefined)
  assert.equal(smoothBar({ from: 0, to: end + RATE }, 96), undefined)
  assert.throws(() => trimLoop(tracks, { ...smooth, overlap: 10081 }), /Invalid/)
})

test('bass gives a pitched quarter note with downbeat emphasis only in the guide', async () => {
  const { bassNotes } = await import('../src/audio.ts')
  const length = frames(120, 2)
  const original = new Float32Array(length)
  const beat = RATE / 2
  const bass = monitor(original, 120, 2, 'Audio', 'A')
  assert.ok(original.every((x) => x === 0))
  assert.equal(bass.length, length)
  assert.deepEqual(bass.slice(0, beat), bass.slice(4 * beat, 5 * beat))
  assert.ok(Math.abs(bass[500]) > Math.abs(bass[beat + 500]))
  for (let i = 0; i < 8; i++) {
    assert.ok(bass.subarray(i * beat + 4000, i * beat + 10000).some((x) => Math.abs(x) > 0.02))
    assert.equal(bass[(i + 1) * beat - 1], 0)
  }
  for (const note of bassNotes) {
    const samples = monitor(new Float32Array(), 120, 1, 'Audio', note)
    const power = (hz) => {
      let re = 0,
        im = 0
      for (let i = 0; i < beat; i++) {
        const x = (2 * Math.PI * i * hz) / RATE
        re += samples[i] * Math.cos(x)
        im += samples[i] * Math.sin(x)
      }
      return re * re + im * im
    }
    const target =
      440 * 2 ** (([36, 37, 38, 39, 28, 29, 30, 31, 32, 33, 34, 35][bassNotes.indexOf(note)] - 69) / 12)
    assert.ok(power(target) > power(target - 5) * 4)
    assert.ok(power(target) > power(target + 5) * 4)
  }
  const counted = guide(120, 2, original, false, 'Audio', true, 'A')
  assert.deepEqual(counted.samples.slice(0, beat), bass.slice(0, beat))
  assert.deepEqual(counted.samples.slice(counted.start, counted.start + length), bass)
  assert.deepEqual(monitor(original, 120, 2, 'Visual', 'A'), original)
  assert.deepEqual(monitor(original, 120, 2, 'Off', 'A'), original)
})
