package com.example.giveaid

import android.animation.ValueAnimator
import android.graphics.BitmapFactory
import android.os.Build
import androidx.compose.animation.core.animateDpAsState
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.collectIsDraggedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun GiveAidHome(
    gateway: Gateway,
    support: (String) -> Unit,
    openCampaign: (String) -> Unit,
    openFeed: () -> Unit
) {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    var content by remember { mutableStateOf<JSONObject?>(null) }
    var campaigns by remember { mutableStateOf<List<JSONObject>?>(null) }
    var campaignError by remember { mutableStateOf(false) }
    var refresh by remember { mutableIntStateOf(0) }
    var refreshing by remember { mutableStateOf(false) }

    LaunchedEffect(gateway, lifecycle, refresh) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            launch {
                while (true) {
                    try {
                        campaigns = gateway.get("/api/campaigns?page=1").rows().take(4)
                        campaignError = false
                    } catch (cancelled: CancellationException) {
                        throw cancelled
                    } catch (_: Exception) {
                        campaignError = true
                    } finally {
                        refreshing = false
                    }
                    delay(30_000)
                }
            }
            launch {
                while (true) {
                    try {
                        val updated = gateway.homeContent()
                        if (updated.toString() != content?.toString()) content = updated
                    } catch (cancelled: CancellationException) {
                        throw cancelled
                    } catch (_: Exception) {
                        // Keep the last editorial content while the gateway is unreachable.
                    }
                    delay(60_000)
                }
            }
        }
    }

    val categories = content?.rows("causes").orEmpty()
    val moments = content?.rows("moments").orEmpty()
    val stories = content?.rows("stories").orEmpty()
    val labels = campaignCauses + categories.associate { it.text("code") to it.text("name") }
    val uriHandler = LocalUriHandler.current
    val fallback = remember {
        json("src" to "/images/slide-1.jpg", "alt" to "Trao nhu yếu phẩm hỗ trợ người dân sau mưa lũ",
            "title" to "Một hành động nhỏ,", "accent" to "một hy vọng lớn.")
    }

    PullToRefreshBox(
        isRefreshing = refreshing,
        onRefresh = { refreshing = true; refresh++ },
        modifier = Modifier.fillMaxSize()
    ) {
        LazyColumn(
            contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 28.dp),
            verticalArrangement = Arrangement.spacedBy(15.dp)
        ) {
            item("actions") {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    ActionTile("Ủng hộ", 5, Modifier.weight(1f), warm = true) { support("") }
                    ActionTile("Bảng tin", 2, Modifier.weight(1f), action = openFeed)
                }
            }
            item("hero") {
                HomeHero(gateway, content?.rows("slides").orEmpty().ifEmpty { listOf(fallback) }, refresh) { support("") }
            }
            if (categories.isNotEmpty()) item("causes") {
                HomePhotoRail(gateway, "Chung tay vì điều bạn tin tưởng", categories, "image", "name", refresh) {
                    support(it.text("code"))
                }
            }
            item("campaign-heading") {
                Column {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Box(Modifier.weight(1f)) { HomeHeading("Chiến dịch mới") }
                        TextButton({ support("") }) { Text("Xem tất cả chiến dịch →") }
                    }
                    if (campaignError) {
                        Text(if (campaigns == null) "Chưa tải được chiến dịch." else "Đang hiển thị danh sách đã tải gần nhất.")
                        TextButton({ refreshing = true; refresh++ }) { Text("Thử lại") }
                    } else if (campaigns == null) {
                        LinearProgressIndicator(Modifier.fillMaxWidth())
                    } else if (campaigns.orEmpty().isEmpty()) {
                        Text("Chưa có chiến dịch được công bố.")
                    }
                }
            }
            items(campaigns.orEmpty(), key = { "campaign-" + it.text("id") }) {
                CampaignTile(gateway, it, labels, openCampaign, imageRevision = refresh)
            }
            if (moments.isNotEmpty()) item("moments") {
                HomePhotoRail(gateway, "Những khoảnh khắc sẻ chia", moments, "src", "label", refresh)
            }
            if (stories.isNotEmpty()) item("stories-heading") {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    HomeHeading("Những câu chuyện cần bạn chung tay")
                }
            }
            items(stories, key = { "story-" + it.text("id") }) { story ->
                OutlinedCard(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(publicCopy(story.text("category")), color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.labelLarge)
                        Text(publicCopy(story.text("title")), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.SemiBold)
                        Text(publicCopy(story.text("place")), style = MaterialTheme.typography.labelMedium)
                        Text(publicCopy(story.text("summary")), color = MaterialTheme.colorScheme.onSurfaceVariant)
                        val source = story.text("source")
                        if (source.startsWith("https://")) TextButton({ runCatching { uriHandler.openUri(source) } }) {
                            Text(copy(story.text("sourceLabel")) + " ↗")
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun HomeHeading(title: String) {
    Text(title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
}

@Composable
private fun HomeHero(gateway: Gateway, slides: List<JSONObject>, refresh: Int, support: () -> Unit) {
    val pager = rememberPagerState { slides.size }
    val scope = rememberCoroutineScope()
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val isDragged by pager.interactionSource.collectIsDraggedAsState()

    LaunchedEffect(lifecycle, pager.settledPage, slides.size, isDragged) {
        if (slides.size < 2 || isDragged) return@LaunchedEffect
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) {
                delay(3_000)
                val animationsEnabled = Build.VERSION.SDK_INT < 26 || ValueAnimator.areAnimatorsEnabled()
                if (animationsEnabled && !pager.isScrollInProgress) {
                    pager.animateScrollToPage((pager.settledPage + 1) % slides.size)
                }
            }
        }
    }

    Column {
        HorizontalPager(state = pager, modifier = Modifier.clip(MaterialTheme.shapes.extraLarge), beyondViewportPageCount = 1) { index ->
            val slide = slides[index]
            Box(Modifier.fillMaxWidth().background(Color(0xFF203C30))) {
                WebHomePhoto(gateway, slide.text("src"), slide.text("alt"), refresh, Modifier.matchParentSize().graphicsLayer {
                    val offset = (pager.currentPage - index + pager.currentPageOffsetFraction).coerceIn(-1f, 1f)
                    scaleX = 1.10f
                    scaleY = 1.10f
                    translationX = offset * size.width * .05f
                })
                Box(Modifier.matchParentSize().background(Brush.verticalGradient(listOf(Color(0x240A2015), Color(0xED0A2015)))))
                Column(
                    modifier = Modifier.fillMaxWidth().heightIn(min = 248.dp).padding(17.dp),
                    verticalArrangement = Arrangement.Bottom
                ) {
                    Text(publicCopy(slide.text("title")), color = Color.White, fontWeight = FontWeight.Bold, style = MaterialTheme.typography.headlineSmall)
                    Text(publicCopy(slide.text("accent")), color = Color(0xFFFFDA9B), fontWeight = FontWeight.Bold, style = MaterialTheme.typography.headlineSmall)
                    Spacer(Modifier.height(14.dp))
                    Button(support, colors = ButtonDefaults.buttonColors(
                        containerColor = Color(0xFFE4F5EA), contentColor = Color(0xFF104336)
                    )) { Text("Ủng hộ chiến dịch →", fontWeight = FontWeight.SemiBold) }
                }
            }
        }
        if (slides.size > 1) Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
            slides.forEachIndexed { index, _ ->
                val label = copy("Ảnh {0}", index + 1)
                val selected = pager.currentPage == index
                val width by animateDpAsState(if (selected) 24.dp else 7.dp, label = "slide indicator")
                IconButton(
                    onClick = { scope.launch { pager.animateScrollToPage(index) } },
                    modifier = Modifier.size(44.dp).semantics {
                        contentDescription = label
                        this.selected = selected
                    }
                ) {
                    Box(Modifier.size(width, 7.dp).clip(CircleShape)
                        .background(if (selected) MaterialTheme.colorScheme.tertiary else MaterialTheme.colorScheme.outlineVariant))
                }
            }
        }
    }
}

@Composable
private fun HomePhotoRail(
    gateway: Gateway,
    title: String,
    entries: List<JSONObject>,
    imageField: String,
    labelField: String,
    refresh: Int,
    select: ((JSONObject) -> Unit)? = null
) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        HomeHeading(title)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            items(entries, key = { it.text(imageField) }) { entry ->
                val label = publicCopy(entry.text(labelField))
                val tile: @Composable () -> Unit = {
                    Box(Modifier.fillMaxWidth().height(118.dp).background(Color(0xFF203C30))) {
                        WebHomePhoto(gateway, entry.text(imageField), entry.text("alt"), refresh, Modifier.matchParentSize())
                        Box(Modifier.matchParentSize().background(Brush.verticalGradient(listOf(Color.Transparent, Color(0xDB0A2015)))))
                        Text(label, Modifier.align(Alignment.BottomStart).padding(10.dp),
                            color = Color.White, style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.Bold)
                    }
                }
                if (select != null) Card(onClick = { select(entry) }, modifier = Modifier.width(144.dp)) { tile() }
                else Card(modifier = Modifier.width(170.dp)) { tile() }
            }
        }
    }
}

@Composable
internal fun WebHomePhoto(gateway: Gateway, src: String, alt: String, refresh: Int, modifier: Modifier) {
    RemotePhoto(src, alt, refresh, modifier) { gateway.homeImage(src) }
}

@Composable
internal fun RemotePhoto(src: String, alt: String, refresh: Int, modifier: Modifier,
                         contentScale: ContentScale = ContentScale.Crop, load: suspend () -> ByteArray) {
    val bitmap by produceState<android.graphics.Bitmap?>(null, src, refresh) {
        value = null
        try {
            val bytes = load()
            value = withContext(Dispatchers.Default) {
                val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
                var sample = 1
                val edge = maxOf(bounds.outWidth, bounds.outHeight)
                while (edge / sample > 1600) sample *= 2
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample })
            }
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            // The dark surface keeps the title legible if the image is unavailable.
        }
    }
    val description = publicCopy(alt)
    bitmap?.let { Image(it.asImageBitmap(), description.ifBlank { null }, modifier, contentScale = contentScale) }
}
