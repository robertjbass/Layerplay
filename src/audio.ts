export const RATE = 48000
export type Take = { raw: Float32Array; clean?: Float32Array }
export type Track = { take?: Take; muted: boolean; gain: number }
export type Device = { uid: string; name: string }
export type Playback = { stop(): void; time(): number }
export type Input = { name: string; close(): void; time(): number; finish(): Promise<Float32Array> }
export const empty = (): Track => ({ muted: false, gain: 1 })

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

// Put count-in and backing on one audio timeline, independent of UI timers.
export function guide(bpm: number, bars: number, backing: Float32Array, reduce: boolean) {
  const count = frames(bpm, 1)
  const length = frames(bpm, bars)
  const learn = reduce && backing.some((x) => x !== 0)
  const start = count + (learn ? length : 0)
  const samples = new Float32Array(start + length + RATE)
  for (let beat = 0; beat < 4; beat++) {
    const offset = Math.round((beat * count) / 4)
    for (let i = 0; i < 2400; i++) {
      samples[offset + i] =
        0.26 * Math.sin((2 * Math.PI * (beat ? 880 : 1320) * i) / RATE) * Math.exp(-i / 420)
    }
  }
  if (learn) samples.set(backing, count)
  samples.set(backing, start)
  return { samples, start, count, length, learn }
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
  const start = Math.round(lead * RATE) + plan.start
  if (start < 0 || start + plan.length > data.length) {
    throw new Error('Capture was interrupted. Check your input and try again.')
  }
  const raw = data.slice(start, start + plan.length)
  if (!raw.some((x) => Math.abs(x) > 0.00001)) throw new Error('No signal. Check your input and try again.')
  const clean = plan.learn ? subtract(raw, data.subarray(start - plan.length, start)) : undefined
  for (const buffer of [raw, clean]) {
    if (!buffer) continue
    for (let i = 0; i < 128; i++) {
      buffer[i] *= i / 128
      buffer[buffer.length - 1 - i] *= i / 128
    }
  }
  return { raw, clean }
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
export function readWav(data: ArrayBuffer) {
  const view = new DataView(data)
  let rate = 0
  for (let i = 12; i + 8 <= data.byteLength;) {
    const size = view.getUint32(i + 4, true)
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
