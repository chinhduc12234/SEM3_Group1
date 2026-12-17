package com.example.giveaid

import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

private val lightGiveAid = lightColorScheme(
    primary = Color(0xFF105E51), onPrimary = Color.White,
    primaryContainer = Color(0xFFDAF1E8), onPrimaryContainer = Color(0xFF104336),
    secondary = Color(0xFF415E55), secondaryContainer = Color(0xFFE4EFEA), onSecondaryContainer = Color(0xFF24483E),
    tertiary = Color(0xFF794619), tertiaryContainer = Color(0xFFFFECD5), onTertiaryContainer = Color(0xFF62380F),
    background = Color(0xFFF4F8F5), onBackground = Color(0xFF162A24),
    surface = Color.White, onSurface = Color(0xFF162A24),
    surfaceVariant = Color(0xFFE6EFE9), onSurfaceVariant = Color(0xFF4C635A),
    surfaceContainerLowest = Color.White, surfaceContainerLow = Color(0xFFF4F8F5),
    surfaceContainer = Color(0xFFEDF5EF), surfaceContainerHigh = Color(0xFFE6EFE9),
    surfaceContainerHighest = Color(0xFFDFEAE3), outline = Color(0xFF71847B), outlineVariant = Color(0xFFD6E4DD),
    error = Color(0xFF9D3036), onError = Color.White, errorContainer = Color(0xFFFFE7E6), onErrorContainer = Color(0xFF7E2028)
)

private val darkGiveAid = darkColorScheme(
    primary = Color(0xFF99DFC6), onPrimary = Color(0xFF10382C),
    primaryContainer = Color(0xFF184D3F), onPrimaryContainer = Color(0xFFD0F6E6),
    secondary = Color(0xFFB6CCC1), secondaryContainer = Color(0xFF2C4239), onSecondaryContainer = Color(0xFFDBEEE3),
    tertiary = Color(0xFFFFCC93), tertiaryContainer = Color(0xFF50371F), onTertiaryContainer = Color(0xFFFFE3C6),
    background = Color(0xFF111E19), onBackground = Color(0xFFE2EFE7),
    surface = Color(0xFF192823), onSurface = Color(0xFFE2EFE7),
    surfaceVariant = Color(0xFF30433A), onSurfaceVariant = Color(0xFFB9CDC3),
    surfaceContainerLowest = Color(0xFF111E19), surfaceContainerLow = Color(0xFF192823),
    surfaceContainer = Color(0xFF21322B), surfaceContainerHigh = Color(0xFF283A32),
    surfaceContainerHighest = Color(0xFF30443A), outline = Color(0xFF8C9E94), outlineVariant = Color(0xFF394D43),
    error = Color(0xFFFFB4AE), errorContainer = Color(0xFF59292A), onErrorContainer = Color(0xFFFFDAD8)
)

private val baseType = Typography()
private val giveAidType = baseType.copy(
    displaySmall = baseType.displaySmall.copy(fontWeight = FontWeight.Bold, letterSpacing = (-.8).sp),
    headlineMedium = baseType.headlineMedium.copy(fontWeight = FontWeight.Bold, letterSpacing = (-.55).sp),
    headlineSmall = baseType.headlineSmall.copy(fontWeight = FontWeight.Bold, letterSpacing = (-.42).sp),
    titleLarge = baseType.titleLarge.copy(fontWeight = FontWeight.Bold, letterSpacing = (-.25).sp),
    labelLarge = baseType.labelLarge.copy(fontWeight = FontWeight.SemiBold)
)

@Composable
internal fun GiveAidTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = if (isSystemInDarkTheme()) darkGiveAid else lightGiveAid,
        typography = giveAidType,
        shapes = Shapes(
            extraSmall = RoundedCornerShape(8.dp), small = RoundedCornerShape(12.dp),
            medium = RoundedCornerShape(16.dp), large = RoundedCornerShape(22.dp),
            extraLarge = RoundedCornerShape(30.dp)
        ),
        content = content
    )
}

@Composable
internal fun AidPanel(
    modifier: Modifier = Modifier,
    tinted: Boolean = false,
    content: @Composable ColumnScope.() -> Unit
) {
    val colors = MaterialTheme.colorScheme
    Surface(modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large,
        color = if (tinted) colors.surfaceContainer else colors.surface,
        border = BorderStroke(1.dp, colors.outlineVariant)) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp), content = content)
    }
}

@Composable
internal fun AidIconBadge(icon: Int, warm: Boolean = false, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    Surface(modifier.size(42.dp), shape = MaterialTheme.shapes.medium,
        color = if (warm) colors.tertiaryContainer else colors.primaryContainer,
        contentColor = if (warm) colors.onTertiaryContainer else colors.onPrimaryContainer) {
        Box(contentAlignment = Alignment.Center) { TabIcon(icon) }
    }
}

@Composable
internal fun AidLabel(label: String, warm: Boolean = false) {
    val colors = MaterialTheme.colorScheme
    Surface(shape = CircleShape,
        color = if (warm) colors.tertiaryContainer else colors.primaryContainer,
        contentColor = if (warm) colors.onTertiaryContainer else colors.onPrimaryContainer) {
        Text(label, Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
            style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
internal fun AidMeter(fraction: Float, modifier: Modifier = Modifier, warm: Boolean = false) {
    val progress by animateFloatAsState(fraction.coerceIn(0f, 1f), tween(480), label = "progress")
    val colors = MaterialTheme.colorScheme
    LinearProgressIndicator(
        progress = { progress },
        modifier = modifier.fillMaxWidth().height(7.dp).clip(CircleShape),
        color = if (warm) colors.tertiary else colors.primary,
        trackColor = colors.surfaceContainerHighest,
        gapSize = 0.dp,
        drawStopIndicator = {}
    )
}

@Composable
internal fun AidEmpty(title: String, detail: String = "", icon: Int = 2, actions: @Composable () -> Unit = {}) {
    AidPanel(tinted = true) {
        AidIconBadge(icon)
        Section(title, detail)
        actions()
    }
}

@Composable
internal fun EditorialBanner(title: String, detail: String, warm: Boolean = false) {
    val colors = MaterialTheme.colorScheme
    val tint = if (warm) colors.tertiaryContainer else colors.primaryContainer
    val ink = if (warm) colors.onTertiaryContainer else colors.onPrimaryContainer
    Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large, color = tint, contentColor = ink) {
        Box {
            Canvas(Modifier.matchParentSize()) {
                val center = Offset(size.width, size.height * .22f)
                drawCircle(ink.copy(alpha = .045f), size.height * .8f, center)
                drawCircle(ink.copy(alpha = .12f), size.height * .98f, center, style = Stroke(1.dp.toPx()))
            }
            Column(Modifier.fillMaxWidth().padding(18.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.headlineSmall)
                if (detail.isNotBlank()) Text(detail, style = MaterialTheme.typography.bodyMedium)
            }
        }
    }
}

@Composable
internal fun ActionTile(
    title: String, icon: Int, modifier: Modifier = Modifier,
    detail: String = "", warm: Boolean = false, action: () -> Unit
) {
    val colors = MaterialTheme.colorScheme
    Surface(action, modifier, shape = MaterialTheme.shapes.large,
        color = colors.surface, border = BorderStroke(1.dp, colors.outlineVariant)) {
        Column(Modifier.fillMaxWidth().heightIn(min = 94.dp).padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(7.dp)) {
            AidIconBadge(icon, warm)
            Text(title, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
            if (detail.isNotBlank()) Text(detail, color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
        }
    }
}

@Composable
internal fun AidMenuItem(title: String, icon: Int, detail: String = "", action: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Surface(action, Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large,
        color = colors.surface, border = BorderStroke(1.dp, colors.outlineVariant)) {
        Row(Modifier.fillMaxWidth().heightIn(min = 64.dp).padding(horizontal = 12.dp, vertical = 9.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
            AidIconBadge(icon)
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                if (detail.isNotBlank()) Text(detail, style = MaterialTheme.typography.bodySmall, color = colors.onSurfaceVariant)
            }
            Text("›", color = colors.primary, style = MaterialTheme.typography.titleLarge)
        }
    }
}

@Composable
internal fun GuestAccount(login: () -> Unit) {
    Screen {
        AidEmpty("Tài khoản Give-AID", "Đăng nhập để theo dõi những đóng góp và hoạt động tình nguyện của bạn.", icon = 4) {
            Primary("Đăng nhập hoặc tạo tài khoản", action = login)
        }
    }
}
