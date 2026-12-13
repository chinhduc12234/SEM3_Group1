package com.example.giveaid

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Fill
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import org.json.JSONObject

internal const val maxFeedPhotos = 4

internal fun JSONObject.feedImageCount() = optInt("imageCount", if (optBoolean("hasImage")) 1 else 0)
    .coerceIn(0, maxFeedPhotos)

internal data class FeedGallerySelection(val postId: String, val count: Int, val first: Int)

@Composable
internal fun FeedPhotoGrid(
    gateway: Gateway, postId: String, count: Int, revision: Int, onImage: (Int) -> Unit
) {
    val gap = 3.dp
    val openImage = copy("Mở ảnh")
    val tile: @Composable (Int, Modifier) -> Unit = { position, modifier ->
        FeedPhoto(
            gateway, postId, position, count, revision,
            modifier.clickable(role = Role.Button, onClickLabel = openImage) { onImage(position) }
        )
    }
    Box(Modifier.fillMaxWidth().aspectRatio(4f / 3f).clip(RoundedCornerShape(17.dp))) {
        when (count) {
            1 -> tile(0, Modifier.matchParentSize())
            2 -> Row(Modifier.matchParentSize(), horizontalArrangement = Arrangement.spacedBy(gap)) {
                repeat(2) { tile(it, Modifier.weight(1f).fillMaxHeight()) }
            }
            else -> Row(Modifier.matchParentSize(), horizontalArrangement = Arrangement.spacedBy(gap)) {
                repeat(2) { column ->
                    val split = count == 4 || column == 1
                    Column(Modifier.weight(1f).fillMaxHeight(), verticalArrangement = Arrangement.spacedBy(gap)) {
                        tile(column, Modifier.weight(1f).fillMaxWidth())
                        if (split) tile(if (count == 4) column + 2 else 2, Modifier.weight(1f).fillMaxWidth())
                    }
                }
            }
        }
    }
}

@Composable
internal fun FeedGallery(gateway: Gateway, selection: FeedGallerySelection, revision: Int, close: () -> Unit) {
    val pager = rememberPagerState(selection.first) { selection.count }
    Dialog(
        onDismissRequest = close,
        properties = DialogProperties(usePlatformDefaultWidth = false, decorFitsSystemWindows = false)
    ) {
        Column(Modifier.fillMaxSize().background(Color(0xFF101713)).safeDrawingPadding()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically) {
                IconButton(close) { FeedIcon(FeedGlyph.Close, copy("Đóng ảnh"), tint = Color.White) }
                Spacer(Modifier.width(6.dp))
                Text("Ảnh bài viết", Modifier.weight(1f), color = Color.White,
                    style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text("${pager.settledPage + 1} / ${selection.count}", Modifier.padding(end = 12.dp),
                    color = Color(0xFFCCDAD0), style = MaterialTheme.typography.labelLarge)
            }
            HorizontalPager(state = pager, modifier = Modifier.fillMaxWidth().weight(1f)) { index ->
                FeedPhoto(gateway, selection.postId, index, selection.count, revision, Modifier.fillMaxSize(), fullscreen = true)
            }
        }
    }
}

@Composable
private fun FeedPhoto(gateway: Gateway, postId: String, position: Int, count: Int, revision: Int,
                      modifier: Modifier, fullscreen: Boolean = false) {
    val path = "$feedPath/$postId/image" + if (position == 0) "" else "/$position"
    val description = if (count == 1) copy("Ảnh bài viết") else copy("Ảnh {0} trên {1}", position + 1, count)
    val colors = MaterialTheme.colorScheme
    Box(modifier.background(if (fullscreen) Color(0xFF101713) else colors.surfaceVariant)
        .semantics { contentDescription = description }, contentAlignment = Alignment.Center) {
        FeedIcon(FeedGlyph.Photo, null, tint = if (fullscreen) Color(0xFF879B8E) else colors.outline)
        RemotePhoto(path, "", revision, Modifier.matchParentSize(),
            contentScale = if (fullscreen) ContentScale.Fit else ContentScale.Crop) { gateway.bytes(path) }
    }
}

internal enum class FeedGlyph { Add, Bookmark, Check, Close, Comment, Follow, Heart, HeartFilled, More, Photo }

@Composable
internal fun FeedIcon(
    glyph: FeedGlyph, description: String?, modifier: Modifier = Modifier,
    tint: Color = LocalContentColor.current
) {
    val icon = modifier.size(22.dp)
    Canvas(if (description == null) icon else icon.semantics { contentDescription = description }) {
        scale(size.width / 24f, size.height / 24f, pivot = Offset.Zero) {
            val stroke = Stroke(width = 1.75f, cap = StrokeCap.Round, join = StrokeJoin.Round)
            fun line(x: Float, y: Float, toX: Float, toY: Float) {
                drawLine(tint, Offset(x, y), Offset(toX, toY), 1.75f, cap = StrokeCap.Round)
            }
            fun ring(x: Float, y: Float, radius: Float) {
                drawCircle(tint, radius, Offset(x, y), style = stroke)
            }
            when (glyph) {
                FeedGlyph.Add -> {
                    line(12f, 5f, 12f, 19f)
                    line(5f, 12f, 19f, 12f)
                }
                FeedGlyph.Bookmark -> drawPath(Path().apply {
                    moveTo(6f, 4f)
                    lineTo(18f, 4f)
                    lineTo(18f, 20f)
                    lineTo(12f, 16f)
                    lineTo(6f, 20f)
                    close()
                }, tint, style = stroke)
                FeedGlyph.Check -> {
                    line(5f, 12f, 10f, 17f)
                    line(10f, 17f, 19f, 8f)
                }
                FeedGlyph.Close -> {
                    line(6f, 6f, 18f, 18f)
                    line(18f, 6f, 6f, 18f)
                }
                FeedGlyph.Comment -> {
                    drawPath(Path().apply {
                        moveTo(5f, 17f)
                        cubicTo(0f, 12f, 4f, 4f, 12f, 4f)
                        cubicTo(17.6f, 4f, 21f, 7.5f, 21f, 12f)
                        cubicTo(21f, 17f, 16.4f, 20f, 10f, 19.5f)
                        lineTo(4f, 21f)
                        close()
                    }, tint, style = stroke)
                    line(8f, 10f, 16f, 10f)
                    line(8f, 14f, 13f, 14f)
                }
                FeedGlyph.Follow -> {
                    ring(9f, 7f, 3.5f)
                    drawPath(Path().apply {
                        moveTo(2.5f, 20f)
                        lineTo(2.5f, 18f)
                        cubicTo(2.5f, 13f, 11f, 12f, 14f, 15f)
                    }, tint, style = stroke)
                    line(18.5f, 10f, 18.5f, 18f)
                    line(14.5f, 14f, 22.5f, 14f)
                }
                FeedGlyph.Heart, FeedGlyph.HeartFilled -> drawPath(Path().apply {
                    moveTo(12f, 20.7f)
                    cubicTo(8.5f, 18.2f, 2.7f, 13.9f, 2.7f, 8.9f)
                    cubicTo(2.7f, 4.1f, 8.8f, 2.7f, 12f, 7.2f)
                    cubicTo(15.2f, 2.7f, 21.3f, 4.1f, 21.3f, 8.9f)
                    cubicTo(21.3f, 13.9f, 15.5f, 18.2f, 12f, 20.7f)
                    close()
                }, tint, style = if (glyph == FeedGlyph.HeartFilled) Fill else stroke)
                FeedGlyph.More -> listOf(5f, 12f, 19f).forEach { drawCircle(tint, 1.55f, Offset(it, 12f)) }
                FeedGlyph.Photo -> {
                    drawRoundRect(tint, Offset(3f, 4f), Size(18f, 16f), CornerRadius(3f), style = stroke)
                    ring(8.5f, 9f, 1.4f)
                    drawPath(Path().apply {
                        moveTo(4f, 17f)
                        lineTo(9f, 13f)
                        lineTo(12f, 15f)
                        lineTo(16f, 11f)
                        lineTo(20f, 15f)
                    }, tint, style = stroke)
                }
            }
        }
    }
}

