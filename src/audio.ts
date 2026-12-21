export const RATE = 48000
type AudioPair = { raw: Float32Array; clean?: Float32Array }
export type Take = AudioPair & { source?: AudioPair; from?: number; overlap?: number }
export type Region = { from: number; to: number; overlap?: number }
export type Track = { take?: Take; muted: boolean; gain: number }
export type Device = { uid: string; name: string }
export type LayerPlayback = Playback & {
  align?(frame: number): void
  refresh?(audio: Float32Array): Promise<void>
}
export type Playback = { stop(): void; time(): number }
export type Input = {
  level(): number
  currentDevice?(): Promise<Device>
  listenForStop?(finish: () => void, failed: () => void): (() => void) | undefined
  name: string
  close(): void
  time(): number
  readFrames?(from: number, count: number): Promise<Float32Array>
  cleaned?: Pick<Input, 'snapshot' | 'readFrames'>
  snapshot(): Promise<Float32Array>
  finish(): Promise<Float32Array>
}
export const empty = (): Track => ({ muted: false, gain: 1 })

// Retain short attacks between display updates without retaining PCM.
export function peakMeter() {
  let peak = 0,
    last = -Infinity,
    consumed = true
  return {
    feed(samples: Float32Array | Int16Array) {
      let value = 0
      for (let i = 0; i < samples.length; i++) value = Math.max(value, Math.abs(samples[i]))
      if (samples instanceof Int16Array) value /= 32768
      peak = consumed ? value : Math.max(peak, value)
      consumed = false
      last = performance.now()
    },
    level() {
      consumed = true
      return performance.now() - last < 200 ? peak : 0
    },
  }
}

export function loopRegion(tracks: Track[], fullLength: number): Region {
  const take = tracks.find((t) => t.take)?.take
  const from = take?.from ?? 0
  return {
    from,
    to: from + (take?.raw.length ?? fullLength),
    ...(take?.overlap && { overlap: take.overlap }),
  }
}

function fade(buffer: Float32Array) {
  const ramp = Math.min(128, Math.floor(buffer.length / 2))
  for (let i = 0; i < ramp; i++) {
    buffer[i] *= i / ramp
    buffer[buffer.length - 1 - i] *= i / ramp
  }
  return buffer
}

export function validOverlap({ from, to, overlap = 0 }: Region, total: number) {
  return Number.isInteger(overlap) && overlap >= 0 && overlap <= Math.min(RATE / 2, to - from, total - to)
}

// Preserve the last sample before the join. The next sample is the start
// of the tail, mixed under the opening with only a short attack ramp.
function renderRegion(pcm: Float32Array, { from, to, overlap }: Region) {
  const out = pcm.slice(from, to)
  if (!overlap) return fade(out)
  const ramp = Math.min(128, overlap - 1)
  for (let i = 0; i < overlap; i++) {
    const tail = Math.cos((Math.PI * 0.5 * i) / Math.max(1, overlap - 1))
    out[i] = out[i] * (i < ramp ? i / ramp : 1) + pcm[to + i] * tail
  }
  return out
}

// Retain each original take. Never crop an already cropped copy.
export function trimLoop(tracks: Track[], region: Region): Track[] {
  const { from, to, overlap } = region
  return tracks.map((track) => {
    if (!track.take) return track
    const source = track.take.source ?? track.take
    if (from < 0 || to > source.raw.length || to <= from || !validOverlap(region, source.raw.length))
      throw new Error('Invalid trim range.')
    const take =
      from === 0 && to === source.raw.length
        ? source
        : {
            raw: renderRegion(source.raw, region),
            clean: source.clean && renderRegion(source.clean, region),
            source,
            from,
            overlap,
          }
    return { ...track, take }
  })
}

// The original and the acoustic capture share one sample clock. Apply the
// original selection to both, even when the cleaned track is entirely quiet.
export function withCleanCapture(take: Take, pcm: Float32Array, startFrame: number): Take {
  const source = take.source ?? take
  const clean = new Float32Array(source.raw.length)
  const skip = Math.max(0, -startFrame)
  if (skip < clean.length) clean.set(pcm.subarray(Math.max(0, startFrame), startFrame + clean.length), skip)
  fade(clean)
  if (!take.source) return { ...take, clean }
  const from = take.from ?? 0
  return {
    ...take,
    source: { ...source, clean },
    clean: renderRegion(clean, { from, to: from + take.raw.length, overlap: take.overlap }),
  }
}

// A new layer recorded over a selection is silent outside that selection.
export function placeTake(take: Take, region: Region, fullLength: number): Take {
  if (region.from === 0 && take.raw.length === fullLength) return take
  const pad = (pcm: Float32Array) => {
    const out = new Float32Array(fullLength)
    out.set(pcm, region.from)
    return out
  }
  const source = { raw: pad(take.raw), clean: take.clean && pad(take.clean) }
  return trimLoop([{ ...empty(), take: source }], region)[0].take!
}

// All tracks in a session occupy the exact same frame range.
export function frames(bpm: number, bars: number) {
  return Math.round((RATE * 240 * bars) / bpm)
}

export function mix(tracks: Track[], reduce: boolean) {
  const output = new Float32Array(tracks.find((t) => t.take)?.take?.raw.length ?? 0)
  for (const { take, muted, gain } of tracks) {
    if (!take || muted) continue
    const data = reduce && take.clean ? take.clean : take.raw
    for (let i = 0; i < data.length; i++) output[i] += data[i] * gain
  }
  let peak = 1
  for (const sample of output) peak = Math.max(peak, Math.abs(sample))
  if (peak > 1) for (let i = 0; i < output.length; i++) output[i] /= peak
  return output
}

export function beatSpan(length: number, bpm: number, bars: number) {
  const beats = (length * bars * 4) / frames(bpm, bars)
  return Math.abs(beats - Math.round(beats)) < 0.0001 ? Math.round(beats) : beats
}

export const passModes = ['Play only', 'Overdub', 'New track'] as const
export type PassMode = (typeof passModes)[number]
export type Metronome = 'Off' | 'Visual' | 'Audio'
export const bassNotes = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'] as const
export type BeatSound = 'Click' | (typeof bassNotes)[number]

// Use the bass register from E1 through D♯2. Upper harmonics help the note
// carry on small speakers. The short attack and release avoid sharp edges.
function bassPulse(note: Exclude<BeatSound, 'Click'>, bpm: number) {
  const semitones = ((bassNotes.indexOf(note) + 8) % 12) - 5
  const hz = 55 * 2 ** (semitones / 12)
  const length = Math.round(((RATE * 60) / bpm) * 0.86)
  const samples = new Float32Array(length)
  for (let i = 0; i < length; i++) {
    const phase = (2 * Math.PI * hz * i) / RATE
    const attack = Math.min(1, i / (0.005 * RATE))
    const release = Math.min(1, (length - 1 - i) / (0.04 * RATE))
    const envelope = attack * release * Math.exp((-2.6 * i) / length)
    samples[i] =
      envelope *
      (0.22 * Math.sin(phase) +
        0.11 * Math.sin(2 * phase) +
        0.065 * Math.sin(3 * phase) +
        0.035 * Math.sin(4 * phase))
  }
  return samples
}

// Only the monitor mix gets clicks. Compute every beat from the full cycle
// so non-integer frames per beat never accumulate drift.
export function monitor(
  backing: Float32Array,
  bpm: number,
  bars: number,
  mode: Metronome,
  sound: BeatSound = 'Click',
  volume = 1,
) {
  const output = backing.length ? backing.slice() : new Float32Array(frames(bpm, bars))
  if (mode !== 'Audio') return output
  const beats = beatSpan(output.length, bpm, bars)
  const bass = sound === 'Click' ? undefined : bassPulse(sound, bpm)
  for (let beat = 0; beat < beats; beat++) {
    const offset = Math.round((beat * output.length) / beats)
    const pitch = beat % 4 === 0 ? 1320 : 880
    const length = Math.min(bass?.length ?? 2400, output.length - offset)
    for (let i = 0; i < length; i++) {
      const pulse = bass
        ? bass[i] * (beat % 4 === 0 ? 1 : 0.82) * Math.min(1, (length - 1 - i) / 128)
        : 0.26 * Math.sin((2 * Math.PI * pitch * i) / RATE) * Math.exp(-i / 420)
      output[offset + i] = Math.max(-1, Math.min(1, output[offset + i] + pulse * volume))
    }
  }
  return output
}

export function guide(
  bpm: number,
  bars: number,
  backing: Float32Array,
  reduce: boolean,
  mode: Metronome = 'Off',
  countIn = true,
  sound: BeatSound = 'Click',
  volume = 1,
) {
  const count = countIn ? frames(bpm, 1) : 0
  const length = backing.length || frames(bpm, bars)
  const learn = reduce && backing.some((x) => x !== 0)
  const countStart = learn ? length : 0
  const start = countStart + count
  const samples = new Float32Array(start + length + RATE)
  const backingPass = monitor(backing, bpm, bars, mode, sound, volume)
  // Listen first so beat four of the count-in always leads into the take.
  if (learn) samples.set(backingPass)
  if (count)
    samples.set(
      monitor(new Float32Array(), bpm, 1, 'Audio', mode === 'Audio' ? sound : 'Click', volume),
      countStart,
    )
  samples.set(backingPass, start)
  return { samples, start, countStart, count, length, learn, beats: beatSpan(length, bpm, bars) }
}

export function guideClock(plan: ReturnType<typeof guide>, frame: number, bars: number) {
  const learning = frame < plan.countStart
  const counting = !learning && frame < plan.start
  const origin = learning ? 0 : counting ? plan.countStart : plan.start
  const fraction = Math.min(1, (frame - origin) / (counting ? plan.count : plan.length))
  const beats = counting ? 4 : plan.beats
  return {
    phase: learning ? 'Listening' : counting ? 'Count in' : 'Recording',
    fraction,
    beat: Math.min(Math.ceil(beats), 1 + Math.floor(fraction * beats)),
  }
}

// Repeated speaker bleed should be coherent between two consecutive passes.
// Only compensate a small clock slip, and reject unrelated or silent references.
export function subtract(raw: Float32Array, ref: Float32Array) {
  let best = 0,
    shift = 0,
    gain = 0
  const stride = Math.max(1, Math.floor(raw.length / 6000))
  for (let offset = -96; offset <= 96; offset++) {
    let dot = 0,
      xx = 0,
      yy = 0
    for (let i = 96; i < raw.length - 96; i += stride) {
      const x = ref[i + offset],
        y = raw[i]
      dot += x * y
      xx += x * x
      yy += y * y
    }
    const score = dot / Math.sqrt(xx * yy + 1e-12)
    if (score > best && xx > 1e-6) {
      best = score
      shift = offset
      gain = Math.min(1, dot / xx)
    }
  }
  if (best < 0.13) return undefined
  const result = raw.slice()
  for (let i = 0; i < raw.length; i++) result[i] -= gain * (ref[i + shift] ?? 0)
  return result
}

export function cut(data: Float32Array, plan: ReturnType<typeof guide>, lead: number): Take {
  const origin = Math.round(lead * RATE)
  const start = origin + plan.start
  if (start < -RATE * 0.25 || start + plan.length > data.length) {
    throw new Error('Capture was interrupted. Check your input and try again.')
  }
  // Without pre-roll some devices deliver their first input frame after
  // playback starts. Pad the missing head rather than shifting the beat.
  const slice = (from: number) => {
    const out = new Float32Array(plan.length)
    out.set(data.subarray(Math.max(0, from), from + plan.length), Math.max(0, -from))
    return out
  }
  const raw = slice(start)
  if (!raw.some((x) => Math.abs(x) > 0.00001)) throw new Error('No signal. Check your input and try again.')
  const clean = plan.learn ? subtract(raw, slice(origin)) : undefined
  return { raw: fade(raw), clean: clean && fade(clean) }
}

export function resample(input: Float32Array, rate: number) {
  if (rate === RATE) return input
  const out = new Float32Array(Math.round((input.length * RATE) / rate))
  for (let i = 0; i < out.length; i++) {
    const p = (i * rate) / RATE,
      k = Math.floor(p)
    out[i] = input[k] + ((input[k + 1] ?? input[k]) - input[k]) * (p - k)
  }
  return out
}

export function wav(data: Float32Array) {
  const bytes = new Uint8Array(44 + data.length * 2)
  const view = new DataView(bytes.buffer)
  const word = (pos: number, text: string) =>
    [...text].forEach((c, i) => (bytes[pos + i] = c.charCodeAt(0)))
  word(0, 'RIFF')
  view.setUint32(4, bytes.length - 8, true)
  word(8, 'WAVEfmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  word(36, 'data')
  view.setUint32(40, data.length * 2, true)
  for (let i = 0; i < data.length; i++)
    view.setInt16(44 + 2 * i, Math.round(Math.max(-1, Math.min(1, data[i])) * 32767), true)
  return bytes
}

// AVAudioRecorder may insert extra RIFF chunks before the sound data.
export function readWav(data: ArrayBuffer, growing = false) {
  const view = new DataView(data)
  let rate = 0
  for (let i = 12; i + 8 <= data.byteLength;) {
    let size = view.getUint32(i + 4, true)
    // A live WAV may only finalize the data size when recording ends.
    if (growing && view.getUint32(i) === 0x64617461) size = data.byteLength - i - 8
    const chunk = view.getUint32(i)
    if (
      chunk === 0x666d7420 &&
      size >= 16 &&
      view.getUint16(i + 10, true) === 1 &&
      view.getUint16(i + 22, true) === 16 &&
      [1, 65534].includes(view.getUint16(i + 8, true))
    ) {
      rate = view.getUint32(i + 12, true)
    }
    if (chunk === 0x64617461 && rate && i + 8 + size <= data.byteLength) {
      const pcm = new Int16Array(data, i + 8, Math.floor(size / 2))
      return resample(
        Float32Array.from(pcm, (x) => x / 32768),
        rate,
      )
    }
    i += 8 + size + (size % 2)
  }
  throw new Error('Expected a mono PCM WAV recording.')
}

// Freeform uses the first take's frame count, even between beats. Later
// passes wrap around that clock and remain independently mutable tracks.
export function sourceLength(tracks: Track[], fallback: number) {
  const first = tracks.find((t) => t.take)?.take
  return first?.source?.raw.length ?? first?.raw.length ?? fallback
}

export function captureRange(pcm: Float32Array, start: number, end: number, offsetMs: number): Take {
  const from = Math.round(start * RATE) + Math.round((offsetMs * RATE) / 1000)
  const n = Math.round((end - start) * RATE)
  if (n < 1 || from >= pcm.length || pcm.length - from < n - RATE * 0.25)
    throw new Error('Microphone stopped during this take. Check the connection.')
  const raw = new Float32Array(n)
  const skip = Math.max(0, -from)
  if (skip < n) raw.set(pcm.subarray(Math.max(0, from), Math.max(0, from + n)), skip)
  if (!raw.some((v) => Math.abs(v) > 0.00001)) throw new Error('No signal. Check your input and try again.')
  return { raw: fade(raw) }
}

export function layerTake(take: Take, phase: number, range: Region, fullLength: number): Take {
  const length = range.to - range.from
  const raw = new Float32Array(length)
  let at = ((Math.round(phase * RATE) % length) + length) % length
  for (let i = 0; i < take.raw.length; i++) {
    raw[at] += take.raw[i]
    if (++at === length) at = 0
  }
  return placeTake({ raw }, range, fullLength)
}

export function layerIndex(tracks: Track[], selected: number) {
  if (!tracks[selected]?.take) return selected
  const free = tracks.findIndex((t) => !t.take)
  return free === -1 ? tracks.length : free
}
