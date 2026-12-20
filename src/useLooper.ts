import { useEffect, useMemo, useRef, useState } from 'react'
import { useLibrary } from './useLibrary'
import { AppState, Platform } from 'react-native'
import {
  cut,
  beatSpan,
  sourceLength,
  captureRange,
  layerIndex,
  layerTake,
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
  type BeatSound,
  mix,
  RATE,
  type Device,
  type Input,
  type Playback,
  type Track,
} from './audio'
import {
  capture,
  devices as discover,
  play,
  save,
  voiceAvailable,
  currentRoute,
  selectRoute,
} from './device'
import { calibrationClicks, beatSeconds, estimateOffset } from './calibration'
import { mismatch, type Routing } from './routes'

export const system = { name: 'System default', uid: '' }
const initial = { phase: 'Ready', fraction: 0, beat: 0, elapsed: undefined as number | undefined }
const blank = () => [empty()]
const defaultMetronome: Metronome = 'Visual'

export function useLooper() {
  const [freeform, setFreeform] = useState(true)
  const [immediate, setImmediate] = useState(false)
  const finishedAt = useRef<number | null>(null)
  const [bpm, tempo] = useState(96)
  const [bars, length] = useState(2)
  const [mode, setMode] = useState<Metronome>(defaultMetronome)
  const [sound, setSound] = useState<BeatSound>('Click')
  const [freeCount, setFreeCount] = useState(true)
  const [presetCount, setPresetCount] = useState(true)
  const countIn = freeform ? freeCount : presetCount
  const setCountIn = freeform ? setFreeCount : setPresetCount
  const [tracks, setTracks] = useState(blank)
  // Pending overdubs belong only to the live display, never to the saved loop.
  const [draft, showDraft] = useState<{ tracks: Track[]; target: number }>()
  const [history, previous] = useState<Track[]>()
  const [selected, select] = useState(0)
  const [reduce, setReduce] = useState(false)
  const [offsets, setOffsets] = useState<Record<string, number>>({})
  const [sink, setSink] = useState(system)
  const [sinks, setSinks] = useState<Device[]>([])
  const [outputName, setOutputName] = useState('')
  const [suggestion, suggest] = useState<ReturnType<typeof estimateOffset>>()
  const [progress, setProgress] = useState('')
  const [warning, warn] = useState('')
  const [device, choose] = useState(system)
  const routing = { input: device, output: sink }
  const key = JSON.stringify([device.uid, sink.uid])
  const offset = offsets[key] ?? 0
  function setOffset(value: number) {
    setOffsets((old) => ({ ...old, [key]: value }))
    suggest(undefined)
  }
  const [devices, list] = useState<Device[]>([])
  const [route, label] = useState('')
  const [message, note] = useState('')
  const [clock, show] = useState<Omit<typeof initial, 'elapsed'> & { elapsed?: number }>(initial)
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
  const paused = clock.phase === 'Paused'
  const previewingTempo = clock.phase === 'Tempo preview'
  const busy = !playing && !paused && clock.phase !== 'Ready'
  const guiding =
    clock.phase === 'Count in' ||
    (mode !== 'Off' && (clock.phase === 'Recording' || clock.phase === 'Layering' || (playing && !filled)))
  const fullLength = sourceLength(tracks, frames(bpm, freeform ? 1 : bars))
  const region = loopRegion(tracks, fullLength)
  const cycle = (region.to - region.from) / RATE
  const beats = freeform && !filled ? 4 : beatSpan(region.to - region.from, bpm, bars)

  const session = useMemo(
    () => ({
      tracks,
      selected,
      bpm,
      bars,
      mode,
      sound,
      freeform,
      immediate,
      freeCount,
      presetCount,
      reduce,
    }),
    [tracks, selected, bpm, bars, mode, sound, freeform, immediate, freeCount, presetCount, reduce],
  )
  const library = useLibrary(session, (state) => {
    stop()
    previous(undefined)
    note('')
    warn('')
    setTracks(state?.tracks ?? blank())
    select(state?.selected ?? 0)
    tempo(state?.bpm ?? 96)
    length(state?.bars ?? 2)
    setMode(state?.mode ?? defaultMetronome)
    setSound(state?.sound ?? 'Click')
    setFreeform(state?.freeform ?? true)
    setImmediate(state?.immediate ?? false)
    setFreeCount(state?.freeCount ?? true)
    setPresetCount(state?.presetCount ?? true)
    setReduce(state?.reduce ?? false)
  })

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
    showDraft(undefined)
    setVoiceActive(false)
    setProgress('')
    show(initial)
  }
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') stop()
    })
    return () => {
      sub.remove()
      mounted.current = false
      // Fast Refresh replays effects on the same instance. Don't tear down
      // an active capture if that instance immediately attaches again.
      queueMicrotask(() => {
        if (!mounted.current) release()
      })
    }
  }, [])

  const running = busy || playing
  useEffect(() => {
    if (!running) return
    warn('')
    let priorInput = '',
      priorOutput = ''
    let disposed = false
    const check = async () => {
      const mic = input.current
      if (!mic && !output.current) return
      const actual = currentRoute()
      if (mic?.currentDevice) {
        // Expo Go on iOS exposes the live input through the recorder.
        try {
          actual.input = await mic.currentDevice()
        } catch {
          if (!disposed && mic === input.current)
            warn('Cannot verify the active microphone. Check your input.')
          return
        }
        if (disposed || mic !== input.current) return
      }
      if (actual.input && input.current) label(actual.input.name)
      if (actual.output) setOutputName(actual.output.name)
      const changed =
        (priorInput && actual.input && actual.input.name !== priorInput) ||
        (priorOutput && actual.output && actual.output.name !== priorOutput)
      if (actual.input && input.current) priorInput = actual.input.name
      if (actual.output) priorOutput = actual.output.name
      const issue =
        mismatch(routing, actual) ||
        (changed ? 'Audio device changed. Check your routing and recalibrate.' : '')
      if (issue) {
        suggest(undefined)
        warn(issue)
        if (clock.phase === 'Calibrating') stop()
      }
    }
    check()
    const timer = setInterval(check, 400)
    return () => {
      disposed = true
      clearInterval(timer)
    }
  }, [running, key, clock.phase === 'Calibrating'])

  function fail(error: unknown) {
    stop()
    note(error instanceof Error ? error.message : 'Audio unavailable. Check your input.')
  }

  async function listen(
    next = tracks,
    reduction = reduce,
    preserve = false,
    metronome = mode,
    startAt = 0,
    beatSound = sound,
  ) {
    const range = loopRegion(next, fullLength)
    const rehearsal = !next.some((t) => t.take)
    const rehearsalBars = freeform && rehearsal ? 1 : bars
    const seconds = (range.to - range.from) / RATE
    const beatCount = beatSpan(range.to - range.from, bpm, bars)
    const position = preserve && output.current ? output.current.time() % seconds : startAt
    stop()
    const id = generation.current
    if (rehearsal && metronome === 'Off') return
    show({ ...initial, phase: 'Playing', fraction: position / seconds })
    try {
      const player = await play(
        routing,
        rehearsal
          ? monitor(new Float32Array(), bpm, rehearsalBars, metronome, beatSound)
          : mix(next, reduction),
        true,
        position,
      )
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

  // Save the source position, not a running player. Mix edits made while
  // paused are then reflected when playback resumes.
  function pause() {
    if (!playing || !filled) return
    const fraction = output.current ? (output.current.time() % cycle) / cycle : clock.fraction
    release()
    show({ ...initial, phase: 'Paused', fraction })
  }
  function resume() {
    if (paused && filled) void listen(tracks, reduce, false, mode, clock.fraction * cycle)
  }

  // Keep the same trigger for the main button and the optional voice command.
  function finish() {
    if (finishedAt.current === null) finishedAt.current = input.current?.time() ?? 0
    endRequested.current = true
  }

  function armVoice(mic: Input, id: number) {
    if (!voice || !mic.listenForStop) return
    recognizer.current = mic.listenForStop(
      () => {
        if (generation.current === id) finish()
      },
      () => {
        if (generation.current !== id) return
        setVoiceActive(false)
        note('Voice stop unavailable. Use Finish to keep this take.')
      },
    )
    setVoiceActive(!!recognizer.current)
  }
  function disarmVoice() {
    recognizer.current?.()
    recognizer.current = undefined
    setVoiceActive(false)
  }

  async function runFreeform() {
    library.dismissWelcome()
    // A manual count starts the backing on beat one. Without it, punch in
    // wherever the running loop is. Automatic layering never counts twice.
    if (!filled || countIn) stop()
    const id = ++generation.current
    const active = () => generation.current === id
    const tail =
      (Platform.OS === 'web' ? 0.012 : Platform.OS === 'android' ? 0.12 : 0.04) + Math.max(0, offset / 1000)
    const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
    note('')
    finishedAt.current = null
    show({ ...initial, phase: 'Connecting' })
    let base = tracks
    try {
      let mic = await capture(routing)
      if (!active()) return mic.close()
      input.current = mic
      label(mic.name)
      let start = 0
      let layerStart = 0
      let target = selected

      const bar = frames(bpm, 1) / RATE
      const clicks = (!filled && mode === 'Audio') || countIn
      if (clicks) {
        const player = await play(
          routing,
          monitor(new Float32Array(), bpm, 1, 'Audio', mode === 'Audio' ? sound : 'Click'),
          !filled && mode === 'Audio',
        )
        if (!active()) return player.stop()
        output.current = player
        const readyBy = performance.now() + 5000
        while (active() && (player.time() <= 0 || mic.time() <= 0)) {
          if (performance.now() > readyBy)
            throw new Error('Unable to start the click. Check your audio output.')
          await wait(8)
        }
        if (!active()) return
        start = Math.max(0, mic.time() - player.time())
      }
      if (countIn) start += bar
      if (!filled) {
        let armed = false
        while (active()) {
          const elapsed = mic.time() - start
          const count = elapsed < 0
          if (!count && !armed) {
            armed = true
            armVoice(mic, id)
          }
          const fraction = count ? Math.max(0, 1 + elapsed / bar) : (elapsed / bar) % 1
          show({
            phase: count ? 'Count in' : 'Recording',
            fraction,
            beat: 1 + Math.floor(fraction * 4),
            elapsed: Math.max(0, elapsed),
          })
          if (!count && finishedAt.current !== null) break
          await wait(12)
        }
        if (!active()) return
        const boundary = finishedAt.current ?? mic.time()
        disarmVoice()
        if (boundary - start < 0.1) throw new Error('Play a longer first phrase to set the loop.')
        output.current?.stop()
        output.current = null
        show({ ...initial, phase: 'Closing loop' })
        await wait(tail * 1000)
        if (!active()) return

        let continued = false
        let pcm: Float32Array | undefined
        if (immediate) {
          // Some iOS recorders finalize the WAV header only on stop. If the
          // live file has not caught up, re-arm below before playing the mix.
          try {
            const snapshot = await mic.snapshot()
            if (snapshot.length >= Math.round((boundary + offset / 1000) * RATE) - 128) {
              pcm = snapshot
              continued = true
            }
          } catch {
            /* Read the finalized file instead. */
          }
        }
        if (!active()) return
        if (!pcm) pcm = await mic.finish()
        if (!active()) return
        // Without a timing reference, shifting the first phrase can cut off the attack.
        const take = captureRange(pcm, start, boundary, clicks ? offset : 0)
        base = tracks.slice()
        base[selected] = { ...empty(), take }
        previous(tracks)
        setTracks(base)
        if (!immediate) return await listen(base)
        if (continued) layerStart = boundary
        else {
          mic.close()
          input.current = null
          mic = await capture(routing)
          if (!active()) return mic.close()
          input.current = mic
        }
      }
      if (!active()) return
      const original = sourceLength(base, fullLength)
      const range = loopRegion(base, original)
      const duration = (range.to - range.from) / RATE
      const layerBeats = beatSpan(range.to - range.from, bpm, bars)
      target = layerIndex(base, selected)
      const armedTracks = base.slice()
      if (target === armedTracks.length) armedTracks.push(empty())
      showDraft({ tracks: armedTracks, target })
      const countedLayer = filled && countIn
      if (countedLayer) {
        const deadline = performance.now() + (bar + 3) * 1000
        while (active() && mic.time() < start) {
          if (performance.now() > deadline) throw new Error('Count-in stalled. Check your input.')
          const fraction = Math.min(0.999999, Math.max(0, 1 + (mic.time() - start) / bar))
          show({ phase: 'Count in', fraction, beat: 1 + Math.floor(fraction * 4) })
          await wait(12)
        }
        if (!active()) return
        layerStart = start
        output.current?.stop()
        output.current = null
      }
      // Punching into clean playback needs the recording guide at the same
      // loop phase. Visual and Off can reuse the player.
      if (!output.current || mode === 'Audio') {
        const samples = monitor(mix(base, false), bpm, bars, mode, sound)
        const position =
          paused && !countedLayer ? clock.fraction * duration : (output.current?.time() ?? 0) % duration
        output.current?.stop()
        output.current = null
        const player = await play(routing, samples, true, position)
        if (!active()) return player.stop()
        output.current = player
      }
      const backing = output.current
      finishedAt.current = null
      armVoice(mic, id)
      // Estimate which point in the backing loop corresponds to the first
      // captured sample. This works for both a fresh layer and a mid-loop tap.
      let phase = countedLayer ? 0 : backing.time() - mic.time() + layerStart
      let aligned = countedLayer
      while (active()) {
        const position = backing.time()
        const elapsed = mic.time() - layerStart
        if (!aligned && elapsed > 0.1 && position > 0) {
          phase = position - elapsed
          aligned = true
        }
        const fraction = (position / duration) % 1
        show({ phase: 'Layering', fraction, beat: 1 + Math.floor(fraction * layerBeats) })
        if (finishedAt.current !== null) break
        await wait(12)
      }
      if (!active()) return
      disarmVoice()
      const end = finishedAt.current ?? mic.time()
      show({ ...initial, phase: 'Mixing' })
      await wait(tail * 1000)
      if (!active()) return
      const pcm = await mic.finish()
      if (!active()) return
      const captured = captureRange(pcm, layerStart, end, offset)
      const next = armedTracks.slice()
      next[target] = { ...empty(), take: layerTake(captured, phase, range, original) }
      previous(base)
      select(target)
      setTracks(next)
      await listen(next, false, true)
    } catch (err) {
      if (!active()) return
      if (base.some((track) => track.take)) {
        note(err instanceof Error ? err.message : 'Could not capture the layer.')
        setTracks(base)
        select(Math.min(selected, base.length - 1))
        await listen(base, false, true)
      } else fail(err)
    }
  }

  async function record(index = selected) {
    library.dismissWelcome()
    finishedAt.current = null
    stop()
    note('')
    select(index)
    endRequested.current = false
    const id = generation.current
    const active = () => generation.current === id
    show({ ...initial, phase: 'Connecting' })
    try {
      const mic = await capture(routing)
      if (!active()) return mic.close()
      input.current = mic
      label(mic.name)
      const plan = guide(bpm, bars, mix(tracks, reduce), reduce, mode, countIn, sound)
      const player = await play(routing, plan.samples, false)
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
          armVoice(mic, id)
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
  function previewTrim(range: Region, join = false) {
    note('')
    const duration = (range.to - range.from) / RATE
    const from = join ? duration - Math.min(1, duration / 2) : 0
    const preview = trimLoop(tracks, range)
    if (!preview.some((t) => t.take && !t.muted && t.gain > 0)) {
      preview[selected] = { ...preview[selected], muted: false, gain: 1 }
      note('Mix is silent. Previewing just this track.')
    }
    void listen(preview, reduce, false, 'Off', from)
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
    if (playing && !filled) void listen(tracks, reduce, true, next)
  }
  function changeSound(next: BeatSound) {
    if (busy || sound === next) return
    setSound(next)
    if (playing && !filled) void listen(tracks, reduce, true, mode, 0, next)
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
    if ((playing || paused) && !next.some((t) => t.take)) stop()
    else if (playing) void listen(next, reduce, true)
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
    if (!next.some((t) => t.take)) library.detach()
    if (i === undefined) stop()
    if (i === undefined) setTracks(next)
    else update(next)
    select(i ?? 0)
    note('')
  }
  function toggle() {
    setReduce(!reduce)
    if (playing) void listen(tracks, !reduce, true)
  }
  async function scan() {
    stop()
    note('')
    warn('')
    suggest(undefined)
    search(true)
    try {
      const available = await discover()
      list(available.inputs)
      setSinks(available.outputs)
      const missingInput = device.uid && !available.inputs.some((d) => d.uid === device.uid)
      const missingOutput = sink.uid && !available.outputs.some((d) => d.uid === sink.uid)
      const next = { input: missingInput ? system : device, output: missingOutput ? system : sink }
      await chooseRoute(next)
      if (missingInput || missingOutput)
        warn('Device disconnected. Check your new audio route before playing.')
    } catch (err) {
      fail(err)
    } finally {
      search(false)
    }
  }
  async function chooseRoute(next: Routing) {
    stop()
    search(true)
    suggest(undefined)
    note('')
    try {
      await selectRoute(next)
      choose(next.input)
      setSink(next.output)
      const actual = currentRoute()
      label(actual.input?.name || '')
      setOutputName(actual.output?.name || '')
      warn(mismatch(next, actual))
    } catch (error) {
      fail(error)
    } finally {
      search(false)
    }
  }
  async function calibrate() {
    stop()
    note('')
    warn('')
    suggest(undefined)
    const id = generation.current
    const active = () => id === generation.current
    setProgress('Connecting…')
    show({ ...initial, phase: 'Calibrating' })
    try {
      const mic = await capture(routing)
      if (!active()) return mic.close()
      input.current = mic
      label(mic.name)
      const player = await play(routing, calibrationClicks(), false)
      if (!active()) return player.stop()
      output.current = player
      const leads: number[] = []
      const deadline = performance.now() + 16000
      while (active()) {
        const t = player.time()
        if (t >= beatSeconds * 12) break
        if (performance.now() > deadline) throw new Error('Click playback stalled. Check your output.')
        if (t > 0.25 && t < beatSeconds * 4 && mic.time() > 0) leads.push(mic.time() - t)
        const beat = Math.floor(t / beatSeconds)
        setProgress(beat < 4 ? 'Listen · ' + (beat + 1) + ' / 4' : 'Play · ' + (beat - 3) + ' / 8')
        await new Promise((resolve) => setTimeout(resolve, 24))
      }
      if (!active()) return
      const pcm = await mic.finish()
      if (!active()) return
      if (!leads.length) throw new Error('Could not align the microphone and click. Try again.')
      leads.sort((a, b) => a - b)
      const result = estimateOffset(pcm, leads[Math.floor(leads.length / 2)])
      stop()
      suggest(result)
    } catch (error) {
      if (active()) fail(error)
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
  // Audition one bar without changing the session metronome or opening the mic.
  async function previewTempo(value = bpm) {
    stop()
    const id = generation.current
    show({ ...initial, phase: 'Tempo preview' })
    try {
      const clicks = monitor(new Float32Array(), value, 1, 'Audio', mode === 'Audio' ? sound : 'Click')
      const player = await play(routing, clicks, false)
      if (generation.current !== id) return player.stop()
      output.current = player
      const deadline = performance.now() + 5000
      while (generation.current === id && player.time() <= 0) {
        if (performance.now() > deadline) throw new Error('Tempo preview stalled. Check your output.')
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      if (generation.current !== id) return
      await new Promise((resolve) =>
        setTimeout(resolve, Math.max(0, clicks.length / RATE - player.time()) * 1000),
      )
      if (generation.current === id) stop()
    } catch (error) {
      if (generation.current === id) fail(error)
    }
  }
  function changeTempo(next: number) {
    if (!filled && (!busy || previewingTempo) && !playing) {
      if (previewingTempo) void previewTempo(next)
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
    library,
    bpm,
    bars,
    tracks: draft?.tracks ?? tracks,
    mode,
    changeMode,
    sound,
    changeSound,
    guiding,
    input,
    pause,
    resume,
    paused,
    countIn,
    setCountIn,
    addTrack,
    removeTrack,
    history,
    selected: draft?.target ?? selected,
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
    finish,
    runFreeform,
    freeform,
    immediate,
    setImmediate,
    changeFlow: (free: boolean) => {
      if (filled || playing || busy || free === freeform) return
      previous(undefined)
      setFreeform(free)
      if (free) setReduce(false)
      note('')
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
    previewTempo: () => previewTempo(),
    previewingTempo,
    changeLength,
    setOffset,
    choose: (d: Device) => chooseRoute({ ...routing, input: d }),
    chooseSink: (d: Device) => chooseRoute({ ...routing, output: d }),
    sink,
    sinks,
    outputName,
    warning,
    suggestion,
    progress,
    calibrate,
    note,
  }
}
