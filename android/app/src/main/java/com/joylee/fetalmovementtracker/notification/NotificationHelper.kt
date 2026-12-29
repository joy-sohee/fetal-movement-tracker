package com.joylee.fetalmovementtracker.notification

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import com.joylee.fetalmovementtracker.MainActivity
import com.joylee.fetalmovementtracker.R
import com.joylee.fetalmovementtracker.data.InactivityStatus
import com.joylee.fetalmovementtracker.widget.FetalMovementWidgetProvider

object NotificationHelper {

    const val CHANNEL_ID = "fetal_inactivity_alerts"
    const val CHANNEL_ID_MORNING = "fetal_morning_reminders"
    private const val NOTIFICATION_ID_INACTIVITY = 1001
    private const val NOTIFICATION_ID_TEST = 1002
    private const val NOTIFICATION_ID_MORNING = 1003
    private const val NOTIFICATION_ID_MORNING_TEST = 1004

    fun ensureChannel(context: Context) {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) == null) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "태동 미기록 확인 알림",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "설정한 기준 시간 동안 태동 기록이 없을 때 확인 알림을 보내드려요."
                enableVibration(true)
            }
            manager.createNotificationChannel(channel)
        }
        if (manager.getNotificationChannel(CHANNEL_ID_MORNING) == null) {
            val morningChannel = NotificationChannel(
                CHANNEL_ID_MORNING,
                "아침 기상 태동 리마인드",
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = "설정한 기상 시각에 오늘 첫 태동 기록이 없으면 다정한 확인 알림을 보내드려요."
                enableVibration(true)
            }
            manager.createNotificationChannel(morningChannel)
        }
    }

    private fun formatBabyPossessive(rawName: String?): String {
        val name = rawName?.trim().orEmpty().ifBlank { "우리 아기" }
        val lastChar = name.lastOrNull() ?: return "우리 아기의"
        val code = lastChar.code
        return if (code in 0xAC00..0xD7A3 && (code - 0xAC00) % 28 > 0) {
            "${name}이의"
        } else {
            "${name}의"
        }
    }

    fun buildMorningReminderBody(babyName: String?): String {
        return "${formatBabyPossessive(babyName)} 아침 첫 움직임은 느끼셨나요? 기상 후 가볍게 태동을 확인해 보세요."
    }

    fun areNotificationsPermitted(context: Context): Boolean {
        val enabledInOs = NotificationManagerCompat.from(context).areNotificationsEnabled()
        if (!enabledInOs) return false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        }
        return true
    }

    fun showInactivityNotification(context: Context, status: InactivityStatus): Boolean {
        ensureChannel(context)
        if (!areNotificationsPermitted(context)) return false

        val babyName = status.babyNickname.ifBlank { "아기" }
        val bodyText = if (status.latestKick != null) {
            "${babyName}의 최근 태동 기록이 ${status.thresholdHours}시간 동안 없었어요 (${status.elapsedText}). 물 한 잔 마시고 10분 정도 옆으로 누워 집중 측정을 시작해 볼까요?"
        } else {
            "오늘 아직 ${babyName}의 태동 기록이 없어요 (${status.elapsedText}). 물 한 잔 마시고 움직임을 살펴보신 뒤 기록해 주세요."
        }

        val openAppIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val openAppPending = PendingIntent.getActivity(
            context,
            2001,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val quickKickIntent = Intent(context, FetalMovementWidgetProvider::class.java).apply {
            action = FetalMovementWidgetProvider.ACTION_ADD_KICK
        }
        val quickKickPending = PendingIntent.getBroadcast(
            context,
            2002,
            quickKickIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_heart)
            .setColor(0xFFE88D82.toInt())
            .setContentTitle("꼬물꼬물 태동 기록 · 태동 확인 안내")
            .setContentText(bodyText)
            .setStyle(NotificationCompat.BigTextStyle().bigText(bodyText))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(openAppPending)
            .addAction(0, "태동 +1 기록", quickKickPending)
            .build()

        return try {
            NotificationManagerCompat.from(context).notify(NOTIFICATION_ID_INACTIVITY, notification)
            true
        } catch (_: SecurityException) {
            false
        }
    }

    fun cancelInactivityNotification(context: Context) {
        NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID_INACTIVITY)
    }

    fun showMorningReminderNotification(
        context: Context,
        babyName: String?,
        isTest: Boolean = false
    ): Boolean {
        ensureChannel(context)
        if (!areNotificationsPermitted(context)) return false

        val bodyText = buildMorningReminderBody(babyName)
        val openAppIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val openAppPending = PendingIntent.getActivity(
            context,
            if (isTest) 2005 else 2004,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = NotificationCompat.Builder(context, CHANNEL_ID_MORNING)
            .setSmallIcon(R.drawable.ic_notification_heart)
            .setColor(0xFFE88D82.toInt())
            .setContentTitle("좋은 아침이에요! ☀️")
            .setContentText(bodyText)
            .setStyle(NotificationCompat.BigTextStyle().bigText(bodyText))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_REMINDER)
            .setAutoCancel(true)
            .setContentIntent(openAppPending)

        if (!isTest) {
            val quickKickIntent = Intent(context, FetalMovementWidgetProvider::class.java).apply {
                action = FetalMovementWidgetProvider.ACTION_ADD_KICK
            }
            val quickKickPending = PendingIntent.getBroadcast(
                context,
                2006,
                quickKickIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            builder.addAction(0, "태동 +1 기록", quickKickPending)
        }

        val notificationId = if (isTest) NOTIFICATION_ID_MORNING_TEST else NOTIFICATION_ID_MORNING
        return try {
            NotificationManagerCompat.from(context).notify(notificationId, builder.build())
            true
        } catch (_: SecurityException) {
            false
        }
    }

    fun cancelMorningReminderNotification(context: Context) {
        NotificationManagerCompat.from(context).cancel(NOTIFICATION_ID_MORNING)
    }

    fun showTestNotification(context: Context): Boolean {
        ensureChannel(context)
        if (!areNotificationsPermitted(context)) return false

        val openAppIntent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val openAppPending = PendingIntent.getActivity(
            context,
            2003,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification_heart)
            .setColor(0xFFE88D82.toInt())
            .setContentTitle("꼬물꼬물 태동 기록 · 알림 테스트")
            .setContentText("꼬물꼬물 태동 기록의 무태동 백그라운드 알림이 정상적으로 작동하고 있어요.")
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(openAppPending)
            .build()

        return try {
            NotificationManagerCompat.from(context).notify(NOTIFICATION_ID_TEST, notification)
            true
        } catch (_: SecurityException) {
            false
        }
    }
}
