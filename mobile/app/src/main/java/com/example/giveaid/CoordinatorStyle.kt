package com.example.giveaid

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

internal val CoordinatorPine = Color(0xFF103E36)
internal val CoordinatorCanvas = Color(0xFFF2F6F3)
internal val CoordinatorLine = Color(0xFFDCE8E1)

private val coordinatorColors = lightColorScheme(
    primary = Color(0xFF135D49), onPrimary = Color.White,
    primaryContainer = Color(0xFFDCEFE5), onPrimaryContainer = Color(0xFF134537),
    secondary = Color(0xFF4A6559), secondaryContainer = Color(0xFFE6EFEA),
    onSecondaryContainer = Color(0xFF24493A),
    tertiary = Color(0xFF835217), tertiaryContainer = Color(0xFFFFEACB),
    onTertiaryContainer = Color(0xFF603B12),
    background = CoordinatorCanvas, onBackground = Color(0xFF17372E),
    surface = Color.White, onSurface = Color(0xFF17372E),
    surfaceVariant = Color(0xFFE7EEE9), onSurfaceVariant = Color(0xFF485F55),
    surfaceContainer = Color(0xFFE9F1EC), surfaceContainerHigh = Color(0xFFE6EFE9),
    outline = Color(0xFF687F72), outlineVariant = CoordinatorLine,
    error = Color(0xFF9E3035), errorContainer = Color(0xFFFFE8E7)
)

@Composable
internal fun CoordinatorTheme(content: @Composable () -> Unit) {
    MaterialTheme(colorScheme = coordinatorColors, content = content)
}

@Composable
internal fun CoordinatorPanel(
    modifier: Modifier = Modifier,
    tinted: Boolean = false,
    content: @Composable ColumnScope.() -> Unit
) {
    Surface(
        modifier.fillMaxWidth(), shape = RoundedCornerShape(20.dp),
        color = if (tinted) MaterialTheme.colorScheme.surfaceContainer else MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, CoordinatorLine)
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
    }
}

@Composable
internal fun CoordinatorPill(label: String, attention: Boolean = false) {
    val colors = MaterialTheme.colorScheme
    Surface(
        shape = CircleShape,
        color = if (attention) colors.tertiaryContainer else colors.primaryContainer,
        contentColor = if (attention) colors.onTertiaryContainer else colors.onPrimaryContainer
    ) {
        Text(label, Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Bold)
    }
}

@Composable
internal fun CoordinatorBanner(title: String, caption: String? = null, content: @Composable ColumnScope.() -> Unit = {}) {
    val shape = RoundedCornerShape(24.dp)
    Surface(Modifier.fillMaxWidth(), shape = shape, color = CoordinatorPine, contentColor = Color.White) {
        Column(
            Modifier.background(Brush.linearGradient(listOf(CoordinatorPine, Color(0xFF235E4C)))).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(9.dp)
        ) {
            if (!caption.isNullOrBlank()) Text(caption, color = Color(0xFFBDE1D0), style = MaterialTheme.typography.labelLarge)
            Text(title, color = Color.White, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            content()
        }
    }
}

@Composable
internal fun CoordinatorEmpty(message: String) {
    CoordinatorPanel(tinted = true) {
        Text(message, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
internal fun CoordinatorIdentity(name: String, detail: String, trailing: (@Composable () -> Unit)? = null) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        Surface(Modifier.size(42.dp), shape = RoundedCornerShape(14.dp), color = MaterialTheme.colorScheme.primaryContainer) {
            Box(contentAlignment = Alignment.Center) {
                Text(name.trim().split(Regex("\\s+")).takeLast(2).mapNotNull { it.firstOrNull()?.uppercase() }.joinToString(""),
                    fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.onPrimaryContainer)
            }
        }
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            if (detail.isNotBlank()) Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        trailing?.invoke()
    }
}
