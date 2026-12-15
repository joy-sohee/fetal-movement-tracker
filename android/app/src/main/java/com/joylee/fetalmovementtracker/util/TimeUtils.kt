package com.joylee.fetalmovementtracker.util

import java.time.Instant
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

object TimeUtils {

    fun toIsoUtc(timeMs: Long): String {
        return DateTimeFormatter.ISO_INSTANT.format(Instant.ofEpochMilli(timeMs))
    }

    fun parseIsoMillis(iso: String?): Long? {
        if (iso.isNullOrBlank()) return null
        return try {
            Instant.parse(iso).toEpochMilli()
        } catch (_: Exception) {
            try {
                OffsetDateTime.parse(iso).toInstant().toEpochMilli()
            } catch (_: Exception) {
                null
            }
        }
    }

    fun formatLocalDateKey(timeMs: Long): String {
        return Instant.ofEpochMilli(timeMs)
            .atZone(ZoneId.systemDefault())
            .toLocalDate()
            .toString()
    }

    fun formatKoreanTime(timeMs: Long): String {
        val zdt = Instant.ofEpochMilli(timeMs).atZone(ZoneId.systemDefault())
        val h = zdt.hour
        val min = zdt.minute.toString().padStart(2, '0')
        val period = if (h < 12) "오전" else "오후"
        val h12 = if (h % 12 == 0) 12 else h % 12
        return "$period $h12:$min"
    }

    fun formatKoreanDateTimeShort(timeMs: Long): String {
        val zdt = Instant.ofEpochMilli(timeMs).atZone(ZoneId.systemDefault())
        return "${zdt.monthValue}/${zdt.dayOfMonth} ${formatKoreanTime(timeMs)}"
    }

    fun formatElapsedFromMs(diffMs: Long): String {
        if (diffMs < 0L) return "방금 전"
        val diffSec = diffMs / 1000L
        if (diffSec < 45L) return "방금 전"
        val totalMins = diffSec / 60L
        if (totalMins < 1L) return "방금 전"
        if (totalMins < 60L) return "${totalMins}분 전"
        val hours = totalMins / 60L
        val remMins = totalMins % 60L
        if (hours < 24L) {
            return if (remMins > 0L) "${hours}시간 ${remMins}분 경과" else "${hours}시간 경과"
        }
        val days = hours / 24L
        val remHours = hours % 24L
        return if (remHours > 0L) "${days}일 ${remHours}시간 경과" else "${days}일 경과"
    }
}
