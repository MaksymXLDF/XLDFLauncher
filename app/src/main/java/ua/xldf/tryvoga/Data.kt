package ua.xldf.tryvoga

import android.app.Application
import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.google.firebase.FirebaseApp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URI
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

private const val MAX_FRESHNESS = 150_000L
const val WARNING_LIFETIME = 7_200_000L
const val NOTICE_LIFETIME = 240_000L

data class Alert(val code: String = "?", val started: Long = 0, val clear: Long = 0, val clearConfirmed: Boolean = false)
data class Warning(val id: String, val uid: Int, val kind: String, val published: Long, val updated: Long)
data class Snapshot(
    val stamp: Long = 0,
    val available: Boolean = false,
    val states: Map<Int, Alert> = emptyMap(),
    val warnings: List<Warning> = emptyList(),
    val warningsAvailable: Boolean = false,
    val pressure: Boolean = false,
    val maxAge: Long = MAX_FRESHNESS,
) {
    fun fresh(now: Long) = available && isFresh(stamp, now, maxAge)
    fun code(uid: Int, parent: Int, live: Boolean): Alert {
        if (!live) return states[uid]?.copy(code = "?", started = 0) ?: Alert()
        if (uid > 0) return states[uid] ?: Alert()
        val region = states[parent] ?: Alert()
        return if (region.code in setOf("R", "Y")) region.copy(clear = 0) else Alert()
    }

    companion object {
        fun decode(raw: String): Snapshot {
            val data = JSONObject(raw)
            require(data.getInt("v") == 1)
            val states = data.getJSONObject("s")
            val warnings = data.getJSONArray("w")
            return Snapshot(
                stamp = data.getLong("t"),
                available = data.getBoolean("ok"),
                states = states.keys().asSequence().mapNotNull { key ->
                    val uid = key.toIntOrNull() ?: return@mapNotNull null
                    val row = states.getJSONArray(key)
                    uid to Alert(row.getString(0), row.optLong(1), row.optLong(2), row.optBoolean(3))
                }.toMap(),
                warnings = List(warnings.length()) { n ->
                    val row = warnings.getJSONArray(n)
                    Warning(row.getString(0), row.getInt(1), row.getString(2), row.getLong(3), row.getLong(4))
                },
                warningsAvailable = data.optBoolean("ta"),
                pressure = data.optBoolean("b"),
                maxAge = data.optLong("max", MAX_FRESHNESS).coerceIn(30_000, MAX_FRESHNESS),
            )
        }
    }
}

internal fun isFresh(stamp: Long, now: Long, max: Long) = stamp > 0 && now - stamp in -5_000L..max

data class Settings(
    val oblast: Int = 31,
    val district: Int = 0,
    val extra: Set<Int> = emptySet(),
    val notify: Boolean = false,
    val warnings: Set<String> = emptySet(),
    val mapHidden: Set<String> = emptySet(),
    val startSound: String = "siren",
    val endSound: String = "clear",
    val vibration: Boolean = true,
    val theme: String = "system",
    val glass: Float = .85f,
    val motion: Boolean = true,
    val saver: Boolean = false,
    val lang: String = "system",
) {
    val primary get() = district.takeIf { it != 0 } ?: oblast
    val savedRegions get() = listOf(primary) + (extra - primary)
    val english get() = lang == "en" || lang == "system" && Locale.getDefault().language != "uk"

    fun withPrimary(area: AreaName) = copy(
        oblast = area.parent,
        district = if (area.level == 2) area.uid else 0,
        extra = (extra + primary) - area.uid,
    )

    fun alertRegions(areas: Map<Int, AreaName>): Set<Int> = savedRegions.mapTo(mutableSetOf()) { uid ->
        if (uid > 0) uid else areas[uid]?.parent ?: oblast
    }

    fun acceptsWarning(region: Int, scope: Int, areas: Map<Int, AreaName>): Boolean = savedRegions.any { uid ->
        val parent = areas[uid]?.parent ?: uid
        parent == region && (uid == region || scope == region || uid == scope)
    }

    fun desiredTopics(areas: Map<Int, AreaName>): Set<String> {
        if (!notify) return emptySet()
        val warningRegions = savedRegions.mapTo(mutableSetOf()) { areas[it]?.parent ?: it }.filter { it > 0 }
        return alertRegions(areas).map { "v1_a_$it" }.toSet() +
            warningRegions.flatMap { uid -> warnings.map { "v1_t_${uid}_$it" } }
    }

    fun encode() = JSONObject()
        .put("oblast", oblast).put("district", district).put("extra", JSONArray(extra.toList()))
        .put("notify", notify).put("warnings", JSONArray(warnings.toList())).put("hidden", JSONArray(mapHidden.toList()))
        .put("start", startSound).put("end", endSound).put("vibration", vibration)
        .put("theme", theme).put("glass", glass.toDouble()).put("motion", motion).put("saver", saver)
        .put("lang", lang).toString()

    companion object {
        fun decode(raw: String): Settings {
            val json = JSONObject(raw)
            fun strings(key: String): Set<String> = json.optJSONArray(key)?.let { array ->
                List(array.length()) { array.getString(it) }.toSet()
            }.orEmpty()
            return Settings(
                json.optInt("oblast", 31), json.optInt("district"),
                strings("extra").mapNotNull(String::toIntOrNull).toSet(), json.optBoolean("notify"),
                strings("warnings").intersect(threatKinds.toSet()), strings("hidden"),
                json.optString("start", "siren"), json.optString("end", "clear"), json.optBoolean("vibration", true),
                json.optString("theme", "system"),
                json.optDouble("glass", .85).toFloat(), json.optBoolean("motion", true),
                json.optBoolean("saver"), json.optString("lang", "system"),
            )
        }
    }
}

data class Connection(val state: String = "waiting", val retry: Long = 0)
data class Episode(val start: Long, val end: Long)
data class History(val rows: List<Episode>, val updated: Long)

class Store(private val context: Context) {
    internal val prefs = context.getSharedPreferences("varta", Context.MODE_PRIVATE)
    val endpoint = BuildConfig.WORKER_URL
    val settings = MutableStateFlow(runCatching { Settings.decode(prefs.getString("settings", "{}")!!) }.getOrDefault(Settings()))
    val snapshot = MutableStateFlow(
        if (prefs.getString("status_origin", null) == endpoint) {
            runCatching { Snapshot.decode(prefs.getString("snapshot", "")!!) }.getOrDefault(Snapshot())
        } else Snapshot(),
    )
    val pendingNotice = MutableStateFlow(prefs.getLong("pending_at", 0))
    val connection = MutableStateFlow(Connection())
    val firebase = MutableStateFlow("waiting")
    private val apiMutex = Mutex()
    private var lastRequest = 0L
    private var failures = 0

    fun change(transform: (Settings) -> Settings) {
        val old = settings.value
        val next = transform(old)
        if (old == next) return
        prefs.edit().putString("settings", next.encode()).apply()
        settings.value = next
        if (old.notify || next.notify) {
            val areas = Geography.summary(context)
            if (old.desiredTopics(areas) != next.desiredTopics(areas)) TopicSync.enqueue(context)
        }
    }

    fun notice(at: Long) {
        if (at > pendingNotice.value) {
            prefs.edit().putLong("pending_at", at).apply()
            pendingNotice.value = at
        }
    }

    suspend fun refresh(force: Boolean = false): Boolean = apiMutex.withLock {
        val origin = endpoint
        if (!isHttps(origin)) {
            connection.value = Connection("unconfigured")
            return@withLock false
        }
        val now = System.currentTimeMillis()
        if (now - lastRequest < 4_000 || !force && now < connection.value.retry) {
            return@withLock connection.value.state == "online"
        }
        try {
            val cachedTag = prefs.getString("etag", null).takeIf { snapshot.value.stamp > 0 }
            val result = withContext(Dispatchers.IO) {
                request("$origin/v1/status", cachedTag)
            }
            if (result.status == 304) require(snapshot.value.stamp > 0)
            else {
                checkResponse(result)
                val parsed = Snapshot.decode(result.body)
                snapshot.value = parsed
                prefs.edit().putString("status_origin", origin).putString("snapshot", result.body)
                    .putString("etag", result.etag).apply()
            }
            lastRequest = System.currentTimeMillis()
            failures = 0
            connection.value = Connection("online")
            true
        } catch (error: Exception) {
            if (error is kotlinx.coroutines.CancellationException) throw error
            lastRequest = System.currentTimeMillis()
            failures++
            val retry = maxOf(
                (error as? RequestFailure)?.retry ?: 0,
                (15_000L shl minOf(failures - 1, 5)).coerceAtMost(480_000),
            )
            connection.value = Connection("offline", now + retry)
            false
        }
    }

    fun cachedHistory(uid: Int): History? = runCatching {
        val key = "history_${endpoint.hashCode()}_$uid"
        decodeHistory(prefs.getString(key, "")!!, uid)
    }.getOrNull()

    suspend fun history(uid: Int, force: Boolean): History {
        val origin = endpoint
        check(isHttps(origin))
        val cached = cachedHistory(uid)
        if (!force && cached != null && System.currentTimeMillis() - cached.updated < 300_000) return cached
        val result = withContext(Dispatchers.IO) { request("$origin/v1/history?uid=$uid") }
        checkResponse(result)
        val data = decodeHistory(result.body, uid)
        prefs.edit().putString("history_${origin.hashCode()}_$uid", result.body).apply()
        return data
    }

    private fun decodeHistory(raw: String, uid: Int): History {
        val value = JSONObject(raw)
        require(value.getInt("uid") == uid)
        val rows = value.getJSONArray("rows")
        return History(List(rows.length()) {
            val row = rows.getJSONArray(it)
            Episode(row.getLong(0), row.getLong(1))
        }, value.getLong("t"))
    }
}

class TryvogaApp : Application() {
    lateinit var store: Store
        private set

    override fun onCreate() {
        super.onCreate()
        store = Store(this)
        if (FirebaseApp.getApps(this).isEmpty()) store.firebase.value = "unconfigured"
    }
}

internal val Context.store: Store get() = (applicationContext as TryvogaApp).store

class RefreshWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result {
        applicationContext.store.refresh(force = true)
        return Result.success()
    }

    companion object {
        fun enqueue(context: Context) {
            val task = OneTimeWorkRequestBuilder<RefreshWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build()
            WorkManager.getInstance(context).enqueueUniqueWork("refresh-from-push", ExistingWorkPolicy.KEEP, task)
        }
    }
}

internal fun isHttps(value: String): Boolean = runCatching {
    val uri = URI(value)
    uri.scheme == "https" && uri.host != null && uri.userInfo == null && uri.query == null && uri.fragment == null
}.getOrDefault(false)

data class HttpResult(val status: Int, val body: String, val etag: String?, val retry: Long)
class RequestFailure(status: Int, val retry: Long) : Exception("HTTP $status")
internal fun checkResponse(response: HttpResult) {
    if (response.status != 200) throw RequestFailure(response.status, response.retry)
}

internal fun request(url: String, tag: String? = null): HttpResult {
    val connection = URI(url).toURL().openConnection() as HttpURLConnection
    try {
        connection.instanceFollowRedirects = false
        connection.connectTimeout = 8_000
        connection.readTimeout = 8_000
        connection.setRequestProperty("Accept", "application/json")
        connection.setRequestProperty("User-Agent", "Tryvoga-XLDF/" + BuildConfig.VERSION_NAME)
        if (tag != null) connection.setRequestProperty("If-None-Match", tag)
        val status = connection.responseCode
        val body = if (status == 200) connection.inputStream.bufferedReader().use { reader ->
            val buffer = CharArray(4096)
            val text = StringBuilder()
            while (true) {
                val count = reader.read(buffer)
                if (count < 0) break
                require(text.length + count < 2_000_000)
                text.append(buffer, 0, count)
            }
            text.toString()
        } else ""
        return HttpResult(status, body, connection.getHeaderField("ETag"),
            (connection.getHeaderField("Retry-After")?.toLongOrNull() ?: 0).coerceIn(0, 1_800) * 1000)
    } finally {
        connection.disconnect()
    }
}

val kyiv: ZoneId = runCatching { ZoneId.of("Europe/Kyiv") }.getOrElse { ZoneId.of("Europe/Kiev") }
fun dateTime(ms: Long, english: Boolean): String = if (ms <= 0) "—" else {
    DateTimeFormatter.ofPattern(if (english) "dd MMM, HH:mm" else "dd.MM, HH:mm", if (english) Locale.ENGLISH else Locale.forLanguageTag("uk"))
        .withZone(kyiv).format(Instant.ofEpochMilli(ms))
}

fun elapsed(ms: Long): String {
    val seconds = (ms / 1000).coerceAtLeast(0)
    return "%02d:%02d:%02d".format(Locale.ROOT, seconds / 3600, seconds % 3600 / 60, seconds % 60)
}

internal fun versionParts(value: String): List<Int>? {
    val trimmed = value.removePrefix("v")
    if (!trimmed.matches(Regex("[0-9]+[.][0-9]+[.][0-9]+"))) return null
    return trimmed.split(".").map { it.toIntOrNull() ?: return null }
}

internal fun isNewer(latest: String, installed: String): Boolean {
    val remote = versionParts(latest) ?: return false
    val local = versionParts(installed) ?: return false
    return remote.zip(local).firstOrNull { it.first != it.second }?.let { it.first > it.second } ?: false
}

internal fun noticeIdentity(id: String, kind: String, uid: Int): String =
    if (kind == "threat" && id.matches(Regex("w-[0-9]+-[0-9]+"))) id.substringBeforeLast('-') + "-$uid" else id

internal fun isNoticeNew(at: Long, last: Long, now: Long) =
    at > last && now - at in -20_000L..NOTICE_LIFETIME

val threatKinds = listOf(
    "shahed", "drones", "cruise_missiles", "ballistic_missiles", "mig31k_departure",
    "guided_aerial_bombs", "strategic_aircraft_activity", "tactic_aircraft_activity",
    "unspecified_missiles", "air_defense", "unknown",
)
fun tr(en: Boolean, uk: String, english: String) = if (en) english else uk
fun threatName(kind: String, en: Boolean): String = when (kind) {
    "shahed" -> tr(en, "Shahed та ударні БпЛА", "Shahed and strike drones")
    "drones" -> tr(en, "БпЛА, тип не уточнено", "Drones, type unspecified")
    "cruise_missiles" -> tr(en, "Крилаті ракети", "Cruise missiles")
    "ballistic_missiles" -> tr(en, "Балістичні ракети", "Ballistic missiles")
    "mig31k_departure" -> tr(en, "Загроза застосування «Кинджалів»", "Kinzhal missile warning")
    "guided_aerial_bombs" -> tr(en, "Керовані авіабомби", "Guided aerial bombs")
    "strategic_aircraft_activity" -> tr(en, "Стратегічна авіація", "Strategic aviation warning")
    "tactic_aircraft_activity" -> tr(en, "Тактична авіація", "Tactical aviation warning")
    "unspecified_missiles" -> tr(en, "Ракетна загроза", "Missile warning")
    "air_defense" -> tr(en, "Повідомлення про ППО", "Air defence notice")
    else -> tr(en, "Інша небезпека", "Other threat")
}
