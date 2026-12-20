import { useEffect, useRef, useState } from 'react'
import { AppState, Platform } from 'react-native'
import {
  cut,
  beatSpan,
  trimLoop,
  placeTake,
  loopRegion,
  type Region,
  empty,
  frames,
  guide,
  guideClock,
  monitor,
  type Metronome,
  mix,
  RATE,
  type Device,
  type Input,
  type Playback,
  type Track,
} from './audio'
import { capture, inputs, play, save, voiceAvailable } from './device'

export const system = { name: 'System default', uid: '' }
const initial = { phase: 'Ready', fraction: 0, beat: 0 }
const blank = () => [empty()]

export function useLooper() {
  const [bpm, tempo] = useState(96)
  const [bars, length] = useState(2)
  const [mode, setMode] = useState<Metronome>('Off')
  const [countIn, setCountIn] = useState(true)
  const [tracks, setTracks] = useState(blank)
  const [history, previous] = useState<Track[]>()
  const [selected, select] = useState(0)
  const [reduce, setReduce] = useState(false)
  const [offset, setOffset] = useState(0)
  const [device, choose] = useState(system)
  const [devices, list] = useState<Device[]>([])
  const [route, label] = useState('')
  const [message, note] = useState('')
  const [clock, show] = useState(initial)
  const [searching, search] = useState(false)
  const [sharing, share] = useState(false)
  const [voice, setVoice] = useState(false)
  const [checkingVoice, checkVoice] = useState(false)
  const [voiceActive, setVoiceActive] = useState(false)
  const endRequested = useRef(false)
  const recognizer = useRef<(() => void) | undefined>(undefined)
  const generation = useRef(0)
  const output = useRef<Playback | null>(null)
  const input = useRef<Input | null>(null)
  const filled = tracks.some((t) => t.take)
  const playing = clock.phase === 'Playing'
  const busy = !playing && clock.phase !== 'Ready'
  const fullLength = frames(bpm, bars)
  const region = loopRegion(tracks, fullLength)
  const cycle = (region.to - region.from) / RATE
  const beats = beatSpan(region.to - region.from, bpm, bars)

  function release() {
    generation.current++
    recognizer.current?.()
    recognizer.current = undefined
    input.current?.close()
    input.current = null
    output.current?.stop()
    output.current = null
  }
  function stop() {
    release()
    setVoiceActive(false)
    show(initial)
  }
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') stop()
    })
    return () => {
      sub.remove()
      release()
    }
  }, [])

  function fail(error: unknown) {
    stop()
    note(error instanceof Error ? error.message : 'Audio unavailable. Check your input.')
  }

  async function listen(next = tracks, reduction = reduce, preserve = false, metronome = mode) {
    const range = loopRegion(next, fullLength)
    const seconds = (range.to - range.from) / RATE
    const beatCount = beatSpan(range.to - range.from, bpm, bars)
    const position = preserve && output.current ? output.current.time() % seconds : 0
    stop()
    const id = generation.current
    if (!next.some((t) => t.take) && metronome === 'Off') return
    show({ ...initial, phase: 'Playing' })
    try {
      const player = await play(monitor(mix(next, reduction), bpm, bars, metronome), true, position)
      if (generation.current !== id) return player.stop()
      output.current = player
      const tick = () => {
        if (generation.current !== id) return
        const fraction = (player.time() / seconds) % 1
        show({ phase: 'Playing', fraction, beat: Math.floor(fraction * beatCount) + 1 })
        requestAnimationFrame(tick)
      }
      tick()
    } catch (err) {
      if (generation.current === id) fail(err)
    }
  }

  async function record(index = selected) {
    stop()
    note('')
    select(index)
    endRequested.current = false
    const id = generation.current
    const active = () => generation.current === id
    show({ ...initial, phase: 'Connecting' })
    try {
      const mic = await capture(device.uid)
      if (!active()) return mic.close()
      input.current = mic
      label(mic.name)
      const plan = guide(bpm, bars, mix(tracks, reduce), reduce, mode, countIn)
      const player = await play(plan.samples, false)
      if (!active()) return player.stop()
      output.current = player
      const timeout = performance.now() + (plan.samples.length / RATE + 5) * 1000
      // Leave enough time for the last capture block and any route correction.
      const tail = (Platform.OS === 'android' ? 0.15 : 0.06) + Math.max(0, offset / 1000)
      const leads: number[] = []
      let duration = plan.length
      let attemptedVoice = false
      while (active()) {
        if (performance.now() > timeout) throw new Error('Playback stalled. Check your audio connection.')
        const t = player.time()
        const frame = Math.round(t * RATE)
        if (t > 0.25 && frame < Math.max(plan.start, RATE) && mic.time() > 0) leads.push(mic.time() - t)
        show(guideClock(plan, frame, bars))
        if (frame >= plan.start && voice && !attemptedVoice && mic.listenForStop) {
          attemptedVoice = true
          const failed = () => {
            if (!active()) return
            setVoiceActive(false)
            note('Voice stop unavailable. Use Finish or wait for the loop to end.')
          }
          recognizer.current = mic.listenForStop(() => {
            if (active()) endRequested.current = true
          }, failed)
          setVoiceActive(!!recognizer.current)
        }
        if (endRequested.current) {
          duration = Math.min(duration, Math.max(Math.round(RATE * 0.25), frame - plan.start))
        }
        if (frame > plan.start + duration + RATE * tail) break
        await new Promise<void>((resolve) => setTimeout(resolve, 24))
      }
      if (!active()) return
      recognizer.current?.()
      recognizer.current = undefined
      setVoiceActive(false)
      show({ ...initial, phase: 'Mixing' })
      const pcm = await mic.finish()
      if (!active()) return
      // Estimate the difference between the capture and playback timeline
      // during pre-roll or the first second of recording. The user can compensate extra hardware delay.
      leads.sort((a, b) => a - b)
      const lead = leads[Math.floor(leads.length / 2)] ?? 0
      const take = cut(pcm, { ...plan, length: duration }, lead + offset / 1000)
      if (plan.learn && !take.clean) note('No matching bleed detected. Kept the original take.')
      const next = tracks.slice()
      // Early finish sets the first loop length. Later layers leave the
      // remaining beats silent, preserving the existing accompaniment.
      const window = filled ? region : { from: 0, to: duration }
      next[index] = { ...empty(), take: placeTake(take, window, fullLength) }
      previous(tracks)
      setTracks(next)
      const free = next.findIndex((t) => !t.take)
      if (free !== -1) select(free)
      await listen(next)
    } catch (err) {
      if (active()) fail(err)
    }
  }

  async function toggleVoice() {
    note('')
    if (voice) {
      setVoice(false)
      return
    }
    checkVoice(true)
    const available = await voiceAvailable()
    checkVoice(false)
    if (!available) note('Voice stop needs a browser with installed on-device US English recognition.')
    setVoice(available)
  }
  function previewTrim(range: Region) {
    void listen(trimLoop(tracks, range), reduce, false, 'Off')
  }
  function applyTrim(range: Region) {
    const next = trimLoop(tracks, range)
    previous(tracks)
    setTracks(next)
    void listen(next)
  }
  function changeMode(next: Metronome) {
    if (busy || mode === next) return
    setMode(next)
    if (playing) void listen(tracks, reduce, true, next)
  }
  function addTrack() {
    if (busy) return
    previous(tracks)
    setTracks([...tracks, empty()])
    select(tracks.length)
  }
  function removeTrack(index: number) {
    if (busy || tracks.length <= 1) return
    previous(tracks)
    const next = tracks.filter((_, i) => i !== index)
    if (tracks[index].take) update(next)
    else setTracks(next)
    select(Math.min(next.length - 1, selected > index ? selected - 1 : selected))
  }
  function update(next: Track[]) {
    setTracks(next)
    if (playing) void listen(next, reduce, true)
  }
  function edit(i: number, changes: Partial<Track>) {
    update(tracks.map((t, index) => (index === i ? { ...t, ...changes } : t)))
  }
  function undo() {
    if (!history) return
    previous(undefined)
    update(history)
    select(
      Math.max(
        0,
        history.findIndex((t) => !t.take),
      ),
    )
    note('')
  }
  function clear(i?: number) {
    previous(tracks)
    const next = i === undefined ? blank() : tracks.map((t, j) => (j === i ? empty() : t))
    if (i === undefined) stop()
    setTracks(next)
    if (i !== undefined && playing) void listen(next, reduce, true)
    select(i ?? 0)
    note('')
  }
  function toggle() {
    setReduce(!reduce)
    if (playing) void listen(tracks, !reduce, true)
  }
  async function scan() {
    note('')
    search(true)
    try {
      list(await inputs())
    } catch (err) {
      fail(err)
    } finally {
      search(false)
    }
  }
  async function download() {
    share(true)
    note('')
    try {
      await save(mix(tracks, reduce))
    } catch (err) {
      fail(err)
    } finally {
      share(false)
    }
  }
  function changeTempo(next: number) {
    if (!filled && !busy && !playing) {
      previous(undefined)
      tempo(next)
    }
  }
  function changeLength(next: number) {
    if (!filled && !busy && !playing) {
      previous(undefined)
      length(next)
    }
  }
  return {
    bpm,
    bars,
    tracks,
    mode,
    changeMode,
    countIn,
    setCountIn,
    addTrack,
    removeTrack,
    history,
    selected,
    reduce,
    offset,
    device,
    devices,
    route,
    message,
    clock,
    filled,
    playing,
    busy,
    voice,
    checkingVoice,
    voiceActive,
    toggleVoice,
    finish: () => {
      endRequested.current = true
    },
    cycle,
    beats,
    region,
    fullLength,
    previewTrim,
    applyTrim,
    searching,
    sharing,
    stop,
    listen,
    record,
    select,
    edit,
    undo,
    clear,
    toggle,
    scan,
    download,
    changeTempo,
    changeLength,
    setOffset,
    choose: (d: Device) => {
      choose(d)
      label('')
    },
    note,
  }
}
