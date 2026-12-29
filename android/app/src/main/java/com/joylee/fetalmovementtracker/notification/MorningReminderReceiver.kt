package com.joylee.fetalmovementtracker.notification

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.joylee.fetalmovementtracker.data.FetalMovementRepository
import com.joylee.fetalmovementtracker.util.TimeUtils
import java.time.Instant
import java.time.ZoneId

object MorningReminderScheduler {

    const val ACTION_MORNING_REMINDER = "com.joylee.fetalmovementtracker.ACTION_MORNING_REMINDER"
    private const val REQUEST_CODE_MORNING_ALARM = 3001
    private const val MIN_FUTURE_MARGIN_MS = 10_000L

    fun computeNextTriggerMillis(
        hour: Int,
        minute: Int,
        nowMs: Long = System.currentTimeMillis(),
        forceNextDay: Boolean = false
    ): Long {
        val safeHour = hour.coerceIn(0, 23)
        val safeMinute = minute.coerceIn(0, 59)
        val zone = ZoneId.systemDefault()
        val nowZdt = Instant.ofEpochMilli(nowMs).atZone(zone)

        var targetDate = nowZdt.toLocalDate()
        if (forceNextDay) {
            targetDate = targetDate.plusDays(1)
        }
        var targetMs = targetDate.atTime(safeHour, safeMinute).atZone(zone).toInstant().toEpochMilli()

        if (!forceNextDay && targetMs <= nowMs + MIN_FUTURE_MARGIN_MS) {
            targetMs = targetDate.plusDays(1).atTime(safeHour, safeMinute).atZone(zone).toInstant().toEpochMilli()
        }
        return targetMs
    }

    private fun buildAlarmPendingIntent(context: Context): PendingIntent {
        val intent = Intent(context.applicationContext, MorningReminderReceiver::class.java).apply {
            action = ACTION_MORNING_REMINDER
        }
        return PendingIntent.getBroadcast(
            context.applicationContext,
            REQUEST_CODE_MORNING_ALARM,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
    }

    /**
     * Play Store 정책 안전 방식: 별도 정확 알람 권한 없이
     * setAndAllowWhileIdle(...)로 Doze 모드에서도 안정적으로 동작하도록 예약하고,
     * 알림 수신 시 다음 날 동일 시각으로 자동 재예약합니다.
     */
    fun syncSchedule(context: Context, forceNextDay: Boolean = false) {
        val appContext = context.applicationContext
        val repo = FetalMovementRepository.getInstance(appContext)
        val prefs = repo.getPrefs()

        if (!prefs.morningReminderEnabled) {
            cancel(appContext)
            return
        }

        val (hour, minute) = prefs.getMorningReminderHourMinute()
        val triggerAtMs = computeNextTriggerMillis(
            hour = hour,
            minute = minute,
            forceNextDay = forceNextDay
        )
        scheduleAt(appContext, triggerAtMs)
    }

    fun scheduleAt(context: Context, triggerAtMs: Long) {
        val appContext = context.applicationContext
        val alarmManager = appContext.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        val pendingIntent = buildAlarmPendingIntent(appContext)
        try {
            alarmManager.setAndAllowWhileIdle(
                AlarmManager.RTC_WAKEUP,
                triggerAtMs,
                pendingIntent
            )
        } catch (_: SecurityException) {
        } catch (_: Exception) {
        }
    }

    fun cancel(context: Context) {
        val appContext = context.applicationContext
        val alarmManager = appContext.getSystemService(Context.ALARM_SERVICE) as? AlarmManager ?: return
        try {
            alarmManager.cancel(buildAlarmPendingIntent(appContext))
        } catch (_: Exception) {
        }
    }
}

class MorningReminderReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != null && intent.action != MorningReminderScheduler.ACTION_MORNING_REMINDER) {
            return
        }

        val appContext = context.applicationContext
        val repo = FetalMovementRepository.getInstance(appContext)
        val prefs = repo.getPrefs()

        // 다음 날 동일 시각으로 먼저 자동 재예약 (비활성화된 경우 내부에서 취소 처리)
        if (prefs.morningReminderEnabled) {
            MorningReminderScheduler.syncSchedule(appContext, forceNextDay = true)
        } else {
            MorningReminderScheduler.cancel(appContext)
            return
        }

        val nowMs = System.currentTimeMillis()
        val todayKey = TimeUtils.formatLocalDateKey(nowMs)

        // 오늘 이미 아침 알림을 보낸 경우 중복 방지
        if (repo.getLastMorningNotifiedDateKey() == todayKey) {
            return
        }

        // 스마트 스킵: 오늘(기상 시각 기준 당일) 유효 태동 기록이 이미 있으면 알림 생략
        if (repo.hasValidKickToday(nowMs)) {
            return
        }

        val displayBabyName = prefs.babyNickname.trim().ifBlank { "우리 아기" }
        val sent = NotificationHelper.showMorningReminderNotification(appContext, displayBabyName)
        if (sent) {
            repo.setLastMorningNotifiedDateKey(todayKey)
        }
    }
}

class MorningReminderBootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED -> {
                MorningReminderScheduler.syncSchedule(context.applicationContext)
            }
        }
    }
}
