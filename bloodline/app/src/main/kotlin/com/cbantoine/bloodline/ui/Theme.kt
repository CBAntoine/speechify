package com.cbantoine.bloodline.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import bloodline.model.Cohort
import bloodline.model.Verdict

private val Light = lightColorScheme(
    primary = Color(0xFFB3261E),
    onPrimary = Color.White,
    primaryContainer = Color(0xFFFFDAD5),
    onPrimaryContainer = Color(0xFF410001),
    secondary = Color(0xFF775651),
    tertiary = Color(0xFF715B2E),
    background = Color(0xFFFFF8F7),
    surface = Color(0xFFFFF8F7),
    surfaceVariant = Color(0xFFF5DDDA),
    error = Color(0xFFBA1A1A),
)

private val Dark = darkColorScheme(
    primary = Color(0xFFFFB4A9),
    onPrimary = Color(0xFF690002),
    primaryContainer = Color(0xFF930006),
    onPrimaryContainer = Color(0xFFFFDAD5),
    secondary = Color(0xFFE7BDB6),
    tertiary = Color(0xFFDFC38C),
    background = Color(0xFF141012),
    surface = Color(0xFF141012),
    surfaceVariant = Color(0xFF3A3133),
    error = Color(0xFFFFB4AB),
)

@Composable
fun BloodlineTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = if (isSystemInDarkTheme()) Dark else Light, content = content)
}

object Palette {
    val up = Color(0xFF2E9E5B)
    val down = Color(0xFFD03A2F)

    fun verdict(v: Verdict): Color = when (v) {
        Verdict.SAFE -> Color(0xFF2E9E5B)
        Verdict.CAUTION -> Color(0xFFD08A00)
        Verdict.DANGER -> Color(0xFFE0522D)
        Verdict.FAKE -> Color(0xFF9C1C4F)
    }

    fun cohort(c: Cohort): Color = when (c) {
        Cohort.ROTTEN -> Color(0xFF8D4A3A)
        Cohort.UNKNOWN -> Color(0xFF6F6A70)
        Cohort.CLEAN -> Color(0xFF1F8A82)
    }

    fun pnl(x: Double): Color = if (x >= 0) up else down
}
