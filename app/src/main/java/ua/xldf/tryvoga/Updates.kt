package ua.xldf.tryvoga

import android.content.ClipData
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings as SystemSettings
import androidx.core.content.FileProvider
import com.android.apksig.ApkVerifier
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URI
import java.security.MessageDigest
import kotlin.coroutines.coroutineContext

data class Release(val version: String, val code: Long, val size: Long, val sha256: String)
private const val MAX_APK = 25L * 1024 * 1024
private val versionFormat = Regex("[0-9]+\\.[0-9]+\\.[0-9]+")
private val checksumFormat = Regex("[a-fA-F0-9]{64}")

suspend fun findRelease(): Release? = withContext(Dispatchers.IO) {
    val origin = BuildConfig.UPDATES_URL
    require(isHttps(origin))
    val response = request("$origin/latest.json")
    checkResponse(response)
    val data = JSONObject(response.body)
    val release = Release(data.getString("version"), data.getLong("version_code"),
        data.getLong("size"), data.getString("sha256"))
    require(versionFormat.matches(release.version) && release.code > 0 &&
        release.size in 1..MAX_APK && checksumFormat.matches(release.sha256))
    release.takeIf { it.code > BuildConfig.VERSION_CODE && isNewer(it.version, BuildConfig.VERSION_NAME) }
}

suspend fun fetchUpdate(context: Context, release: Release, progress: (Int) -> Unit): File = withContext(Dispatchers.IO) {
    require(isHttps(BuildConfig.UPDATES_URL) && versionFormat.matches(release.version))
    val name = "Tryvoga-XLDF-${release.version}.apk"
    val directory = File(context.cacheDir, "updates").apply { mkdirs() }
    val file = File(directory, "Tryvoga-XLDF.apk")
    val temp = File.createTempFile("tryvoga-xldf-", ".apk", directory)
    val digest = MessageDigest.getInstance("SHA-256")
    try {
        val connection = URI("${BuildConfig.UPDATES_URL}/$name").toURL().openConnection() as HttpURLConnection
        try {
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 12_000
            connection.readTimeout = 18_000
            connection.setRequestProperty("Accept-Encoding", "identity")
            check(connection.responseCode == 200)
            val size = release.size
            val advertised = connection.contentLengthLong
            require(size in 1..MAX_APK && (advertised < 0 || advertised == size))
            var bytes = 0L
            var previous = -1
            connection.inputStream.use { source ->
                temp.outputStream().use { destination ->
                    val buffer = ByteArray(48 * 1024)
                    while (true) {
                        coroutineContext.ensureActive()
                        val count = source.read(buffer)
                        if (count < 0) break
                        bytes += count
                        require(bytes <= size)
                        digest.update(buffer, 0, count)
                        destination.write(buffer, 0, count)
                        val percent = (bytes * 100 / size).toInt().coerceAtMost(99)
                        if (percent != previous) {
                            previous = percent
                            progress(percent)
                        }
                    }
                }
            }
            require(bytes == size)
        } finally {
            connection.disconnect()
        }
        val actual = digest.digest().joinToString("") { "%02x".format(it.toInt() and 255) }
        require(actual.equals(release.sha256, ignoreCase = true))
        val verifier = ApkVerifier.Builder(temp).setMinCheckedPlatformVersion(26).build().verify()
        check(verifier.isVerified)
        val manager = context.packageManager
        @Suppress("DEPRECATION")
        val current = manager.getPackageInfo(context.packageName, if (Build.VERSION.SDK_INT >= 28)
            PackageManager.GET_SIGNING_CERTIFICATES else PackageManager.GET_SIGNATURES)
        @Suppress("DEPRECATION")
        val signatures = if (Build.VERSION.SDK_INT >= 28) current.signingInfo?.apkContentsSigners else current.signatures
        val installed = signatures.orEmpty().map { android.util.Base64.encodeToString(it.toByteArray(), android.util.Base64.NO_WRAP) }.toSet()
        val downloaded = verifier.signerCertificates.map { android.util.Base64.encodeToString(it.encoded, android.util.Base64.NO_WRAP) }.toSet()
        check(installed.isNotEmpty() && installed == downloaded)
        @Suppress("DEPRECATION")
        val candidate = manager.getPackageArchiveInfo(temp.absolutePath, 0) ?: error("Invalid APK")
        @Suppress("DEPRECATION")
        val code = if (Build.VERSION.SDK_INT >= 28) candidate.longVersionCode else candidate.versionCode.toLong()
        require(candidate.packageName == context.packageName && code == release.code &&
            code > BuildConfig.VERSION_CODE && candidate.versionName == release.version)
        check(temp.renameTo(file))
        progress(100)
        file
    } finally {
        temp.delete()
    }
}

fun installUpdate(context: Context, file: File): Boolean {
    if (!context.packageManager.canRequestPackageInstalls()) {
        context.startActivity(Intent(SystemSettings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}")))
        return false
    }
    val uri = FileProvider.getUriForFile(context, context.packageName + ".files", file)
    context.startActivity(Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
        .setFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        .apply { clipData = ClipData.newRawUri(context.getString(R.string.app_name), uri) })
    return true
}
