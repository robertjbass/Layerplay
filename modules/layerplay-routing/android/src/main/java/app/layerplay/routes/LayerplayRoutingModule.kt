package app.layerplay.routes

import android.annotation.SuppressLint
import android.content.Context
import android.media.*
import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import kotlin.concurrent.thread

private const val RATE = 48000

private fun AudioDeviceInfo.describe(): Map<String, String> {
  val name = when (type) {
    AudioDeviceInfo.TYPE_BUILTIN_MIC -> "Phone microphone"
    AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "Phone speaker"
    else -> productName.toString()
  }
  return mapOf("uid" to id.toString(), "name" to name)
}

// Expo's Android player and recorder don't expose AudioRouting. Own the two
// streams in the installed app so each can request a different device.
class LayerplayRoutingModule : Module() {
  private val context get() = requireNotNull(appContext.reactContext)
  private val manager get() = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
  private var mic: Capture? = null
  private var player: AudioTrack? = null
  @Volatile private var monitor: LayerMonitor? = null
  private var playingUri = ""
  private var prefix = 0

  private fun devices(input: Boolean) =
    manager.getDevices(if (input) AudioManager.GET_DEVICES_INPUTS else AudioManager.GET_DEVICES_OUTPUTS)
      .filter { it.type in setOf(
        AudioDeviceInfo.TYPE_BUILTIN_MIC, AudioDeviceInfo.TYPE_BUILTIN_SPEAKER,
        AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
        AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_ACCESSORY,
        AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLUETOOTH_A2DP,
        AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_BLE_SPEAKER,
        AudioDeviceInfo.TYPE_LINE_ANALOG, AudioDeviceInfo.TYPE_LINE_DIGITAL
      ) }

  private fun select(stream: AudioRouting, input: Boolean, uid: String) {
    if (uid.isEmpty()) return
    val device = devices(input).firstOrNull { it.id.toString() == uid }
      ?: error("Device disconnected. Find audio devices again.")
    check(stream.setPreferredDevice(device)) { "Device selection was declined by Android." }
  }

  override fun definition() = ModuleDefinition {
    Name("LayerplayRouting")
    Function("betaVersion") { BetaUpdates.version(context) }
    Function("requestInstallSource") { BetaUpdates.requestSource(context) }
    AsyncFunction("installBeta") { digest: String, version: String ->
      BetaUpdates.install(context, digest, version)
    }
    Function("inputs") { devices(true).map { it.describe() } }
    Function("outputs") { devices(false).map { it.describe() } }
    Function("current") {
      synchronized(this@LayerplayRoutingModule) {
        val active = mutableMapOf<String, Map<String,String>>()
        mic?.record?.routedDevice?.let { active["input"] = it.describe() }
        player?.routedDevice?.let { active["output"] = it.describe() }
        active
      }
    }

    AsyncFunction("openMic") { uid: String -> startCapture(uid) }
    AsyncFunction("openAcousticMic") { uid: String, check: Boolean -> startCapture(uid, true, check) }
    Function("micTime") { uri: String ->
      mic?.takeIf { it.uri == uri }?.seconds() ?: 0.0
    }
    Function("micLevel") { uri: String ->
      mic?.takeIf { it.uri == uri }?.peak?.getAndSet(0)?.div(32768.0) ?: 0.0
    }
    Function("finishMic") { uri: String ->
      mic?.takeIf { it.uri == uri }?.finish()
      Unit
    }
    Function("closeMic") { uri: String -> closeCapture(uri) }
    AsyncFunction("play") { uri: String, uid: String, loop: Boolean -> startPlayer(uri, uid, loop) }
    AsyncFunction("playLayers") { uri: String, uid: String, intro: Int, first: Int ->
      startPlayer(uri, uid, false, intro, first)
    }
    Function("align") { uri: String, frame: Int ->
      if (uri == playingUri) monitor?.origin = frame
      Unit
    }
    Function("position") { uri: String ->
      if (uri == playingUri) monitor?.failure?.let { throw it }
      if (uri == playingUri) ((player?.playbackHeadPosition ?: 0) - prefix).toDouble() / RATE else 0.0
    }
    Function("stop") { uri: String -> stopPlayer(uri) }
    OnDestroy {
      closeCapture(mic?.uri)
      stopPlayer(playingUri)
    }
  }

  @Synchronized
  @SuppressLint("MissingPermission") // JS requests RECORD_AUDIO before opening a stream.
  private fun startCapture(uid: String, acoustic: Boolean = false, probe: Boolean = false): String {
    closeCapture(mic?.uri)
    val min = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    check(min > 0) { "The microphone cannot record at 48 kHz." }
    val file = File.createTempFile("layerplay-", ".pcm", context.cacheDir)
    try {
      val record = AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, RATE,
        AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(min * 2, 8192))
      try {
        select(record, true, uid)
        record.startRecording()
        check(record.recordingState == AudioRecord.RECORDSTATE_RECORDING) { "Microphone unavailable." }
        val capture = Capture(record, file, acoustic, probe)
        if (probe) {
          // Give the input clock a head start, even on a cold audio route.
          val until = android.os.SystemClock.elapsedRealtime() + 450
          while (capture.frames() < 1920 && android.os.SystemClock.elapsedRealtime() < until) {
            android.os.SystemClock.sleep(5)
          }
        }
        mic = capture
        return capture.uri
      } catch (error: Throwable) {
        record.release()
        throw error
      }
    } catch (error: Throwable) {
      file.delete()
      throw error
    }
  }

  @Synchronized
  private fun closeCapture(uri: String?) {
    val capture = mic ?: return
    if (capture.uri != uri) return
    mic = null
    capture.close()
  }

  @Synchronized
  private fun startPlayer(uri: String, uid: String, loop: Boolean, intro: Int? = null, first: Int = 0) {
    stopPlayer(playingUri)
    // Input is always the mono PCM16 WAV from Layerplay's own encoder.
    val source = File(requireNotNull(Uri.parse(uri).path)).readBytes()
    val capture = mic
    val acoustic = capture?.cleanFile != null
    val probe = if (acoustic && capture?.needsCheck == true) AcousticEcho.probe() else null
    prefix = probe?.size ?: 0
    val bytes = if (probe != null && intro == null) {
      ByteArray(source.size + 2 * prefix).also { out ->
        source.copyInto(out, 44 + 2 * prefix, 44)
        for (i in probe.indices) {
          out[44+i*2] = probe[i].toByte()
          out[45+i*2] = (probe[i].toInt() shr 8).toByte()
        }
      }
    } else source
    val size = bytes.size - 44
    if (acoustic && intro == null) {
      for (i in 44+2*prefix until bytes.size step 2) {
        val x = AcousticEcho.attenuate((bytes[i].toInt() and 255) or (bytes[i+1].toInt() shl 8))
        bytes[i] = x.toByte()
        bytes[i+1] = (x.toInt() shr 8).toByte()
      }
    }
    val bufferSize = if (intro == null) size else maxOf(8192,
      AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT) * 2)
    val track = AudioTrack.Builder()
      .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
        .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
      .setAudioFormat(AudioFormat.Builder().setSampleRate(RATE).setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
        .setEncoding(AudioFormat.ENCODING_PCM_16BIT).build())
      .setTransferMode(if (intro == null) AudioTrack.MODE_STATIC else AudioTrack.MODE_STREAM)
      .setBufferSizeInBytes(bufferSize).build()
    try {
      select(track, false, uid)
      if (intro == null) check(track.write(bytes, 44, size) == size) { "Unable to load loop." }
      if (loop) check(track.setLoopPoints(prefix, size / 2, -1) == AudioTrack.SUCCESS) { "Unable to loop playback." }
      val echo = if (acoustic && capture != null) {
        capture.needsCheck = false
        AcousticEcho(bytes, loop, intro != null, capture.frames(), probe != null).also { capture.echo = it }
      } else null
      if (intro != null) {
        require(intro in 0 until size / 2 && first in 0 until size / 2)
        monitor = LayerMonitor(track, bytes, capture?.cleanFile ?: requireNotNull(mic).file, intro, first, echo, probe)
      }
      track.play()
      player = track
      playingUri = uri
    } catch (error: Throwable) {
      monitor?.close()
      monitor = null
      track.release()
      throw error
    }
  }

  @Synchronized
  private fun stopPlayer(uri: String) {
    if (uri != playingUri) return
    monitor?.close()
    monitor = null
    player?.release()
    player = null
    mic?.echo = null
    prefix = 0
    playingUri = ""
  }
}

private class Capture(val record: AudioRecord, val file: File, acoustic: Boolean, var needsCheck: Boolean) {
  val cleanFile = if (acoustic) File(file.path + ".clean") else null
  @Volatile var echo: AcousticEcho? = null
  fun frames() = bytes / 2
  val uri = Uri.fromFile(file).toString()
  val peak = java.util.concurrent.atomic.AtomicInteger(0)
  @Volatile private var running = true
  @Volatile private var bytes = 0L
  @Volatile private var failure: Throwable? = null
  private val writer = thread(name = "Layerplay capture") {
    try {
      file.outputStream().use { out ->
        cleanFile?.outputStream().use { cleaned ->
          val block = ByteArray(960)
          val filtered = ByteArray(960)
          while (running) {
            val n = record.read(block, 0, block.size)
            if (n > 0) {
              out.write(block, 0, n)
              if (cleaned != null) {
                val processor = echo
                processor?.process(block, filtered, n, frames())
                cleaned.write(if (processor == null) block else filtered, 0, n)
              }
              bytes += n
              var level = 0
              for (i in 0 until n - 1 step 2) {
                val sample = (block[i].toInt() and 255) or (block[i+1].toInt() shl 8)
                level = maxOf(level, kotlin.math.abs(sample))
              }
              if (level > peak.get()) peak.set(level)
            } else if (running) error("Microphone disconnected.")
          }
        }
      }
    } catch (error: Throwable) {
      if (running) failure = error
    }
  }

  fun seconds(): Double {
    failure?.let { throw it }
    return bytes.toDouble() / (RATE * 2)
  }

  private fun stop() {
    if (!running) return
    running = false
    runCatching { record.stop() }
    writer.join(1000)
  }

  fun finish() {
    stop()
    failure?.let { throw it }
    check(!writer.isAlive) { "Microphone did not finish." }
  }

  fun close() {
    stop()
    record.release()
    cleanFile?.delete()
    file.delete()
  }
}
