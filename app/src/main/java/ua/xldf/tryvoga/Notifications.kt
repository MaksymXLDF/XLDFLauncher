package ua.xldf.tryvoga

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.google.android.gms.tasks.Task
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlinx.coroutines.suspendCancellableCoroutine
import java.io.File
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

class TopicSync(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        val context = applicationContext
        val store = context.store
        if (FirebaseApp.getApps(context).isEmpty()) {
            store.firebase.value = "unconfigured"
            return Result.success()
        }
        return try {
            val messaging = FirebaseMessaging.getInstance()
            val settings = store.settings.value
            val desired = settings.desiredTopics(Geography.summary(context))
            val applied = store.prefs.getStringSet("topics", emptySet()).orEmpty().toMutableSet()
            messaging.isAutoInitEnabled = settings.notify
            if (desired.isEmpty() && applied.isEmpty()) {
                store.firebase.value = "idle"
                return Result.success()
            }
            val token = messaging.token.awaitResult()
            val savedToken = store.prefs.getString("topic_token", "")
            if (token != savedToken) {
                for (old in applied - desired) messaging.unsubscribeFromTopic(old).awaitResult()
                applied.clear()
                store.prefs.edit().putString("topic_token", token).remove("topics").apply()
            }
            for (topic in applied - desired) {
                messaging.unsubscribeFromTopic(topic).awaitResult()
                applied.remove(topic)
                store.prefs.edit().putStringSet("topics", applied.toSet()).apply()
            }
            for (topic in desired - applied) {
                messaging.subscribeToTopic(topic).awaitResult()
                applied.add(topic)
                store.prefs.edit().putStringSet("topics", applied.toSet()).apply()
            }
            store.firebase.value = "ready"
            Result.success()
        } catch (error: Exception) {
            if (error is kotlinx.coroutines.CancellationException) throw error
            store.firebase.value = "retry"
            Result.retry()
        }
    }

    companion object {
        fun enqueue(context: Context) {
            val work = OneTimeWorkRequestBuilder<TopicSync>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build()
            WorkManager.getInstance(context).enqueueUniqueWork("varta-topics", ExistingWorkPolicy.APPEND_OR_REPLACE, work)
        }
    }
}

private suspend fun <T> Task<T>.awaitResult(): T = suspendCancellableCoroutine { continuation ->
    addOnCompleteListener { task ->
        if (task.isSuccessful) continuation.resume(task.result)
        else continuation.resumeWithException(task.exception ?: IllegalStateException("Firebase task interrupted"))
    }
}

class AlertMessaging : FirebaseMessagingService() {
    override fun onNewToken(token: String) = TopicSync.enqueue(this)

    override fun onMessageReceived(message: RemoteMessage) {
        val payload = message.data
        val id = payload["id"]?.takeIf { it.matches(Regex("[a-z0-9-]{1,90}")) } ?: return
        val kind = payload["kind"]?.takeIf { it in setOf("start", "partial", "clear", "warning", "threat") } ?: return
        val at = payload["at"]?.toLongOrNull() ?: return
        val regionList = payload["regions"]
        if (regionList != null && kind != "threat") {
            val regions = regionList.split(",")
            if (regions.size !in 2..5) return
            val chosen = store.settings.value.alertRegions(Geography.summary(this))
            regions.mapNotNull { it.toIntOrNull() }.toSet().intersect(chosen).forEach { uid ->
                receive(payload, "$uid-$kind-$at", uid, at, kind)
            }
        } else {
            val uid = payload["uid"]?.toIntOrNull()?.takeIf { it > 0 } ?: return
            receive(payload, id, uid, at, kind)
        }
    }

    private fun receive(payload: Map<String, String>, id: String, uid: Int, at: Long, kind: String) {
        val type = payload["type"].orEmpty()
        val scope = payload["scope"]?.toIntOrNull() ?: uid
        val settings = store.settings.value
        if (!settings.notify) return
        val areas = Geography.summary(this)
        if (kind == "threat") {
            if (type !in settings.warnings || !settings.acceptsWarning(uid, scope, areas)) return
        } else if (uid !in settings.alertRegions(areas)) return
        val now = System.currentTimeMillis()
        val key = "notice_$uid"
        val dedup = noticeIdentity(id, kind, uid)
        val pref = store.prefs
        val seen = pref.getStringSet("seen_push", emptySet()).orEmpty().toMutableSet()
        if (seen.any { it.substringBefore('@') == dedup } || !isNoticeNew(at, if (kind == "threat") 0 else pref.getLong(key, 0), now)) return
        // Ignore an out-of-order warning if a newer verified status already excludes it.
        val snapshot = store.snapshot.value
        if (snapshot.fresh(now) && snapshot.stamp > at && kind != "threat") {
            val code = snapshot.states[uid]?.code
            if (code != null && code != "?" && (kind == "clear") != (code == "N")) return
        }
        seen.removeAll { record -> record.substringAfterLast('@').toLongOrNull()?.let { now - it > 600_000 } != false }
        seen.add("$dedup@$now")
        val edit = pref.edit().putStringSet("seen_push", seen)
        if (kind != "threat") edit.putLong(key, at)
        edit.apply()
        store.notice(at)
        val displayScope = if (kind == "threat" && uid in settings.savedRegions) uid else scope
        showNotice(this, settings, kind, uid, displayScope, type, at, dedup)
        RefreshWorker.enqueue(this)
    }
}

internal fun permitted(context: Context): Boolean =
    (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) ==
        PackageManager.PERMISSION_GRANTED) && NotificationManagerCompat.from(context).areNotificationsEnabled()

val builtinSounds = mapOf("siren" to R.raw.siren, "pulse" to R.raw.pulse, "clear" to R.raw.clear)
fun soundLabel(sound: String, en: Boolean) = when (sound) {
    "siren" -> tr(en, "Сирена", "Siren")
    "pulse" -> tr(en, "Імпульси", "Pulses")
    "clear" -> tr(en, "М’який сигнал", "Soft chime")
    "silent" -> tr(en, "Без звуку", "Silent")
    else -> tr(en, "Власний файл", "Custom file")
}

fun soundUri(context: Context, name: String): Uri? {
    val raw = builtinSounds[name]
    if (raw == null && !name.matches(Regex("custom_[a-f0-9]{24}"))) return null
    val directory = File(context.filesDir, "sounds").apply { mkdirs() }
    val file = File(directory, if (raw != null) "$name.wav" else name)
    if (raw != null && !file.isFile) {
        val temp = File.createTempFile("builtin-", ".tmp", directory)
        try {
            context.resources.openRawResource(raw).use { source -> temp.outputStream().use { source.copyTo(it) } }
            if (!temp.renameTo(file)) return null
        } finally {
            temp.delete()
        }
    }
    if (!file.isFile) return null
    val uri = FileProvider.getUriForFile(context, context.packageName + ".files", file)
    for (target in listOf("android", "com.android.systemui")) {
        runCatching { context.grantUriPermission(target, uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
    }
    return uri
}

private val soundAttributes = AudioAttributes.Builder()
    .setUsage(AudioAttributes.USAGE_NOTIFICATION_EVENT)
    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()

fun showNotice(
    context: Context, settings: Settings, kind: String, uid: Int = 0, scope: Int = 0,
    type: String = "", at: Long = System.currentTimeMillis(), id: String = "test",
) {
    if (!permitted(context)) return
    val test = kind.startsWith("test")
    val clear = kind == "clear" || kind == "test_end"
    val warning = kind == "threat" || kind == "warning"
    val en = settings.english
    val category = if (clear) "end" else if (warning) "threat" else "start"
    val sound = if (clear) settings.endSound else settings.startSound
    val channelId = "v1.$category.$sound." + if (settings.vibration) "vibe" else "quiet"
    val system = context.getSystemService(NotificationManager::class.java)
    val label = when (category) {
        "end" -> tr(en,"Відбій тривоги","Air raid all-clear")
        "threat" -> tr(en,"Повітряні загрози","Public air threat warnings")
        else -> tr(en,"Початок тривоги","Air raid alert")
    }
    val channel = NotificationChannel(channelId, "$label · ${soundLabel(sound,en)}", NotificationManager.IMPORTANCE_HIGH)
    channel.description = label
    channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    channel.enableVibration(settings.vibration)
    channel.setSound(soundUri(context, sound), soundAttributes)
    system.createNotificationChannel(channel)

    val area = Geography.summary(context)[scope.takeIf { scope > 0 } ?: uid]?.name(en)
        ?: Geography.summary(context)[uid]?.name(en)
        ?: tr(en,"Вибраний регіон","Selected region")
    val title = when (kind) {
        "test_end" -> tr(en,"Тест сповіщення про відбій","All-clear notification test")
        "test_start" -> tr(en,"Тест сповіщення про тривогу","Air raid notification test")
        "clear" -> tr(en,"Відбій повітряної тривоги","Air raid all-clear")
        "partial" -> tr(en,"Тривога в частині регіону","Air raid alert in part of the region")
        "warning" -> tr(en,"Попередження про повітряну загрозу","Air threat warning")
        "threat" -> threatName(type, en)
        else -> tr(en,"Повітряна тривога!","Air raid alert!")
    }
    val body = when {
        test -> tr(en,"Перевірка звуку та вібрації","Sound and vibration check")
        clear || warning -> area
        else -> area + " · " + tr(en,"Пройдіть в укриття","Go to shelter")
    }
    val tap = Intent(context, MainActivity::class.java).setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    val alertArea = if (kind == "threat" && scope > 0) scope else uid
    if (alertArea > 0) tap.putExtra("uid", alertArea)
    val notificationId = if (test || warning && kind == "threat") id.hashCode() else "area_$uid".hashCode()
    val action = PendingIntent.getActivity(context, notificationId, tap, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    val notice = NotificationCompat.Builder(context, channelId)
        .setSmallIcon(R.drawable.ic_bell)
        .setContentTitle(title).setContentText(body).setStyle(NotificationCompat.BigTextStyle().bigText(body))
        .setContentIntent(action).setAutoCancel(true).setWhen(at).setShowWhen(true)
        .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
        .setCategory(NotificationCompat.CATEGORY_ALARM)
        .build()
    try {
        system.notify(notificationId, notice)
    } catch (_: SecurityException) {
        // The permission can be revoked between checking it and posting.
    }
}
