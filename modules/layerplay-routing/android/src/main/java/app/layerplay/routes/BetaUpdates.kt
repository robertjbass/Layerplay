package app.layerplay.routes

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import java.io.File
import java.security.MessageDigest

// The store app never requests install permission. Only the separate beta ID
// can launch Android's installer, and only for a newer build signed by us.
internal object BetaUpdates {
  private const val ID = "app.layerplay.looper.beta"
  fun version(context: Context): String? =
    if (context.packageName == ID) context.packageManager.getPackageInfo(ID, 0).versionName else null

  fun requestSource(context: Context): Boolean {
    check(context.packageName == ID)
    if (Build.VERSION.SDK_INT < 26 || context.packageManager.canRequestPackageInstalls()) return true
    context.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$ID"))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    return false
  }

  @Suppress("DEPRECATION")
  private fun signers(info: PackageInfo) =
    if (Build.VERSION.SDK_INT >= 28) info.signingInfo?.apkContentsSigners?.toSet() else info.signatures?.toSet()

  @Suppress("DEPRECATION")
  fun install(context: Context, digest: String, version: String) {
    check(context.packageName == ID)
    val apk = File(context.cacheDir, "layerplay-update.apk")
    val hash = MessageDigest.getInstance("SHA-256")
    apk.inputStream().use { input ->
      val block = ByteArray(65536)
      while (true) {
        val n = input.read(block)
        if (n < 0) break
        hash.update(block, 0, n)
      }
    }
    check(hash.digest().joinToString("") { "%02x".format(it) } == digest) { "Download verification failed." }
    val pm = context.packageManager
    val flags = if (Build.VERSION.SDK_INT >= 28) PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES
    val installed = pm.getPackageInfo(ID, flags)
    val next = requireNotNull(pm.getPackageArchiveInfo(apk.absolutePath, flags)) { "Invalid APK." }
    check(next.packageName == ID && next.versionName == version && next.versionCode > installed.versionCode) {
      "This update does not match the installed beta or is older."
    }
    val trusted = signers(installed)
    check(!trusted.isNullOrEmpty() && trusted == signers(next)) { "The update has a different signer." }
    val uri = FileProvider.getUriForFile(context, "$ID.FileSystemFileProvider", apk)
    context.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
      .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK))
  }
}
