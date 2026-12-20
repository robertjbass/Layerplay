import { RATE, monitor } from './audio.ts'

export const beatSeconds = 0.8
export function calibrationClicks() {
  const clicks = monitor(new Float32Array(), 60 / beatSeconds, 3, 'Audio')
  const audio = new Float32Array(clicks.length + RATE)
  audio.set(clicks)
  return audio
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

// Measure the same residual delay as a take, after subtracting the difference
// between mic and playback clocks. This includes the musician's timing.
export function estimateOffset(pcm: Float32Array, leadSeconds: number) {
  const block = RATE / 200 // 5 ms
  const rms = new Float32Array(Math.floor(pcm.length / block))
  for (let i = 0; i < rms.length; i++) {
    let power = 0
    for (let j = i * block; j < (i + 1) * block; j++) power += pcm[j] ** 2
    rms[i] = Math.sqrt(power / block)
  }
  const base = (beat: number) => Math.round((leadSeconds + beat * beatSeconds) * 200)
  const peak = (start: number, end: number) => {
    let value = 0
    for (let i = start; i < end; i++) value = Math.max(value, rms[i] ?? 0)
    return value
  }
  // Use a small time neighbourhood around each point in the quiet bar.
  // Reject repeated click spill, room noise, and the sustain of the last note.
  const noise = median(Array.from(rms.slice(Math.max(0, base(0)), base(4)))) || 0
  const attacks: number[] = []
  for (let beat = 4; beat < 12; beat++) {
    const scores: number[] = []
    let strongest = 0
    for (let t = -20; t <= 100; t++) {
      const at = base(beat) + t
      const spill = [0, 1, 2, 3].map((b) => peak(base(b) + t - 5, base(b) + t + 6))
      const background = Math.max(
        0.001,
        noise * 3,
        peak(at - 10, at - 1) * 1.6,
        ...spill.map((v) => v * 1.5),
      )
      const rise = (rms[at] ?? 0) - background
      strongest = Math.max(strongest, rise)
      scores.push(rise)
    }
    if (strongest > 0.001) attacks.push((scores.findIndex((v) => v >= strongest * 0.45) - 20) * 5)
  }
  const center = median(attacks)
  const stable = attacks.filter((t) => Math.abs(t - center) <= 50)
  if (stable.length < 5 || median(stable.map((t) => Math.abs(t - center))) > 30)
    throw new Error('Timing unclear. Try headphones and play one short, distinct note per click.')
  return { ms: median(stable), count: stable.length }
}
