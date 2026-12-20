export const minBpm = 60
export const maxBpm = 180

// Average up to four recent intervals. A pause starts a new phrase.
export function tapTempo(taps: number[], now: number) {
  const gap = now - (taps.at(-1) ?? -Infinity)
  if (gap > 1200) return { taps: [now], bpm: undefined }
  if (gap < 240) return { taps, bpm: undefined }
  const next = [...taps.slice(-4), now]
  const bpm = Math.round((60000 * (next.length - 1)) / (now - next[0]))
  return { taps: next, bpm: Math.max(minBpm, Math.min(maxBpm, bpm)) }
}
