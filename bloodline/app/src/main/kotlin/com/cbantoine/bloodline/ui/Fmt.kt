package com.cbantoine.bloodline.ui

import java.util.Locale
import kotlin.math.abs

object Fmt {
    fun usd(x: Double): String = when {
        abs(x) >= 1_000_000 -> "$" + String.format(Locale.US, "%.2fM", x / 1e6)
        abs(x) >= 10_000 -> "$" + String.format(Locale.US, "%,.0f", x)
        else -> "$" + String.format(Locale.US, "%,.2f", x)
    }

    fun signedUsd(x: Double): String = (if (x >= 0) "+" else "−") + usd(abs(x))

    fun compactUsd(x: Double?): String {
        if (x == null) return "—"
        return when {
            x >= 1e9 -> "$" + String.format(Locale.US, "%.1fB", x / 1e9)
            x >= 1e6 -> "$" + String.format(Locale.US, "%.1fM", x / 1e6)
            x >= 1e3 -> "$" + String.format(Locale.US, "%.1fK", x / 1e3)
            else -> "$" + String.format(Locale.US, "%.0f", x)
        }
    }

    fun price(x: Double?): String {
        if (x == null) return "—"
        return when {
            x >= 1 -> "$" + String.format(Locale.US, "%.4f", x)
            x >= 0.0001 -> "$" + String.format(Locale.US, "%.6f", x)
            else -> "$" + String.format(Locale.US, "%.3e", x)
        }
    }

    fun signedPct(x: Double): String = (if (x >= 0) "+" else "−") + String.format(Locale.US, "%.1f", abs(x)) + "%"

    fun pct(x: Double): String = String.format(Locale.US, "%.0f", x) + "%"

    fun sol(x: Double): String = String.format(Locale.US, "%.4f", x) + " SOL"

    fun short(address: String?): String = if (address == null) "—" else if (address.length <= 10) address else "${address.take(4)}…${address.takeLast(4)}"

    fun ago(t: Long, now: Long = System.currentTimeMillis()): String {
        if (t <= 0) return "never"
        val m = (now - t) / 60_000
        return when {
            m < 1 -> "just now"
            m < 60 -> "$m min ago"
            m < 48 * 60 -> "${m / 60} h ago"
            else -> "${m / 1440} days ago"
        }
    }

    fun age(minutes: Double?): String = when {
        minutes == null -> "—"
        minutes < 1 -> "<1 min"
        minutes < 60 -> "${minutes.toInt()} min"
        minutes < 48 * 60 -> "${(minutes / 60).toInt()} h"
        else -> "${(minutes / 1440).toInt()} d"
    }

    /**
     * Pulls an address out of whatever was shared: a bare address, or a DexScreener, pump.fun or
     * Solscan link. The engine then works out the token (a DexScreener link names the pool).
     */
    fun extractMint(text: String): String? =
        Regex("[1-9A-HJ-NP-Za-km-z]{32,44}").findAll(text).map { it.value }.firstOrNull()
}
