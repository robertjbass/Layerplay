package app.layerplay.routes

import android.media.AudioTrack
import android.os.Process
import java.io.File
import java.io.RandomAccessFile
import kotlin.concurrent.thread

// Count and backing share a single output stream. Read the previous lap in
// small blocks from the recorder's PCM, leaving JS free to save each take.
// The ring only contains previous passes, never live microphone monitoring.
internal class LayerMonitor(
  private val track: AudioTrack,
  private val wav: ByteArray,
  private val recording: File,
  private val intro: Int,
  private val first: Int,
  private val echo: AcousticEcho?,
  private val checkSignal: ShortArray?
) {
  @Volatile private var running = true
  @Volatile var origin: Int? = null
  @Volatile var failure: Throwable? = null
    private set
  private val length = (wav.size - 44) / 2 - intro
  private val worker = thread(name = "Layerplay backing") {
    try {
      Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO)
      RandomAccessFile(recording, "r").use { pcm ->
        val ring = ShortArray(length)
        val block = ShortArray(480)
        val previous = ByteArray(block.size * 2)
        if (checkSignal != null) {
          echo?.publish(checkSignal, checkSignal.size)
          check(track.write(checkSignal, 0, checkSignal.size, AudioTrack.WRITE_BLOCKING) == checkSignal.size) {
            "Sound check interrupted."
          }
        }
        var frame = first.toLong()
        while (running) {
          val pos = if (frame < intro) frame.toInt() else intro + ((frame - intro) % length).toInt()
          val count = minOf(block.size, if (pos < intro) intro - pos else intro + length - pos)
          val from = frame - length
          val sync = origin
          var read = 0
          var skip = count
          if (sync != null && pos >= intro) {
            skip = maxOf(0L, maxOf(first, intro).toLong() - from, -sync.toLong() - from).coerceAtMost(count.toLong()).toInt()
            if (skip < count) {
              pcm.seek((sync + from + skip) * 2L)
              read = maxOf(0, pcm.read(previous, 0, (count - skip) * 2) / 2)
            }
          }
          for (i in 0 until count) {
            val j = pos + i - intro
            if (i >= skip && i < skip + read) {
              ring[j] = clipped(ring[j].toInt() + sample(previous, (i - skip) * 2))
            }
            val mixed = sample(wav, 44 + (pos+i)*2) + if (j < 0) 0 else ring[j].toInt()
            block[i] = if (echo == null) clipped(mixed) else AcousticEcho.attenuate(mixed)
          }
          echo?.publish(block, count)
          var sent = 0
          while (running && sent < count) {
            val written = track.write(block, sent, count - sent, AudioTrack.WRITE_BLOCKING)
            check(written > 0) { "Backing output interrupted." }
            sent += written
          }
          frame += count
        }
      }
    } catch (e: Throwable) {
      if (running) failure = e
    }
  }

  fun close() {
    running = false
    runCatching { track.pause() }
    worker.join(500)
  }

  private fun clipped(sample: Int) = sample.coerceIn(-32768,32767).toShort()
  private fun sample(bytes: ByteArray, i: Int) = (bytes[i].toInt() and 255) or (bytes[i+1].toInt() shl 8)
}
