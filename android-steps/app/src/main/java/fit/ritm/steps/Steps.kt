package fit.ritm.steps

import android.content.Context
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.HealthConnectFeatures
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.StepsRecord
import androidx.health.connect.client.records.metadata.DataOrigin
import androidx.health.connect.client.request.AggregateGroupByPeriodRequest
import androidx.health.connect.client.time.TimeRangeFilter
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.time.LocalDate
import java.time.Period

/** Saved settings: which profile and which Google Script to send steps to. */
class Store(context: Context) {
    private val prefs = context.getSharedPreferences("ritm-steps", Context.MODE_PRIVATE)
    var url: String
        get() = prefs.getString("url", "") ?: ""
        set(v) = prefs.edit().putString("url", v).apply()
    var key: String
        get() = prefs.getString("key", "") ?: ""
        set(v) = prefs.edit().putString("key", v).apply()
    var profile: String
        get() = prefs.getString("profile", "daniil") ?: "daniil"
        set(v) = prefs.edit().putString("profile", v).apply()
    var lastSync: Long
        get() = prefs.getLong("lastSync", 0)
        set(v) = prefs.edit().putLong("lastSync", v).apply()
    var lastError: String
        get() = prefs.getString("lastError", "") ?: ""
        set(v) = prefs.edit().putString("lastError", v).apply()
    var lastDays: String
        get() = prefs.getString("lastDays", "") ?: ""
        set(v) = prefs.edit().putString("lastDays", v).apply()

    val connected get() = url.startsWith("https://script.google.com/") && key.length >= 16
    val personName get() = if (profile == "nastya") "Настя" else "Даниил"

    /** Accepts the code from the table menu «Ритм» → «Код подключения»: https://…/exec#key */
    fun setCode(code: String): Boolean {
        val c = code.trim()
        val i = c.indexOf('#')
        if (i < 0) return false
        val u = c.substring(0, i).trim()
        val k = c.substring(i + 1).trim()
        if (!u.startsWith("https://script.google.com/") || k.length < 16) return false
        url = u; key = k
        return true
    }
}

data class Day(val date: String, val steps: Long)

object Steps {
    /** Mi Fitness package names (international and Chinese builds). */
    private val MI_FITNESS = setOf(DataOrigin("com.xiaomi.wearable"), DataOrigin("com.mi.health"))

    val READ = HealthPermission.getReadPermission(StepsRecord::class)
    const val BACKGROUND = HealthPermission.PERMISSION_READ_HEALTH_DATA_IN_BACKGROUND

    fun available(context: Context) =
        HealthConnectClient.getSdkStatus(context) == HealthConnectClient.SDK_AVAILABLE

    fun client(context: Context) = HealthConnectClient.getOrCreate(context)

    fun backgroundSupported(client: HealthConnectClient) =
        client.features.getFeatureStatus(HealthConnectFeatures.FEATURE_READ_HEALTH_DATA_IN_BACKGROUND) ==
            HealthConnectFeatures.FEATURE_STATUS_AVAILABLE

    suspend fun wanted(client: HealthConnectClient): Set<String> =
        if (backgroundSupported(client)) setOf(READ, BACKGROUND) else setOf(READ)

    suspend fun canRead(client: HealthConnectClient) =
        client.permissionController.getGrantedPermissions().contains(READ)

    /** Daily totals for the last [days] days. Mi Fitness first; if it has written nothing, all sources. */
    suspend fun daily(client: HealthConnectClient, days: Int = 7): Pair<List<Day>, String> {
        val today = LocalDate.now()
        val start = today.minusDays((days - 1).toLong()).atStartOfDay()
        val end = today.plusDays(1).atStartOfDay()
        suspend fun read(origins: Set<DataOrigin>) = client.aggregateGroupByPeriod(
            AggregateGroupByPeriodRequest(
                metrics = setOf(StepsRecord.COUNT_TOTAL),
                timeRangeFilter = TimeRangeFilter.between(start, end),
                timeRangeSlicer = Period.ofDays(1),
                dataOriginFilter = origins
            )
        ).map { Day(it.startTime.toLocalDate().toString(), it.result[StepsRecord.COUNT_TOTAL] ?: 0L) }

        var list = read(MI_FITNESS)
        var source = "Mi Fitness"
        if (list.all { it.steps == 0L }) {
            list = read(emptySet())
            source = "Health Connect"
        }
        val todayText = today.toString()
        return list.filter { it.steps > 0 || it.date == todayText } to source
    }

    /** Sends daily totals to the Ritm Google Script. Returns the script's JSON answer. */
    suspend fun send(store: Store, days: List<Day>, source: String): JSONObject = withContext(Dispatchers.IO) {
        val body = JSONObject()
            .put("op", "steps").put("key", store.key).put("profile", store.profile).put("source", source)
            .put("days", JSONArray().apply { days.forEach { put(JSONObject().put("date", it.date).put("steps", it.steps)) } })
            .toString().toByteArray(Charsets.UTF_8)
        var conn = (URL(store.url).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"; doOutput = true; instanceFollowRedirects = false
            connectTimeout = 20000; readTimeout = 30000
            setRequestProperty("Content-Type", "text/plain;charset=utf-8")
        }
        conn.outputStream.use { it.write(body) }
        var code = conn.responseCode
        var hops = 0
        // Google answers a POST with a redirect to the result page, which must be fetched with GET.
        while (code in 301..308 && hops < 5) {
            val next = URL(conn.url, conn.getHeaderField("Location"))
            conn.disconnect()
            conn = (next.openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false; connectTimeout = 20000; readTimeout = 30000
            }
            code = conn.responseCode
            hops++
        }
        if (code != 200) throw Exception("Таблица ответила с ошибкой $code")
        val text = conn.inputStream.bufferedReader().use { it.readText() }
        conn.disconnect()
        val json = try { JSONObject(text) } catch (e: Exception) { throw Exception("Таблица вернула неожиданный ответ") }
        when (json.optString("error")) {
            "" -> json
            "AUTH" -> throw Exception("Код подключения не подходит. Подключите помощника заново из «Ритма».")
            "NOSHEET" -> throw Exception("В таблице нет листа «Шаги" + (if (store.profile == "nastya") " · Настя" else "") + "».")
            "BUSY" -> throw Exception("Таблица занята, попробую позже.")
            else -> throw Exception("Таблица не приняла шаги (${json.optString("error")}).")
        }
    }

    /** Full cycle: read Health Connect and send. Remembers the result for the screen. */
    suspend fun sync(context: Context): List<Day> {
        val store = Store(context)
        if (!store.connected) throw Exception("Помощник не подключён к «Ритму».")
        if (!available(context)) throw Exception("Health Connect недоступен на этом телефоне.")
        val client = client(context)
        if (!canRead(client)) throw Exception("Нет доступа к шагам. Нажмите «Разрешить доступ к шагам».")
        try {
            val (days, source) = daily(client)
            send(store, days, source)
            store.lastSync = System.currentTimeMillis()
            store.lastError = ""
            store.lastDays = days.joinToString(";") { "${it.date}=${it.steps}" } + "|" + source
            return days
        } catch (e: Exception) {
            store.lastError = e.message ?: "Не удалось отправить шаги."
            throw e
        }
    }
}
