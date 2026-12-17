package com.joylee.fetalmovementtracker.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.view.View
import android.widget.RemoteViews
import android.widget.Toast
import com.joylee.fetalmovementtracker.MainActivity
import com.joylee.fetalmovementtracker.R
import com.joylee.fetalmovementtracker.data.FetalMovementRepository
import com.joylee.fetalmovementtracker.notification.NotificationHelper
import com.joylee.fetalmovementtracker.worker.FetalMovementWorkScheduler

class FetalMovementWidgetProvider : AppWidgetProvider() {

    override fun onReceive(context: Context, intent: Intent) {
        super.onReceive(context, intent)

        when (intent.action) {
            ACTION_ADD_KICK -> {
                val repo = FetalMovementRepository.getInstance(context)
                repo.addWidgetKick()
                NotificationHelper.cancelInactivityNotification(context)
                updateAllWidgets(context)
                FetalMovementWorkScheduler.ensurePeriodicWork(context)
                FetalMovementWorkScheduler.rescheduleThresholdCheck(context)
                Toast.makeText(
                    context.applicationContext,
                    R.string.widget_kick_recorded_toast,
                    Toast.LENGTH_SHORT
                ).show()
            }

            ACTION_REFRESH_WIDGET,
            Intent.ACTION_DATE_CHANGED,
            Intent.ACTION_TIME_CHANGED,
            Intent.ACTION_TIMEZONE_CHANGED,
            Intent.ACTION_MY_PACKAGE_REPLACED -> {
                updateAllWidgets(context)
                FetalMovementWorkScheduler.ensurePeriodicWork(context)
                FetalMovementWorkScheduler.rescheduleThresholdCheck(context)
            }
        }
    }

    override fun onUpdate(
        context: Context,
        appWidgetManager: AppWidgetManager,
        appWidgetIds: IntArray
    ) {
        FetalMovementWorkScheduler.ensurePeriodicWork(context)
        FetalMovementWorkScheduler.rescheduleThresholdCheck(context)
        val views = buildRemoteViews(context)
        appWidgetIds.forEach { widgetId ->
            appWidgetManager.updateAppWidget(widgetId, views)
        }
    }

    override fun onEnabled(context: Context) {
        super.onEnabled(context)
        FetalMovementWorkScheduler.ensurePeriodicWork(context)
        FetalMovementWorkScheduler.rescheduleThresholdCheck(context)
        updateAllWidgets(context)
    }

    companion object {
        const val ACTION_ADD_KICK = "com.joylee.fetalmovementtracker.ACTION_ADD_KICK"
        const val ACTION_REFRESH_WIDGET = "com.joylee.fetalmovementtracker.ACTION_REFRESH_WIDGET"
        private const val OVERDUE_COLOR = 0xFFD46A6A.toInt()

        private data class WidgetThemePalette(
            val rootBgNormalRes: Int,
            val infoBoxBgRes: Int,
            val badgeBgRes: Int,
            val kickButtonBgRes: Int,
            val heartIconRes: Int,
            val textMainColor: Int,
            val textMutedColor: Int,
            val accentTextColor: Int
        )

        private fun paletteForTheme(theme: String): WidgetThemePalette {
            return when (FetalMovementRepository.normalizeTheme(theme)) {
                "lavender" -> WidgetThemePalette(
                    rootBgNormalRes = R.drawable.widget_bg_normal_lavender,
                    infoBoxBgRes = R.drawable.widget_info_box_bg_lavender,
                    badgeBgRes = R.drawable.widget_badge_normal_lavender,
                    kickButtonBgRes = R.drawable.widget_btn_kick_lavender,
                    heartIconRes = R.drawable.ic_widget_heart_lavender,
                    textMainColor = 0xFF342E3F.toInt(),
                    textMutedColor = 0xFF746B85.toInt(),
                    accentTextColor = 0xFF7B5EC2.toInt()
                )
                "sage" -> WidgetThemePalette(
                    rootBgNormalRes = R.drawable.widget_bg_normal_sage,
                    infoBoxBgRes = R.drawable.widget_info_box_bg_sage,
                    badgeBgRes = R.drawable.widget_badge_normal_sage,
                    kickButtonBgRes = R.drawable.widget_btn_kick_sage,
                    heartIconRes = R.drawable.ic_widget_heart_sage,
                    textMainColor = 0xFF2B3B36.toInt(),
                    textMutedColor = 0xFF657A73.toInt(),
                    accentTextColor = 0xFF488574.toInt()
                )
                "sky" -> WidgetThemePalette(
                    rootBgNormalRes = R.drawable.widget_bg_normal_sky,
                    infoBoxBgRes = R.drawable.widget_info_box_bg_sky,
                    badgeBgRes = R.drawable.widget_badge_normal_sky,
                    kickButtonBgRes = R.drawable.widget_btn_kick_sky,
                    heartIconRes = R.drawable.ic_widget_heart_sky,
                    textMainColor = 0xFF2A3746.toInt(),
                    textMutedColor = 0xFF66778B.toInt(),
                    accentTextColor = 0xFF487EB8.toInt()
                )
                else -> WidgetThemePalette(
                    rootBgNormalRes = R.drawable.widget_bg_normal,
                    infoBoxBgRes = R.drawable.widget_info_box_bg,
                    badgeBgRes = R.drawable.widget_badge_normal,
                    kickButtonBgRes = R.drawable.widget_btn_kick,
                    heartIconRes = R.drawable.ic_widget_heart,
                    textMainColor = 0xFF3D312E.toInt(),
                    textMutedColor = 0xFF82716C.toInt(),
                    accentTextColor = 0xFF579385.toInt()
                )
            }
        }

        fun updateAllWidgets(context: Context) {
            val appContext = context.applicationContext
            val manager = AppWidgetManager.getInstance(appContext)
            val component = ComponentName(appContext, FetalMovementWidgetProvider::class.java)
            val ids = manager.getAppWidgetIds(component)
            if (ids.isEmpty()) return

            val views = buildRemoteViews(appContext)
            ids.forEach { widgetId ->
                manager.updateAppWidget(widgetId, views)
            }
        }

        private fun buildRemoteViews(context: Context): RemoteViews {
            val repo = FetalMovementRepository.getInstance(context)
            val status = repo.getInactivityStatus()
            val palette = paletteForTheme(status.theme)
            val views = RemoteViews(context.packageName, R.layout.widget_fetal_movement)

            views.setImageViewResource(R.id.widgetHeartIcon, palette.heartIconRes)
            views.setInt(R.id.widgetInfoArea, "setBackgroundResource", palette.infoBoxBgRes)
            views.setInt(R.id.widgetKickButton, "setBackgroundResource", palette.kickButtonBgRes)
            views.setInt(R.id.widgetOpenHint, "setBackgroundResource", palette.badgeBgRes)
            views.setTextColor(R.id.widgetTitle, palette.textMainColor)
            views.setTextColor(R.id.widgetTodayCount, palette.textMainColor)
            views.setTextColor(R.id.widgetLastTimeText, palette.textMutedColor)
            views.setTextColor(R.id.widgetOpenHint, palette.accentTextColor)

            views.setTextViewText(R.id.widgetTodayCount, "오늘 ${status.todayCount}회")

            if (status.latestKick != null) {
                views.setTextViewText(R.id.widgetElapsedText, status.elapsedText)
                views.setTextViewText(R.id.widgetLastTimeText, "마지막 · ${status.lastClockText}")
            } else if (status.isOverdue) {
                views.setTextViewText(R.id.widgetElapsedText, status.elapsedText)
                views.setTextViewText(R.id.widgetLastTimeText, "오늘 기록이 아직 없어요")
            } else {
                views.setTextViewText(R.id.widgetElapsedText, "아직 기록 없음")
                views.setTextViewText(R.id.widgetLastTimeText, "오른쪽 버튼으로 기록해요")
            }

            if (status.isOverdue) {
                views.setInt(R.id.widgetRoot, "setBackgroundResource", R.drawable.widget_bg_overdue)
                views.setTextViewText(R.id.widgetAlertBadge, "${status.thresholdHours}시간 초과")
                views.setViewVisibility(R.id.widgetAlertBadge, View.VISIBLE)
                views.setViewVisibility(R.id.widgetOpenHint, View.GONE)
                views.setTextColor(R.id.widgetElapsedText, OVERDUE_COLOR)
            } else {
                views.setInt(R.id.widgetRoot, "setBackgroundResource", palette.rootBgNormalRes)
                views.setViewVisibility(R.id.widgetAlertBadge, View.GONE)
                views.setViewVisibility(R.id.widgetOpenHint, View.VISIBLE)
                val normalColor = if (status.latestKick != null) palette.accentTextColor else palette.textMutedColor
                views.setTextColor(R.id.widgetElapsedText, normalColor)
            }

            val openAppIntent = Intent(context, MainActivity::class.java).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                    Intent.FLAG_ACTIVITY_SINGLE_TOP
            }
            val openAppPending = PendingIntent.getActivity(
                context,
                1002,
                openAppIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widgetHeaderArea, openAppPending)
            views.setOnClickPendingIntent(R.id.widgetInfoArea, openAppPending)

            val kickIntent = Intent(context, FetalMovementWidgetProvider::class.java).apply {
                action = ACTION_ADD_KICK
            }
            val kickPending = PendingIntent.getBroadcast(
                context,
                1001,
                kickIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            views.setOnClickPendingIntent(R.id.widgetKickButton, kickPending)

            return views
        }
    }
}
