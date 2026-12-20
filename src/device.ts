import { Platform } from 'react-native'
import {
  AudioModule,
  createAudioPlayer,
  IOSOutputFormat,
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
} from 'expo-audio'
import { File, Paths } from 'expo-file-system'
import { isAvailableAsync, shareAsync } from 'expo-sharing'
import { RATE, readWav, wav, type Device, type Input, type Playback } from './audio'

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

export async function inputs(): Promise<Device[]> {
  if (Platform.OS !== 'ios') return []
  await permission()
  const rec = await iosRecorder()
  try {
    return rec.getAvailableInputs()
  } finally {
    const uri = rec.uri
    rec.release()
    discard(uri)
  }
}

export async function capture(uid: string): Promise<Input> {
  await permission()
  if (Platform.OS === 'ios') {
    const rec = await iosRecorder()
    try {
      if (uid) rec.setInput(uid)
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
      rec.release()
      throw error
    }
  }

  // Android's MediaRecorder presets are compressed. AudioStream writes PCM
  // directly to disk on the platform-selected recording route.
  const stream = new AudioModule.AudioStream({ sampleRate: RATE, channels: 1, encoding: 'int16' })
  let uri: string | undefined
  let closed = false
  function close() {
    if (closed) return
    closed = true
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
function write(samples: Float32Array, name: string) {
  const file = new File(Paths.cache, name + '.wav')
  file.write(wav(samples))
  return file
}

export async function play(samples: Float32Array, loop: boolean, position = 0): Promise<Playback> {
  await configure()
  // Rotate the rendered cycle to keep the playhead near its previous beat
  // when changing a mix. This avoids seeking a player that is still loading.
  if (position > 0) {
    const rotated = new Float32Array(samples.length)
    const split = Math.round(position * RATE)
    rotated.set(samples.subarray(split))
    rotated.set(samples.subarray(0, split), samples.length - split)
    samples = rotated
  }
  const file = write(samples, 'play-' + Date.now() + '-' + sequence++)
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
  const file = write(samples, 'Layerplay-' + Date.now())
  try {
    await shareAsync(file.uri, { mimeType: 'audio/wav', UTI: 'com.microsoft.waveform-audio' })
  } finally {
    discard(file.uri)
  }
}
