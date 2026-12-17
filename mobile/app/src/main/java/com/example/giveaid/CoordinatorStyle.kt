package com.example.giveaid

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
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
@Composable
internal fun CoordinatorPanel(
    modifier: Modifier = Modifier,
    tinted: Boolean = false,
    content: @Composable ColumnScope.() -> Unit
) = AidPanel(modifier, tinted, content)

@Composable
internal fun CoordinatorPill(label: String, attention: Boolean = false) = AidLabel(label, attention)

@Composable
internal fun CoordinatorBanner(title: String, caption: String? = null, content: @Composable ColumnScope.() -> Unit = {}) {
    val shape = MaterialTheme.shapes.large
    Surface(Modifier.fillMaxWidth(), shape = shape, color = CoordinatorPine, contentColor = Color.White) {
        Column(
            Modifier.background(Brush.linearGradient(listOf(CoordinatorPine, Color(0xFF1D6A56)))).padding(17.dp),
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
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            AidIconBadge(2)
            Text(message, Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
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
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
            Text(name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            if (detail.isNotBlank()) Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        trailing?.invoke()
    }
}
