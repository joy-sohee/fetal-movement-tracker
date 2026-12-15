package com.joylee.fetalmovementtracker.worker

import android.content.Context
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.Worker
import androidx.work.WorkerParameters
import com.joylee.fetalmovementtracker.data.FetalMovementRepository
import com.joylee.fetalmovementtracker.notification.NotificationHelper
import com.joylee.fetalmovementtracker.widget.FetalMovementWidgetProvider
import java.util.concurrent.TimeUnit

class FetalMovementCheckWorker(
    appContext: Context,
    params: WorkerParameters
) : Worker(appContext, params) {

    override fun doWork(): Result {
        val context = applicationContext
        val repo = FetalMovementRepository.getInstance(context)

        FetalMovementWidgetProvider.updateAllWidgets(context)

        val prefs = repo.getPrefs()
        val status = repo.getInactivityStatus()

        if (prefs.nativeNotifyEnabled && prefs.alertThresholdHours > 0 && status.isOverdue) {
            val isFreshCycle = repo.getLastNotifiedCycleKey() != status.cycleKey
            val isWithinAlertWindow = if (status.latestKickMs != null) {
                status.elapsedMs < 24L * 3600_000L
            } else {
                status.hasWatchBaseline
            }
            if (isFreshCycle && isWithinAlertWindow) {
                val sent = NotificationHelper.showInactivityNotification(context, status)
                if (sent) {
                    repo.setLastNotifiedCycleKey(status.cycleKey)
                }
            }
        }

        FetalMovementWorkScheduler.rescheduleThresholdCheck(context)
        return Result.success()
    }
}

object FetalMovementWorkScheduler {

    private const val PERIODIC_WORK_NAME = "fetal_movement_periodic_check"
    private const val THRESHOLD_WORK_NAME = "fetal_movement_threshold_check"

    fun ensurePeriodicWork(context: Context) {
        val workRequest = PeriodicWorkRequestBuilder<FetalMovementCheckWorker>(
            15,
            TimeUnit.MINUTES
        ).build()

        WorkManager.getInstance(context.applicationContext).enqueueUniquePeriodicWork(
            PERIODIC_WORK_NAME,
            ExistingPeriodicWorkPolicy.KEEP,
            workRequest
        )
    }

    fun rescheduleThresholdCheck(context: Context) {
        val appContext = context.applicationContext
        val workManager = WorkManager.getInstance(appContext)
        val repo = FetalMovementRepository.getInstance(appContext)
        val prefs = repo.getPrefs()

        if (prefs.alertThresholdHours <= 0 || !prefs.nativeNotifyEnabled) {
            workManager.cancelUniqueWork(THRESHOLD_WORK_NAME)
            return
        }

        val status = repo.getInactivityStatus()
        val thresholdMs = prefs.alertThresholdHours * 3600_000L

        val hasBaseline = status.latestKick != null || status.hasWatchBaseline
        if (!hasBaseline) {
            workManager.cancelUniqueWork(THRESHOLD_WORK_NAME)
            return
        }

        val remainingMs = thresholdMs - status.elapsedMs
        if (remainingMs > 0L) {
            val delayRequest = OneTimeWorkRequestBuilder<FetalMovementCheckWorker>()
                .setInitialDelay(remainingMs + 2000L, TimeUnit.MILLISECONDS)
                .build()
            workManager.enqueueUniqueWork(
                THRESHOLD_WORK_NAME,
                ExistingWorkPolicy.REPLACE,
                delayRequest
            )
        } else {
            val isFreshCycle = repo.getLastNotifiedCycleKey() != status.cycleKey
            val isWithinAlertWindow = if (status.latestKickMs != null) {
                status.elapsedMs < 24L * 3600_000L
            } else {
                status.hasWatchBaseline
            }
            if (isFreshCycle && isWithinAlertWindow && NotificationHelper.areNotificationsPermitted(appContext)) {
                val immediateRequest = OneTimeWorkRequestBuilder<FetalMovementCheckWorker>().build()
                workManager.enqueueUniqueWork(
                    THRESHOLD_WORK_NAME,
                    ExistingWorkPolicy.REPLACE,
                    immediateRequest
                )
            } else {
                workManager.cancelUniqueWork(THRESHOLD_WORK_NAME)
            }
        }
    }
}
