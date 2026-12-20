import { RATE, captureRange, empty, frames, trimLoop, type Region, type Take } from './audio.ts'

export type Snap = 'Fine' | 'Beat' | 'Note'
export type Edge = 'from' | 'to'

// Freeform has no fixed duration. Suggest only a nearby completed bar,
// measured from the chosen start, and never extend or time-stretch the take.
export function smoothBar({ from, to }: Region, bpm: number): Region | undefined {
  const bars = Math.floor(((to - from) * bpm) / (240 * RATE))
  if (bars < 1) return
  const end = from + frames(bpm, bars)
  const overlap = to - end
  if (overlap < 2 || overlap > Math.min(RATE / 2, (RATE * 60) / bpm)) return
  return { from, to: end, overlap }
}
export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

// Compare short-term peaks with a decaying envelope so sustained notes
// don't produce a chain of false attacks. Return source-frame positions.
export function noteStarts(pcm: Float32Array) {
  const hop = Math.round(RATE * 0.005)
  const peaks = new Float32Array(Math.ceil(pcm.length / hop))
  let max = 0
  for (let i = 0; i < pcm.length; i++) {
    const j = Math.floor(i / hop)
    peaks[j] = Math.max(peaks[j], Math.abs(pcm[i]))
    max = Math.max(max, peaks[j])
  }
  const threshold = Math.max(0.001, max * 0.055)
  const hits: number[] = []
  let envelope = 0
  for (let i = 0; i < peaks.length; i++) {
    const p = peaks[i]
    if (p > threshold && p > envelope * 1.75 && i * hop - (hits.at(-1) ?? -RATE) >= RATE * 0.065) {
      let start = i * hop
      while (start > Math.max(0, (i - 2) * hop) && Math.abs(pcm[start - 1]) > threshold * 0.35) start--
      while (start < (i + 1) * hop && Math.abs(pcm[start]) < threshold * 0.35) start++
      hits.push(start)
    }
    envelope = Math.max(envelope * 0.92, p)
  }
  return hits
}

// A delayed count-in can leave a short quiet lead before the first strum.
// Require a distinct attack with a sustained body, not a click or room noise.
export function firstNoteStart(raw: Float32Array, bpm: number) {
  const limit = Math.round(RATE * Math.min(0.35, (0.8 * 60) / bpm))
  const head = raw.subarray(0, limit + Math.round(RATE * 0.08))
  const at = noteStarts(head)[0]
  if (at === undefined || at < RATE * 0.03 || at > limit || at + RATE * 0.1 > raw.length) return
  function rms(from: number, to: number) {
    let energy = 0
    for (let i = from; i < to; i++) energy += head[i] ** 2
    return Math.sqrt(energy / (to - from))
  }
  const from = at - Math.round(RATE * 0.003)
  const floor = rms(0, from)
  if (rms(at + RATE * 0.01, at + RATE * 0.05) < Math.max(0.002, floor * 5)) return
  return from
}

// Counted Freeform only. Finish is already a mic timestamp taken when the
// musician taps. Shifting it again by the output delay records extra tail.
export function countedTake(
  pcm: Float32Array,
  start: number,
  finish: number,
  bpm: number,
  offsetMs: number,
): Take {
  if (offsetMs < 0) return captureRange(pcm, start + offsetMs / 1000, finish, 0)
  const source = captureRange(pcm, start, finish, 0)
  const total = source.raw.length
  let from = Math.round((offsetMs * RATE) / 1000)
  let to = total
  if (from === 0) {
    // A rest alone isn't evidence of latency. Only auto-align when removing
    // the quiet lead also brings Finish close to a whole number of beats.
    const onset = firstNoteStart(source.raw, bpm)
    if (onset === undefined) return source
    const beat = (60 * RATE) / bpm
    const beats = Math.round((total - onset) / beat)
    const duration = Math.round(beats * beat)
    const overrun = total - duration
    if (beats < 1 || overrun < RATE * 0.025 || Math.abs(overrun - onset) > RATE * 0.035) return source
    from = onset
    to = Math.min(total, from + duration)
  }
  if (to - from < RATE * 0.1) return source
  return trimLoop([{ ...empty(), take: source }], { from, to })[0].take!
}

export function windowAt(total: number, zoom: number, focus: number, anchor = 0.5): Region {
  const size = clamp(Math.round(total / zoom), 1, total)
  const from = clamp(Math.round(focus - size * anchor), 0, total - size)
  return { from, to: from + size }
}

// Keep one visible endpoint even if the other lies outside the zoom window.
export function moveEdge(
  draft: Region,
  edge: Edge,
  frame: number,
  total: number,
  step: number,
  snap: Snap,
  hits: number[],
  dir = 0,
): Region {
  const min = Math.min(total, Math.round(RATE * 0.1))
  const low = edge === 'from' ? 0 : draft.from + min
  const high = edge === 'from' ? draft.to - min : total
  const at = draft[edge]
  let next = frame
  if (snap === 'Beat') {
    const grid = at / step
    const n =
      dir < 0
        ? Math.ceil(grid - 0.0001) - 1
        : dir > 0
          ? Math.floor(grid + 0.0001) + 1
          : Math.round(frame / step)
    const first = Math.ceil((low - 0.5) / step),
      last = Math.floor((high + 0.5) / step)
    if ((dir < 0 && n < first) || (dir > 0 && n > last)) next = at
    else if (!dir && frame >= total - 0.5 && edge === 'to') next = total
    else if (first <= last) next = Math.round(clamp(n, first, last) * step)
    else next = at
    if (dir > 0 && edge === 'to' && n > last) next = total
  }
  if (snap === 'Note') {
    let distance = Infinity
    next = at
    for (const hit of [0, ...hits, total]) {
      if (hit < low || hit > high || (dir < 0 && hit >= at) || (dir > 0 && hit <= at)) continue
      const d = Math.abs(hit - (dir ? at : frame))
      if (d < distance) {
        distance = d
        next = hit
      }
    }
  }
  const value = clamp(Math.round(next), low, high)
  return value === at ? draft : { from: draft.from, to: draft.to, [edge]: value }
}
