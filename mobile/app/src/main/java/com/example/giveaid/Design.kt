package com.example.giveaid

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp

@Composable
internal fun EditorialBanner(title: String, detail: String, warm: Boolean = false) {
    val background = if (warm) listOf(Color(0xFF572F22), Color(0xFF8B4E2E)) else listOf(Forest, Color(0xFF2A5C47))
    Box(
        Modifier.fillMaxWidth().clip(MaterialTheme.shapes.large)
            .background(Brush.horizontalGradient(background))
    ) {
        Canvas(Modifier.matchParentSize()) {
            val center = Offset(size.width * .93f, size.height * .25f)
            drawCircle(Apricot.copy(alpha = .17f), size.height * .54f, center)
            drawCircle(Apricot.copy(alpha = .34f), size.height * .68f, center, style = Stroke(1.4.dp.toPx()))
            drawCircle(Apricot.copy(alpha = .45f), 4.dp.toPx(), Offset(size.width * .82f, size.height * .77f))
        }
        Column(Modifier.fillMaxWidth(.84f).padding(20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(title, color = Color.White, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            if (detail.isNotBlank()) Text(detail, color = Color(0xFFFFEDD8), style = MaterialTheme.typography.bodyMedium)
        }
    }
}

@Composable
internal fun ActionTile(
    title: String, icon: Int, modifier: Modifier = Modifier,
    detail: String = "", warm: Boolean = false, action: () -> Unit
) {
    val colors = MaterialTheme.colorScheme
    val tint = if (warm) colors.tertiaryContainer else colors.primaryContainer
    val ink = if (warm) colors.onTertiaryContainer else colors.onPrimaryContainer
    Card(action, modifier, shape = MaterialTheme.shapes.medium,
        colors = CardDefaults.cardColors(containerColor = colors.surfaceContainerLow)) {
        Row(
            Modifier.fillMaxWidth().heightIn(min = 66.dp).padding(horizontal = 12.dp, vertical = 10.dp),
            verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Surface(Modifier.size(38.dp), shape = CircleShape, color = tint, contentColor = ink) {
                Box(contentAlignment = Alignment.Center) { TabIcon(icon) }
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                Text(title, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.titleSmall)
                if (detail.isNotBlank()) Text(detail, color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@Composable
internal fun GuestAccount(login: () -> Unit) {
    Screen {
        EditorialBanner("Tài khoản Give-AID", "Đăng nhập để theo dõi những đóng góp và hoạt động tình nguyện của bạn.")
        Primary("Đăng nhập hoặc tạo tài khoản", action = login)
    }
}
