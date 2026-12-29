package com.joylee.fetalmovementtracker.data

import android.content.Context
import android.content.SharedPreferences
import com.joylee.fetalmovementtracker.util.TimeUtils
import org.json.JSONArray
import org.json.JSONObject
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.util.UUID
import java.util.concurrent.CopyOnWriteArraySet
import kotlin.math.max
import kotlin.math.min

data class KickRecord(
    val id: String,
    val timestamp: String,
    val dateKey: String,
    val type: String = "kick",
    val feeling: String,
    val intensity: String,
    val burstCount: Int = 1,
    val tags: List<String> = emptyList(),
    val memo: String,
    val gestationalWeek: Int? = null,
    val gestationalDay: Int? = null,
    val sessionId: String? = null,
    val source: String
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("timestamp", timestamp)
        put("dateKey", dateKey)
        put("type", type)
        put("feeling", feeling)
        put("intensity", intensity)
        put("burstCount", burstCount)
        put("tags", JSONArray().apply { tags.forEach { put(it) } })
        put("memo", memo)
        if (gestationalWeek != null) put("gestationalWeek", gestationalWeek) else put("gestationalWeek", JSONObject.NULL)
        if (gestationalDay != null) put("gestationalDay", gestationalDay) else put("gestationalDay", JSONObject.NULL)
        if (sessionId != null) put("sessionId", sessionId) else put("sessionId", JSONObject.NULL)
        put("source", source)
    }

    companion object {
        fun fromJson(obj: JSONObject?): KickRecord? {
            if (obj == null) return null
            val timestamp = obj.optString("timestamp", "")
            val tsMs = TimeUtils.parseIsoMillis(timestamp) ?: return null
            val id = obj.optString("id", "").ifBlank { UUID.randomUUID().toString() }
            val dateKey = obj.optString("dateKey", "").let {
                if (Regex("^\\d{4}-\\d{2}-\\d{2}$").matches(it)) it else TimeUtils.formatLocalDateKey(tsMs)
            }
            val type = obj.optString("type", "kick").let {
                if (it in listOf("kick", "roll", "hiccup")) it else "kick"
            }
            val defaultFeeling = when (type) {
                "hiccup" -> "딸꾹질"
                "roll" -> "꾸물"
                else -> "톡톡"
            }
            val feeling = obj.optString("feeling", defaultFeeling).let {
                if (it in listOf("보글보글", "톡톡", "꾸물", "쿵", "딸꾹질")) it else defaultFeeling
            }
            val intensity = obj.optString("intensity", "보통").let {
                if (it in listOf("약함", "보통", "강함", "-")) it else if (type == "hiccup") "-" else "보통"
            }
            val burstCount = max(1, obj.optInt("burstCount", 1))
            val tagsArr = obj.optJSONArray("tags")
            val tags = buildList {
                if (tagsArr != null) {
                    for (i in 0 until tagsArr.length()) {
                        val t = tagsArr.optString(i, "")
                        if (t.isNotBlank()) add(t)
                    }
                }
            }
            val memo = obj.optString("memo", "").take(120)
            val gestationalWeek = if (obj.has("gestationalWeek") && !obj.isNull("gestationalWeek")) obj.optInt("gestationalWeek") else null
            val gestationalDay = if (obj.has("gestationalDay") && !obj.isNull("gestationalDay")) obj.optInt("gestationalDay") else null
            val sessionId = if (obj.has("sessionId") && !obj.isNull("sessionId")) obj.optString("sessionId", "").ifBlank { null } else null
            val source = obj.optString("source", "manual").let {
                if (it in listOf("manual", "session", "widget")) it else "manual"
            }
            return KickRecord(
                id = id,
                timestamp = TimeUtils.toIsoUtc(tsMs),
                dateKey = dateKey,
                type = type,
                feeling = feeling,
                intensity = intensity,
                burstCount = burstCount,
                tags = tags,
                memo = memo,
                gestationalWeek = gestationalWeek,
                gestationalDay = gestationalDay,
                sessionId = sessionId,
                source = source
            )
        }
    }
}

data class SessionRecord(
    val id: String,
    val startedAt: String,
    val completedAt: String,
    val durationSec: Int,
    val kicksCount: Int,
    val status: String = "completed"
) {
    fun toJson(): JSONObject = JSONObject().apply {
        put("id", id)
        put("startedAt", startedAt)
        put("completedAt", completedAt)
        put("durationSec", durationSec)
        put("kicksCount", kicksCount)
        put("recordedCount", kicksCount)
        put("targetCount", 10)
        put("status", status)
    }

    companion object {
        fun fromJson(obj: JSONObject?): SessionRecord? {
            if (obj == null) return null
            val completedRaw = obj.optString("completedAt", "").ifBlank { obj.optString("endTime", "") }
            val completedMs = TimeUtils.parseIsoMillis(completedRaw) ?: return null
            val startedRaw = obj.optString("startedAt", "")
            val startedMs = TimeUtils.parseIsoMillis(startedRaw) ?: completedMs
            val id = obj.optString("id", "").ifBlank { UUID.randomUUID().toString() }
            val durationSec = max(1, obj.optInt("durationSec", 1))
            val kicksCount = if (obj.has("recordedCount")) {
                obj.optInt("recordedCount", 10)
            } else {
                obj.optInt("kicksCount", 10)
            }
            val status = obj.optString("status", if (kicksCount >= 10) "completed" else "incomplete_alert").let {
                if (it in listOf("completed", "incomplete_alert")) it else "completed"
            }
            return SessionRecord(
                id = id,
                startedAt = TimeUtils.toIsoUtc(startedMs),
                completedAt = TimeUtils.toIsoUtc(completedMs),
                durationSec = durationSec,
                kicksCount = kicksCount,
                status = status
            )
        }
    }
}

data class NativePrefs(
    val alertThresholdHours: Int = 4,
    val nativeNotifyEnabled: Boolean = true,
    val morningReminderEnabled: Boolean = true,
    val morningReminderHour: Int = 7,
    val morningReminderMinute: Int = 30,
    val edd: String = "",
    val babyNickname: String = "",
    val sleepEnabled: Boolean = true,
    val sleepStart: String = "23:00",
    val sleepEnd: String = "07:30",
    val theme: String = FetalMovementRepository.DEFAULT_THEME
) {
    fun getMorningReminderHourMinute(): Pair<Int, Int> {
        val parts = sleepEnd.split(":")
        if (parts.size == 2) {
            val h = parts[0].toIntOrNull()
            val m = parts[1].toIntOrNull()
            if (h != null && m != null && h in 0..23 && m in 0..59) {
                return h to m
            }
        }
        return morningReminderHour.coerceIn(0, 23) to morningReminderMinute.coerceIn(0, 59)
    }

    fun toJson(): JSONObject = JSONObject().apply {
        put("alertThresholdHours", alertThresholdHours)
        put("nativeNotifyEnabled", nativeNotifyEnabled)
        put("morningReminderEnabled", morningReminderEnabled)
        put("morningReminderHour", morningReminderHour.coerceIn(0, 23))
        put("morningReminderMinute", morningReminderMinute.coerceIn(0, 59))
        put("edd", edd)
        put("babyNickname", babyNickname)
        put("sleepEnabled", sleepEnabled)
        put("sleepStart", sleepStart)
        put("sleepEnd", sleepEnd)
        put("theme", FetalMovementRepository.normalizeTheme(theme))
    }
}

data class InactivityStatus(
    val todayCount: Int,
    val latestKick: KickRecord?,
    val latestKickMs: Long?,
    val elapsedMs: Long,
    val elapsedText: String,
    val lastClockText: String,
    val thresholdHours: Int,
    val isOverdue: Boolean,
    val cycleKey: String,
    val hasWatchBaseline: Boolean,
    val babyNickname: String = "",
    val gestationalAgeText: String? = null,
    val theme: String = FetalMovementRepository.DEFAULT_THEME
)

class FetalMovementRepository private constructor(context: Context) {

    private val prefs: SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    private val lock = Any()
    private val listeners = CopyOnWriteArraySet<() -> Unit>()

    fun addChangeListener(listener: () -> Unit) {
        listeners.add(listener)
    }

    fun removeChangeListener(listener: () -> Unit) {
        listeners.remove(listener)
    }

    private fun notifyListeners() {
        listeners.forEach { listener ->
            try {
                listener()
            } catch (_: Exception) {
            }
        }
    }

    fun markWatchStartedToday(nowMs: Long = System.currentTimeMillis()) {
        synchronized(lock) {
            val todayKey = TimeUtils.formatLocalDateKey(nowMs)
            val savedDate = prefs.getString(KEY_WATCH_DATE, "")
            val savedStart = prefs.getLong(KEY_WATCH_STARTED_MS, 0L)
            if (savedDate != todayKey || savedStart <= 0L) {
                prefs.edit()
                    .putString(KEY_WATCH_DATE, todayKey)
                    .putLong(KEY_WATCH_STARTED_MS, nowMs)
                    .commit()
            }
        }
    }

    fun getWatchStartedMsToday(nowMs: Long = System.currentTimeMillis()): Long {
        synchronized(lock) {
            val todayKey = TimeUtils.formatLocalDateKey(nowMs)
            return if (prefs.getString(KEY_WATCH_DATE, "") == todayKey) {
                prefs.getLong(KEY_WATCH_STARTED_MS, 0L)
            } else {
                0L
            }
        }
    }

    fun hasAskedNotificationPermission(): Boolean =
        prefs.getBoolean(KEY_ASKED_NOTIFICATION_PERM, false)

    fun setAskedNotificationPermission(asked: Boolean = true) {
        prefs.edit().putBoolean(KEY_ASKED_NOTIFICATION_PERM, asked).apply()
    }

    fun getLastNotifiedCycleKey(): String? =
        prefs.getString(KEY_LAST_NOTIFIED_CYCLE, null)

    fun setLastNotifiedCycleKey(cycleKey: String) {
        synchronized(lock) {
            prefs.edit().putString(KEY_LAST_NOTIFIED_CYCLE, cycleKey).commit()
        }
    }

    fun getLastMorningNotifiedDateKey(): String? =
        prefs.getString(KEY_LAST_MORNING_NOTIFIED_DATE, null)

    fun setLastMorningNotifiedDateKey(dateKey: String) {
        synchronized(lock) {
            prefs.edit().putString(KEY_LAST_MORNING_NOTIFIED_DATE, dateKey).commit()
        }
    }

    fun getLastSyncedKickTimestampMs(): Long =
        prefs.getLong(KEY_LAST_SYNCED_KICK_MS, 0L)

    fun hasValidKickToday(nowMs: Long = System.currentTimeMillis()): Boolean {
        synchronized(lock) {
            val todayKey = TimeUtils.formatLocalDateKey(nowMs)
            val (kicks, _) = readDataLocked()
            val hasInRepo = kicks.any { it.type != "hiccup" && it.dateKey == todayKey }
            if (hasInRepo) return true

            val syncedLastMs = prefs.getLong(KEY_LAST_SYNCED_KICK_MS, 0L)
            return syncedLastMs > 0L && TimeUtils.formatLocalDateKey(syncedLastMs) == todayKey
        }
    }

    fun updateMorningReminderSettings(
        hour: Int,
        minute: Int,
        enabled: Boolean,
        babyName: String,
        lastKickTimestampMs: Long
    ) {
        synchronized(lock) {
            val safeHour = hour.coerceIn(0, 23)
            val safeMinute = minute.coerceIn(0, 59)
            val formattedWake = "${safeHour.toString().padStart(2, '0')}:${safeMinute.toString().padStart(2, '0')}"
            val current = readPrefsLocked()
            val cleanedNickname = babyName.trim().let {
                if (it == "우리 아기") current.babyNickname else it.take(20)
            }
            val updated = current.copy(
                morningReminderEnabled = enabled,
                morningReminderHour = safeHour,
                morningReminderMinute = safeMinute,
                sleepEnd = formattedWake,
                babyNickname = cleanedNickname
            )
            prefs.edit()
                .putString(KEY_PREFS_JSON, updated.toJson().toString())
                .putLong(KEY_LAST_SYNCED_KICK_MS, max(0L, lastKickTimestampMs))
                .commit()
        }
    }

    fun getPrefs(): NativePrefs {
        synchronized(lock) {
            return readPrefsLocked()
        }
    }

    fun getTheme(): String {
        return normalizeTheme(getPrefs().theme)
    }

    fun addWidgetKick(nowMs: Long = System.currentTimeMillis()): KickRecord {
        lateinit var record: KickRecord
        synchronized(lock) {
            val currentPrefs = readPrefsLocked()
            val ga = computeGestationalAge(nowMs, currentPrefs.edd)
            record = KickRecord(
                id = UUID.randomUUID().toString(),
                timestamp = TimeUtils.toIsoUtc(nowMs),
                dateKey = TimeUtils.formatLocalDateKey(nowMs),
                type = "kick",
                feeling = "톡톡",
                intensity = "보통",
                burstCount = 1,
                tags = emptyList(),
                memo = "",
                gestationalWeek = ga?.first,
                gestationalDay = ga?.second,
                source = "widget"
            )
            val (kicks, sessions) = readDataLocked()
            val updatedKicks = (kicks + record)
                .distinctBy { it.id }
                .sortedBy { TimeUtils.parseIsoMillis(it.timestamp) ?: 0L }

            val pending = readPendingWidgetKicksLocked()
            val updatedPending = (pending + record).distinctBy { it.id }

            saveDataLocked(updatedKicks, sessions, updatedPending)
            prefs.edit().putLong(KEY_LAST_SYNCED_KICK_MS, nowMs).commit()
        }
        notifyListeners()
        return record
    }

    fun syncDataFromWeb(jsonStr: String, mode: String) {
        val obj = try {
            JSONObject(jsonStr)
        } catch (_: Exception) {
            return
        }

        val webKicks = parseKicksArray(obj.optJSONArray("kicks"))
        val webSessions = parseSessionsArray(obj.optJSONArray("sessions"))
        val ackedArray = obj.optJSONArray("ackedWidgetKickIds")
        val ackedIds = buildSet {
            if (ackedArray != null) {
                for (i in 0 until ackedArray.length()) {
                    val id = ackedArray.optString(i, "")
                    if (id.isNotBlank()) add(id)
                }
            }
        }

        synchronized(lock) {
            val (existingKicks, existingSessions) = readDataLocked()
            val pending = readPendingWidgetKicksLocked()
            val webKickIds = webKicks.map { it.id }.toSet()

            val remainingPending = pending.filter { item ->
                item.id !in ackedIds && (mode != "merge" || item.id !in webKickIds)
            }

            val mergedKicks = if (mode == "replace") {
                val map = LinkedHashMap<String, KickRecord>()
                webKicks.forEach { map[it.id] = it }
                remainingPending.forEach { map.putIfAbsent(it.id, it) }
                map.values.sortedBy { TimeUtils.parseIsoMillis(it.timestamp) ?: 0L }
            } else {
                val map = LinkedHashMap<String, KickRecord>()
                existingKicks.forEach { map[it.id] = it }
                webKicks.forEach { map[it.id] = it }
                remainingPending.forEach { map.putIfAbsent(it.id, it) }
                map.values.sortedBy { TimeUtils.parseIsoMillis(it.timestamp) ?: 0L }
            }

            val mergedSessions = if (mode == "replace") {
                webSessions.sortedByDescending { TimeUtils.parseIsoMillis(it.completedAt) ?: 0L }
            } else {
                val map = LinkedHashMap<String, SessionRecord>()
                existingSessions.forEach { map[it.id] = it }
                webSessions.forEach { map[it.id] = it }
                map.values.sortedByDescending { TimeUtils.parseIsoMillis(it.completedAt) ?: 0L }
            }

            saveDataLocked(mergedKicks, mergedSessions, remainingPending)
            val latestValidMs = mergedKicks
                .filter { it.type != "hiccup" }
                .mapNotNull { TimeUtils.parseIsoMillis(it.timestamp) }
                .maxOrNull() ?: 0L
            prefs.edit().putLong(KEY_LAST_SYNCED_KICK_MS, latestValidMs).commit()
        }
    }

    fun syncPrefsFromWeb(prefsJson: String) {
        val obj = try {
            JSONObject(prefsJson)
        } catch (_: Exception) {
            return
        }
        synchronized(lock) {
            val current = readPrefsLocked()
            val threshold = obj.optInt("alertThresholdHours", current.alertThresholdHours).let {
                if (it in listOf(0, 1, 2, 3, 4)) it else current.alertThresholdHours
            }
            val notifyEnabled = if (obj.has("nativeNotifyEnabled")) {
                obj.optBoolean("nativeNotifyEnabled", current.nativeNotifyEnabled)
            } else {
                current.nativeNotifyEnabled
            }
            val morningEnabled = if (obj.has("morningReminderEnabled")) {
                obj.optBoolean("morningReminderEnabled", current.morningReminderEnabled)
            } else {
                current.morningReminderEnabled
            }
            val edd = if (obj.has("edd")) obj.optString("edd", "") else current.edd
            val babyNickname = if (obj.has("babyNickname")) obj.optString("babyNickname", "").take(20) else current.babyNickname
            val sleepEnabled = if (obj.has("sleepEnabled")) obj.optBoolean("sleepEnabled", current.sleepEnabled) else current.sleepEnabled
            val sleepStart = if (obj.has("sleepStart")) obj.optString("sleepStart", "23:00").ifBlank { "23:00" } else current.sleepStart
            val sleepEnd = if (obj.has("sleepEnd")) obj.optString("sleepEnd", "07:30").ifBlank { "07:30" } else current.sleepEnd
            val wakeParts = sleepEnd.split(":")
            val parsedWakeHour = wakeParts.getOrNull(0)?.toIntOrNull()?.takeIf { it in 0..23 }
            val parsedWakeMinute = wakeParts.getOrNull(1)?.toIntOrNull()?.takeIf { it in 0..59 }
            val morningHour = if (obj.has("wakeHour")) {
                obj.optInt("wakeHour", current.morningReminderHour).coerceIn(0, 23)
            } else {
                parsedWakeHour ?: current.morningReminderHour
            }
            val morningMinute = if (obj.has("wakeMinute")) {
                obj.optInt("wakeMinute", current.morningReminderMinute).coerceIn(0, 59)
            } else {
                parsedWakeMinute ?: current.morningReminderMinute
            }
            val theme = if (obj.has("theme") && !obj.isNull("theme")) {
                val rawTheme = obj.optString("theme", "").trim().lowercase()
                if (rawTheme in SUPPORTED_THEMES) rawTheme else current.theme
            } else {
                current.theme
            }

            val updated = NativePrefs(
                alertThresholdHours = threshold,
                nativeNotifyEnabled = notifyEnabled,
                morningReminderEnabled = morningEnabled,
                morningReminderHour = morningHour,
                morningReminderMinute = morningMinute,
                edd = edd,
                babyNickname = babyNickname,
                sleepEnabled = sleepEnabled,
                sleepStart = sleepStart,
                sleepEnd = sleepEnd,
                theme = normalizeTheme(theme)
            )
            val editor = prefs.edit().putString(KEY_PREFS_JSON, updated.toJson().toString())
            if (obj.has("lastKickTimestampMs")) {
                editor.putLong(KEY_LAST_SYNCED_KICK_MS, max(0L, obj.optLong("lastKickTimestampMs", 0L)))
            }
            editor.commit()
        }
    }

    fun getNativeStateJsonForWeb(
        notificationsPermitted: Boolean,
        appVersionName: String
    ): String {
        synchronized(lock) {
            val (kicks, sessions) = readDataLocked()
            val pending = readPendingWidgetKicksLocked()
            val currentPrefs = readPrefsLocked()
            val hasNativeData = prefs.getBoolean(KEY_HAS_NATIVE_DATA, false)

            return JSONObject().apply {
                put("version", 2)
                put("kicks", JSONArray().apply { kicks.forEach { put(it.toJson()) } })
                put("sessions", JSONArray().apply { sessions.forEach { put(it.toJson()) } })
                put("pendingWidgetKicks", JSONArray().apply { pending.forEach { put(it.toJson()) } })
                put("prefs", currentPrefs.toJson())
                put("hasNativeData", hasNativeData)
                put("notificationsPermitted", notificationsPermitted)
                put("appVersionName", appVersionName)
            }.toString()
        }
    }

    private fun parseTimeMinutes(hhmm: String, fallback: Int): Int {
        val parts = hhmm.split(":")
        if (parts.size != 2) return fallback
        val h = parts[0].toIntOrNull() ?: return fallback
        val m = parts[1].toIntOrNull() ?: return fallback
        if (h !in 0..23 || m !in 0..59) return fallback
        return h * 60 + m
    }

    private fun isWithinSleepWindow(nowMs: Long, p: NativePrefs): Boolean {
        if (!p.sleepEnabled) return false
        val startMin = parseTimeMinutes(p.sleepStart, 23 * 60)
        val endMin = parseTimeMinutes(p.sleepEnd, 7 * 60 + 30)
        if (startMin == endMin) return false
        val zdt = Instant.ofEpochMilli(nowMs).atZone(ZoneId.systemDefault())
        val curMin = zdt.hour * 60 + zdt.minute
        return if (startMin < endMin) {
            curMin in startMin until endMin
        } else {
            curMin >= startMin || curMin < endMin
        }
    }

    private fun computeActiveElapsedMs(startMs: Long, endMs: Long, p: NativePrefs): Long {
        if (endMs <= startMs) return 0L
        val raw = endMs - startMs
        if (!p.sleepEnabled) return raw
        val startMin = parseTimeMinutes(p.sleepStart, 23 * 60)
        val endMin = parseTimeMinutes(p.sleepEnd, 7 * 60 + 30)
        if (startMin == endMin) return raw

        val zone = ZoneId.systemDefault()
        val minStart = max(startMs, endMs - 7L * 86400_000L)
        var cursorDate = Instant.ofEpochMilli(minStart).atZone(zone).toLocalDate()
        val endDate = Instant.ofEpochMilli(endMs).atZone(zone).toLocalDate()

        var sleepOverlap = 0L
        var safety = 0
        while (!cursorDate.isAfter(endDate) && safety < 10) {
            safety += 1
            val dayMidnight = cursorDate.atStartOfDay(zone).toInstant().toEpochMilli()
            val intervals = if (startMin > endMin) {
                listOf(
                    dayMidnight to (dayMidnight + endMin * 60_000L),
                    (dayMidnight + startMin * 60_000L) to (dayMidnight + 1440L * 60_000L)
                )
            } else {
                listOf((dayMidnight + startMin * 60_000L) to (dayMidnight + endMin * 60_000L))
            }
            for ((ivStart, ivEnd) in intervals) {
                val overlap = min(endMs, ivEnd) - max(startMs, ivStart)
                if (overlap > 0L) sleepOverlap += overlap
            }
            cursorDate = cursorDate.plusDays(1)
        }
        return max(0L, raw - sleepOverlap)
    }

    private fun computeGestationalAge(nowMs: Long, eddStr: String): Pair<Int, Int>? {
        if (eddStr.isBlank()) return null
        return try {
            val edd = LocalDate.parse(eddStr.trim())
            val today = Instant.ofEpochMilli(nowMs).atZone(ZoneId.systemDefault()).toLocalDate()
            val totalDays = 280L + ChronoUnit.DAYS.between(edd, today)
            if (totalDays !in 0L..315L) null
            else (totalDays / 7).toInt() to (totalDays % 7).toInt()
        } catch (_: Exception) {
            null
        }
    }

    private fun formatGestationalAgeText(nowMs: Long, eddStr: String): String? {
        return computeGestationalAge(nowMs, eddStr)?.let { (weeks, days) -> "${weeks}주 ${days}일" }
    }

    private fun alertsAllowedForStage(nowMs: Long, eddStr: String): Boolean {
        val ga = computeGestationalAge(nowMs, eddStr) ?: return true
        return ga.first >= 28
    }

    fun getInactivityStatus(nowMs: Long = System.currentTimeMillis()): InactivityStatus {
        synchronized(lock) {
            val (kicks, _) = readDataLocked()
            val currentPrefs = readPrefsLocked()
            val todayKey = TimeUtils.formatLocalDateKey(nowMs)

            // 딸꾹질(hiccup)은 유효 태동 횟수 및 무태동 경과 판정에서 제외
            val validKicks = kicks.filter { it.type != "hiccup" }
            val todayKicks = validKicks.filter { it.dateKey == todayKey }
            val latestKickPair = validKicks
                .mapNotNull { k -> TimeUtils.parseIsoMillis(k.timestamp)?.let { ms -> k to ms } }
                .maxByOrNull { it.second }

            val thresholdHours = currentPrefs.alertThresholdHours
            val thresholdMs = thresholdHours * 3600_000L
            val inSleep = isWithinSleepWindow(nowMs, currentPrefs)
            val stageAllowsAlerts = alertsAllowedForStage(nowMs, currentPrefs.edd)
            val gestationalAgeText = formatGestationalAgeText(nowMs, currentPrefs.edd)
            val theme = normalizeTheme(currentPrefs.theme)

            if (latestKickPair != null) {
                val (latestKick, latestMs) = latestKickPair
                val elapsedMs = max(0L, nowMs - latestMs)
                val activeElapsedMs = computeActiveElapsedMs(latestMs, nowMs, currentPrefs)
                val elapsedText = TimeUtils.formatElapsedFromMs(elapsedMs)
                val isToday = latestKick.dateKey == todayKey
                val lastClockText = if (isToday) {
                    TimeUtils.formatKoreanTime(latestMs)
                } else {
                    TimeUtils.formatKoreanDateTimeShort(latestMs)
                }
                val isOverdue = stageAllowsAlerts &&
                    !inSleep &&
                    thresholdHours > 0 &&
                    activeElapsedMs >= thresholdMs &&
                    (todayKicks.isNotEmpty() || elapsedMs < 24L * 3600_000L)

                return InactivityStatus(
                    todayCount = todayKicks.size,
                    latestKick = latestKick,
                    latestKickMs = latestMs,
                    elapsedMs = elapsedMs,
                    elapsedText = elapsedText,
                    lastClockText = lastClockText,
                    thresholdHours = thresholdHours,
                    isOverdue = isOverdue,
                    cycleKey = "kick_${latestKick.id}_$thresholdHours",
                    hasWatchBaseline = false,
                    babyNickname = currentPrefs.babyNickname,
                    gestationalAgeText = gestationalAgeText,
                    theme = theme
                )
            }

            val savedWatchDate = prefs.getString(KEY_WATCH_DATE, "")
            val watchStartedMs = if (savedWatchDate == todayKey) {
                prefs.getLong(KEY_WATCH_STARTED_MS, 0L)
            } else {
                0L
            }

            if (watchStartedMs > 0L) {
                val elapsedMs = max(0L, nowMs - watchStartedMs)
                val activeElapsedMs = computeActiveElapsedMs(watchStartedMs, nowMs, currentPrefs)
                val elapsedText = TimeUtils.formatElapsedFromMs(elapsedMs)
                val isOverdue = stageAllowsAlerts && !inSleep && thresholdHours > 0 && activeElapsedMs >= thresholdMs
                return InactivityStatus(
                    todayCount = 0,
                    latestKick = null,
                    latestKickMs = null,
                    elapsedMs = elapsedMs,
                    elapsedText = elapsedText,
                    lastClockText = "-",
                    thresholdHours = thresholdHours,
                    isOverdue = isOverdue,
                    cycleKey = "watch_${todayKey}_$thresholdHours",
                    hasWatchBaseline = true,
                    babyNickname = currentPrefs.babyNickname,
                    gestationalAgeText = gestationalAgeText,
                    theme = theme
                )
            }

            return InactivityStatus(
                todayCount = 0,
                latestKick = null,
                latestKickMs = null,
                elapsedMs = 0L,
                elapsedText = "아직 기록 없음",
                lastClockText = "-",
                thresholdHours = thresholdHours,
                isOverdue = false,
                cycleKey = "empty_$todayKey",
                hasWatchBaseline = false,
                babyNickname = currentPrefs.babyNickname,
                gestationalAgeText = gestationalAgeText,
                theme = theme
            )
        }
    }

    private fun readDataLocked(): Pair<List<KickRecord>, List<SessionRecord>> {
        val raw = prefs.getString(KEY_DATA_JSON, null) ?: return emptyList<KickRecord>() to emptyList()
        return try {
            val obj = JSONObject(raw)
            val kicks = parseKicksArray(obj.optJSONArray("kicks"))
            val sessions = parseSessionsArray(obj.optJSONArray("sessions"))
            kicks to sessions
        } catch (_: Exception) {
            emptyList<KickRecord>() to emptyList()
        }
    }

    private fun readPendingWidgetKicksLocked(): List<KickRecord> {
        val raw = prefs.getString(KEY_PENDING_WIDGET_KICKS, null) ?: return emptyList()
        return try {
            parseKicksArray(JSONArray(raw))
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun readPrefsLocked(): NativePrefs {
        val raw = prefs.getString(KEY_PREFS_JSON, null) ?: return NativePrefs()
        return try {
            val obj = JSONObject(raw)
            val threshold = obj.optInt("alertThresholdHours", 4).let {
                if (it in listOf(0, 1, 2, 3, 4)) it else 4
            }
            val notifyEnabled = obj.optBoolean("nativeNotifyEnabled", true)
            val morningEnabled = obj.optBoolean("morningReminderEnabled", true)
            val edd = obj.optString("edd", "")
            val babyNickname = obj.optString("babyNickname", "").take(20)
            val sleepEnabled = obj.optBoolean("sleepEnabled", true)
            val sleepStart = obj.optString("sleepStart", "23:00").ifBlank { "23:00" }
            val sleepEnd = obj.optString("sleepEnd", "07:30").ifBlank { "07:30" }
            val wakeParts = sleepEnd.split(":")
            val defaultHour = wakeParts.getOrNull(0)?.toIntOrNull()?.takeIf { it in 0..23 } ?: 7
            val defaultMinute = wakeParts.getOrNull(1)?.toIntOrNull()?.takeIf { it in 0..59 } ?: 30
            val morningHour = obj.optInt("morningReminderHour", defaultHour).coerceIn(0, 23)
            val morningMinute = obj.optInt("morningReminderMinute", defaultMinute).coerceIn(0, 59)
            val theme = normalizeTheme(obj.optString("theme", DEFAULT_THEME))
            NativePrefs(
                alertThresholdHours = threshold,
                nativeNotifyEnabled = notifyEnabled,
                morningReminderEnabled = morningEnabled,
                morningReminderHour = morningHour,
                morningReminderMinute = morningMinute,
                edd = edd,
                babyNickname = babyNickname,
                sleepEnabled = sleepEnabled,
                sleepStart = sleepStart,
                sleepEnd = sleepEnd,
                theme = theme
            )
        } catch (_: Exception) {
            NativePrefs()
        }
    }

    private fun saveDataLocked(
        kicks: List<KickRecord>,
        sessions: List<SessionRecord>,
        pendingWidgetKicks: List<KickRecord>
    ) {
        val dataJson = JSONObject().apply {
            put("version", 2)
            put("kicks", JSONArray().apply { kicks.forEach { put(it.toJson()) } })
            put("sessions", JSONArray().apply { sessions.forEach { put(it.toJson()) } })
        }.toString()

        val pendingJson = JSONArray().apply {
            pendingWidgetKicks.forEach { put(it.toJson()) }
        }.toString()

        prefs.edit()
            .putString(KEY_DATA_JSON, dataJson)
            .putString(KEY_PENDING_WIDGET_KICKS, pendingJson)
            .putBoolean(KEY_HAS_NATIVE_DATA, true)
            .commit()
    }

    private fun parseKicksArray(arr: JSONArray?): List<KickRecord> {
        if (arr == null) return emptyList()
        val list = ArrayList<KickRecord>(arr.length())
        for (i in 0 until arr.length()) {
            KickRecord.fromJson(arr.optJSONObject(i))?.let { list.add(it) }
        }
        return list
    }

    private fun parseSessionsArray(arr: JSONArray?): List<SessionRecord> {
        if (arr == null) return emptyList()
        val list = ArrayList<SessionRecord>(arr.length())
        for (i in 0 until arr.length()) {
            SessionRecord.fromJson(arr.optJSONObject(i))?.let { list.add(it) }
        }
        return list
    }

    companion object {
        const val DEFAULT_THEME = "coral"
        val SUPPORTED_THEMES = setOf("coral", "lavender", "sage", "sky")

        fun normalizeTheme(raw: String?): String {
            val candidate = raw?.trim()?.lowercase()
            return if (candidate != null && candidate in SUPPORTED_THEMES) candidate else DEFAULT_THEME
        }

        private const val PREFS_NAME = "fetal_movement_native_store"
        private const val KEY_DATA_JSON = "data_json"
        private const val KEY_PENDING_WIDGET_KICKS = "pending_widget_kicks_json"
        private const val KEY_PREFS_JSON = "prefs_json"
        private const val KEY_HAS_NATIVE_DATA = "has_native_data"
        private const val KEY_LAST_NOTIFIED_CYCLE = "last_notified_cycle_key"
        private const val KEY_LAST_MORNING_NOTIFIED_DATE = "last_morning_notified_date_key"
        private const val KEY_LAST_SYNCED_KICK_MS = "last_synced_kick_ms"
        private const val KEY_WATCH_STARTED_MS = "watch_started_ms"
        private const val KEY_WATCH_DATE = "watch_date_key"
        private const val KEY_ASKED_NOTIFICATION_PERM = "asked_notification_perm"

        @Volatile
        private var instance: FetalMovementRepository? = null

        fun getInstance(context: Context): FetalMovementRepository {
            return instance ?: synchronized(this) {
                instance ?: FetalMovementRepository(context.applicationContext).also { instance = it }
            }
        }
    }
}
