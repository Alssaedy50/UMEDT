package org.umed2.dictengine.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

val UmedtSlate950 = Color(0xFF020617)
val UmedtSlate900 = Color(0xFF0F172A)
val UmedtSlate800 = Color(0xFF1E293B)
val UmedtSlate700 = Color(0xFF334155)
val UmedtSlate400 = Color(0xFF94A3B8)
val UmedtSlate100 = Color(0xFFF1F5F9)
val UmedtEmerald500 = Color(0xFF10B981)
val UmedtEmerald400 = Color(0xFF34D399)
val UmedtCyan500 = Color(0xFF06B6D4)
val UmedtAmber400 = Color(0xFFFBBF24)
val UmedtRose400 = Color(0xFFFB7185)

private val UmedtDarkColorScheme = darkColorScheme(
    primary = UmedtEmerald500,
    onPrimary = Color(0xFF022C22),
    primaryContainer = Color(0xFF064E3B),
    onPrimaryContainer = Color(0xFFA7F3D0),
    secondary = UmedtCyan500,
    onSecondary = Color(0xFF083344),
    secondaryContainer = Color(0xFF164E63),
    onSecondaryContainer = Color(0xFFCFFAFE),
    background = UmedtSlate950,
    onBackground = UmedtSlate100,
    surface = UmedtSlate900,
    onSurface = UmedtSlate100,
    surfaceVariant = UmedtSlate800,
    onSurfaceVariant = UmedtSlate400,
    outline = UmedtSlate700
)

@Composable
fun UmedtTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = UmedtDarkColorScheme,
        content = content
    )
}
