import { Platform, type ViewProps } from 'react-native'
import { requireNativeView, requireOptionalNativeModule } from 'expo'
import type { Routing, CurrentRoute } from './routes'
import {
  AudioModule,
  createAudioPlayer,
  IOSOutputFormat,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
} from 'expo-audio'
import { File, FileMode, Paths } from 'expo-file-system'
import { isAvailableAsync, shareAsync } from 'expo-sharing'
import {
  RATE,
  readWav,
  wav,
  peakMeter,
  type Device,
  type LayerPlayback,
  type Input,
  type Playback,
} from './audio'

type Router = {
  configure(input: string, output: string): Promise<void>
  inputs(): Device[]
  outputs(): Device[]
  current(): CurrentRoute
  openMic(uid: string): Promise<string>
  openAcousticMic?(uid: string, probe: boolean): Promise<string>
  micTime(uri: string): number
  micLevel(uri: string): number
  finishMic(uri: string): void
  closeMic(uri: string): void
  playLayers(uri: string, uid: string, intro: number, first: number): Promise<void>
  align(uri: string, frame: number): void
  play(uri: string, uid: string, loop: boolean): Promise<void>
  position(uri: string): number
  stop(uri: string): void
}
const bridge = requireOptionalNativeModule<Router>('LayerplayRouting')
const ios = Platform.OS === 'ios'
export const canAcoustic = Platform.OS === 'android' && !!bridge?.openAcousticMic
export const canChooseInput = ios || !!bridge
export const canChooseOutput = !!bridge
export const RoutePicker = bridge && ios ? requireNativeView<ViewProps>('LayerplayRouting') : null
export function currentRoute(): CurrentRoute {
  return bridge?.current() ?? {}
}
export async function selectRoute(route: Routing) {
  if (ios && bridge) await bridge.configure(route.input.uid, route.output.uid)
}

export async function voiceAvailable() {
  return false
}

async function configure() {
  await setAudioModeAsync({
    allowsRecording: true,
    playsInSilentMode: true,
    shouldRouteThroughEarpiece: false,
    interruptionMode: 'doNotMix',
  })
}

async function permission() {
  const { granted } = await requestRecordingPermissionsAsync()
  if (!granted) throw new Error('Allow microphone access in Settings to record a track.')
  await configure()
}

function discard(uri?: string | null) {
  if (!uri) return
  const file = new File(uri)
  if (file.exists) file.delete()
}

// iOS AudioStream sets the session to record-only. Use AVAudioRecorder via Expo
// here to retain playAndRecord, Bluetooth HFP, and explicit input selection.
async function iosRecorder() {
  const preset = RecordingPresets.HIGH_QUALITY
  const options = {
    ...preset,
    extension: '.wav',
    isMeteringEnabled: true,
    sampleRate: RATE,
    numberOfChannels: 1,
    ios: { ...preset.ios, outputFormat: IOSOutputFormat.LINEARPCM },
  }
  const recorder = new AudioModule.AudioRecorder({ ...options, ...options.ios })
  try {
    await recorder.prepareToRecordAsync()
    return recorder
  } catch (error) {
    recorder.release()
    throw error
  }
}

export async function devices() {
  await permission()
  if (bridge) {
    if (ios) await bridge.configure('', '')
    return {
      inputs: bridge.inputs(),
      outputs: ios
        ? [
            { uid: 'stereo', name: 'Bluetooth stereo' },
            { uid: 'speaker', name: 'Phone speaker' },
          ]
        : bridge.outputs(),
    }
  }
  if (!ios) return { inputs: [], outputs: [] }
  const rec = await iosRecorder()
  try {
    return { inputs: rec.getAvailableInputs(), outputs: [] }
  } finally {
    const uri = rec.uri
    rec.release()
    discard(uri)
  }
}

export async function capture(route: Routing, acoustic = false, probe = false): Promise<Input> {
  const uid = route.input.uid
  await permission()
  if (Platform.OS === 'ios') {
    const rec = await iosRecorder()
    try {
      if (bridge) await selectRoute(route)
      else if (uid) rec.setInput(uid)
      const device = await rec.getCurrentInput()
      rec.record()
      let closed = false
      const close = () => {
        if (closed) return
        closed = true
        const uri = rec.uri
        rec.release()
        discard(uri)
      }
      return {
        name: device.name,
        level: () => {
          if (closed) return 0
          const db = rec.getStatus().metering
          return db === undefined || db <= -100 ? 0 : 10 ** (db / 20)
        },
        currentDevice: bridge ? undefined : async () => rec.getCurrentInput(),
        time: () => rec.currentTime,
        close,
        async snapshot() {
          if (!rec.uri) throw new Error('Audio is still being written.')
          return readWav(await new File(rec.uri).arrayBuffer(), true)
        },
        async finish() {
          await rec.stop()
          if (!rec.uri) throw new Error('Recording stopped unexpectedly.')
          return readWav(await new File(rec.uri).arrayBuffer())
        },
      }
    } catch (error) {
      const uri = rec.uri
      rec.release()
      discard(uri)
      throw error
    }
  }

  if (bridge) {
    const router = bridge
    const dual = acoustic && canAcoustic
    const uri = dual ? await router.openAcousticMic!(uid, probe) : await router.openMic(uid)
    const reader = (path: string): NonNullable<Input['cleaned']> => ({
      async snapshot() {
        const bytes = await new File(path).arrayBuffer()
        return Float32Array.from(
          new Int16Array(bytes, 0, Math.floor(bytes.byteLength / 2)),
          (v) => v / 32768,
        )
      },
      async readFrames(from, count) {
        if (!count) return new Float32Array()
        const handle = new File(path).open(FileMode.ReadOnly)
        try {
          handle.offset = from * 2
          const b = await handle.readBytes(count * 2)
          return Float32Array.from(
            new Int16Array(b.buffer, b.byteOffset, Math.floor(b.byteLength / 2)),
            (v) => v / 32768,
          )
        } finally {
          handle.close()
        }
      },
    })
    const raw = reader(uri)
    return {
      name: currentRoute().input?.name || 'Android input',
      level: () => router.micLevel?.(uri) ?? 0,
      close: () => router.closeMic(uri),
      time: () => router.micTime(uri),
      ...raw,
      cleaned: dual ? reader(uri + '.clean') : undefined,
      async finish() {
        router.finishMic(uri)
        return raw.snapshot()
      },
    }
  }

  // Android's MediaRecorder presets are compressed. AudioStream writes PCM
  // directly to disk on the platform-selected recording route.
  const stream = new AudioModule.AudioStream({ sampleRate: RATE, channels: 1, encoding: 'int16' })
  const meter = peakMeter()
  const subscription = stream.addListener('audioStreamBuffer', ({ data }) =>
    meter.feed(new Int16Array(data)),
  )
  let uri: string | undefined
  let closed = false
  function close() {
    if (closed) return
    closed = true
    subscription.remove()
    stream.stop()
    stream.release()
    discard(uri)
  }
  try {
    await stream.start()
    const start = performance.now()
    uri = (await stream.startFileRecordingAsync({ format: 'wav' })).uri
    return {
      name: 'Android system input',
      level: meter.level,
      close,
      time: () => (performance.now() - start) / 1000,
      async snapshot() {
        return readWav(await new File(uri!).arrayBuffer(), true)
      },
      async finish() {
        const file = await stream.stopFileRecordingAsync()
        return readWav(await new File(file.uri).arrayBuffer())
      },
    }
  } catch (error) {
    close()
    throw error
  }
}

let sequence = 0
async function write(samples: Float32Array, name: string) {
  const file = new File(Paths.cache, name + '.wav')
  await file.write(wav(samples))
  return file
}

export async function play(
  route: Routing,
  samples: Float32Array,
  loop: boolean,
  position = 0,
): Promise<Playback> {
  if (bridge && ios) await selectRoute(route)
  else await configure()
  // Rotate the rendered cycle to keep the playhead near its previous beat
  // when changing a mix. This avoids seeking a player that is still loading.
  if (position > 0) {
    const rotated = new Float32Array(samples.length)
    const split = Math.round(position * RATE)
    rotated.set(samples.subarray(split))
    rotated.set(samples.subarray(0, split), samples.length - split)
    samples = rotated
  }
  const file = await write(samples, 'play-' + Date.now() + '-' + sequence++)
  if (bridge && !ios) {
    const router = bridge
    try {
      await router.play(file.uri, route.output.uid, loop)
      return {
        time: () => position + router.position(file.uri),
        stop: () => {
          router.stop(file.uri)
          discard(file.uri)
        },
      }
    } catch (error) {
      discard(file.uri)
      throw error
    }
  }
  const player = createAudioPlayer(file.uri, { keepAudioSessionActive: true, updateInterval: 100 })
  player.loop = loop
  player.play()
  return {
    time: () => position + player.currentTime,
    stop() {
      player.pause()
      player.remove()
      player.release()
      discard(file.uri)
    },
  }
}

export async function save(samples: Float32Array) {
  if (!(await isAvailableAsync())) throw new Error('Sharing is unavailable on this device.')
  const file = await write(samples, 'Layerplay-' + Date.now())
  try {
    await shareAsync(file.uri, { mimeType: 'audio/wav', UTI: 'com.microsoft.waveform-audio' })
  } finally {
    discard(file.uri)
  }
}

export async function playLayers(
  route: Routing,
  samples: Float32Array,
  intro: number,
  first: number,
  _offset: number,
): Promise<LayerPlayback> {
  if (bridge?.playLayers && !ios) {
    const router = bridge
    const file = await write(samples, 'layers-' + Date.now() + '-' + sequence++)
    try {
      await router.playLayers(file.uri, route.output.uid, intro, first)
      return {
        time: () => first / RATE + router.position(file.uri),
        align: (frame) => router.align(file.uri, frame),
        stop() {
          router.stop(file.uri)
          discard(file.uri)
        },
      }
    } catch (e) {
      discard(file.uri)
      throw e
    }
  }
  // Expo's player has no loop-start marker. Include the entire first pass
  // with its count-in, then replace the player with the updated backing.
  const n = samples.length - intro
  const firstPass = new Float32Array(intro + 2 * n)
  firstPass.set(samples)
  firstPass.set(samples.subarray(intro), samples.length)
  let player = await play(route, firstPass, false, first / RATE)
  let start = 0,
    closed = false
  return {
    time: () => start + player.time(),
    async refresh(backing) {
      const elapsed = start + player.time()
      const phase = ((elapsed * RATE - intro) % n) / RATE
      const next = await play(route, backing, true, phase)
      if (closed) return next.stop()
      player.stop()
      player = next
      start = elapsed - phase
    },
    stop() {
      closed = true
      player.stop()
    },
  }
}
