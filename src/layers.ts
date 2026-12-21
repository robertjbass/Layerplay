import {
  RATE,
  captureRange,
  empty,
  placeTake,
  subtract,
  type Input,
  type Region,
  type Track,
} from './audio.ts'

// Read only this pass on the phone. A multi-minute overdub shouldn't copy the
// entire microphone recording on every wrap. Pad a short missing leading edge
// when the microphone opens later than the output device.
export async function readPass(mic: Pick<Input, 'snapshot' | 'readFrames'>, from: number, count: number) {
  const skip = Math.min(count, Math.max(0, -from))
  const start = Math.max(0, from)
  const data = mic.readFrames
    ? await mic.readFrames(start, count - skip)
    : (await mic.snapshot()).subarray(start, start + count - skip)
  if (data.length + skip < count - Math.min(count * 0.1, RATE / 4))
    throw new Error('Incomplete microphone recording.')
  if (skip === 0 && data.length === count) return data
  const audio = new Float32Array(count)
  audio.set(data, skip)
  return audio
}

// Always combine untrimmed sources, so extending an edit can't erase an
// earlier pass. A punch-in starts at its current beat, not at frame zero.
export function addPass(
  prior: Track | undefined,
  audio: Float32Array,
  at: number,
  region: Region,
  original: number,
  reference?: Float32Array,
  cleaned?: Float32Array,
): Track {
  const n = region.to - region.from
  if (at < 0 || audio.length + at > n || !audio.length) throw new Error('Invalid layer boundary.')
  const pass = audio.some((x) => Math.abs(x) > 0.00001)
    ? captureRange(audio, 0, audio.length / RATE, 0).raw
    : audio
  const prev = prior?.take?.source ?? prior?.take
  const combine = (incoming: Float32Array, before?: Float32Array) => {
    const sum = new Float32Array(n)
    if (before) sum.set(before.subarray(region.from, region.to))
    for (let i = 0; i < incoming.length; i++) sum[at + i] += incoming[i]
    return sum
  }
  const filtered = cleaned
    ? cleaned.some((x) => Math.abs(x) > 0.00001)
      ? captureRange(cleaned, 0, cleaned.length / RATE, 0).raw
      : cleaned
    : reference && subtract(pass, reference.subarray(at, at + pass.length))
  const take = placeTake({ raw: combine(pass, prev?.raw) }, region, original)
  if (filtered || prev?.clean) {
    const clean = placeTake({ raw: combine(filtered ?? pass, prev?.clean ?? prev?.raw) }, region, original)
    take.clean = clean.raw
    if (take.source) take.source.clean = clean.source?.raw
  }
  return { ...empty(), take }
}
