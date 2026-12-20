import { listenForStop } from './voice.web'
export { voiceAvailable } from './voice.web'
import { RATE, resample, wav, peakMeter, type Playback, type Input, type Device } from './audio'

import type { Routing, CurrentRoute } from './routes'
export const canChooseOutput = typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype
export const canChooseInput = true
export const RoutePicker = null
type RoutedContext = AudioContext & { sinkId?: string; setSinkId(id: string): Promise<void> }
let ctx: RoutedContext | undefined
let track: MediaStreamTrack | undefined
let sinks: Device[] = []
export function currentRoute(): CurrentRoute {
  const result: CurrentRoute = {}
  if (track)
    result.input = {
      uid: track.getSettings().deviceId || '',
      name: track.readyState === 'ended' ? 'Disconnected' : track.label || 'Microphone',
    }
  if (ctx && canChooseOutput)
    result.output = sinks.find((s) => s.uid === ctx?.sinkId) || {
      uid: ctx.sinkId || '',
      name: 'System default',
    }
  return result
}
export async function selectRoute(route: Routing) {
  const audio = await context()
  const id = route.output.uid
  if (canChooseOutput && (audio.sinkId || '') !== id) {
    try {
      await audio.setSinkId(id)
    } catch {
      throw new Error('Output unavailable. Check browser permissions or choose System default.')
    }
  }
}
async function context() {
  if (!ctx || ctx.state === 'closed')
    ctx = new AudioContext({ latencyHint: 'interactive' }) as RoutedContext
  await ctx.resume()
  return ctx
}

async function microphone(uid: string) {
  if (!navigator.mediaDevices?.getUserMedia)
    throw new Error('Microphone access requires localhost or HTTPS.')
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: {
        deviceId: uid ? { exact: uid } : undefined,
        channelCount: 1,
        autoGainControl: false,
        noiseSuppression: false,
        echoCancellation: false,
      },
    })
  } catch (err) {
    if (err instanceof Error && err.name === 'NotAllowedError')
      throw new Error('Allow microphone access in your browser settings and try again.')
    throw new Error('No usable microphone. Check the connection and select an input in Settings.')
  }
}

export async function devices() {
  const mic = await microphone('')
  try {
    const all = await navigator.mediaDevices.enumerateDevices()
    const list = (kind: MediaDeviceKind) =>
      all
        .filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'default')
        .map((d, i) => ({
          name: d.label || (kind === 'audioinput' ? 'Input ' : 'Output ') + (i + 1),
          uid: d.deviceId,
        }))
    sinks = canChooseOutput ? list('audiooutput') : []
    return { inputs: list('audioinput'), outputs: sinks }
  } finally {
    mic.getTracks().forEach((t) => t.stop())
  }
}

let moduleContext: AudioContext | undefined
async function install(audio: AudioContext) {
  if (audio === moduleContext) return
  // Pack two render quanta per message. Timestamp the first frame on the same
  // clock used by playback. The worklet's output stays silent (no live monitor).
  const source = `
    class Recorder extends AudioWorkletProcessor {
      constructor() {
        super()
        this.buffer = new Float32Array(256)
        this.at = 0
      }
      process(inputs) {
        const block = inputs[0][0]
        if (block) {
          for (let i = 0; i < block.length; i++) {
            this.buffer[this.at++] = block[i]
            if (this.at === this.buffer.length) {
              this.port.postMessage({ start: currentFrame + i + 1 - this.at, block: this.buffer })
              this.at = 0
            }
          }
        }
        return true
      }
    }
    registerProcessor('layerplay-recorder', Recorder)`
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
  try {
    await audio.audioWorklet.addModule(url)
    moduleContext = audio
  } finally {
    URL.revokeObjectURL(url)
  }
}

export async function capture(route: Routing): Promise<Input> {
  await selectRoute(route)
  const uid = route.input.uid
  const audio = await context()
  await install(audio)
  const mic = await microphone(uid)
  try {
    const source = audio.createMediaStreamSource(mic)
    const recorder = new AudioWorkletNode(audio, 'layerplay-recorder', {
      channelCount: 1,
      channelCountMode: 'explicit',
    })
    const buffers: Float32Array[] = []
    const meter = peakMeter()
    let first = -1
    recorder.port.onmessage = ({ data }) => {
      if (first === -1) first = data.start
      buffers.push(data.block)
      meter.feed(data.block)
    }
    source.connect(recorder).connect(audio.destination)
    async function snapshot() {
      const pcm = new Float32Array(buffers.length * 256)
      buffers.forEach((b, i) => pcm.set(b, i * 256))
      return resample(pcm, audio.sampleRate)
    }
    track = mic.getAudioTracks()[0]
    return {
      listenForStop: (finish, failed) => listenForStop(mic.getAudioTracks()[0], finish, failed),
      level: meter.level,
      name: mic.getAudioTracks()[0].label || 'Microphone',
      time: () => (first === -1 ? 0 : audio.currentTime - first / audio.sampleRate),
      close() {
        if (track === mic.getAudioTracks()[0]) track = undefined
        recorder.port.close()
        source.disconnect()
        recorder.disconnect()
        mic.getTracks().forEach((t) => t.stop())
      },
      snapshot,
      finish: snapshot,
    }
  } catch (e) {
    mic.getTracks().forEach((t) => t.stop())
    throw e
  }
}

export async function play(
  route: Routing,
  samples: Float32Array,
  loop: boolean,
  position = 0,
): Promise<Playback> {
  await selectRoute(route)
  const audio = await context()
  const source = audio.createBufferSource()
  const buffer = audio.createBuffer(1, samples.length, RATE)
  buffer.getChannelData(0).set(samples)
  source.buffer = buffer
  source.loop = loop
  source.connect(audio.destination)
  const start = audio.currentTime + 0.008
  source.start(start, position)
  return {
    time: () => position + Math.max(0, audio.currentTime - start),
    stop() {
      source.stop()
      source.disconnect()
    },
  }
}

export async function save(samples: Float32Array) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([wav(samples)], { type: 'audio/wav' }))
  link.download = 'Layerplay-' + Date.now() + '.wav'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 30000)
}
