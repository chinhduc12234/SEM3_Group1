package com.example.giveaid

import android.content.Context
import androidx.compose.animation.AnimatedContent
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.material3.Text as MaterialText
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.edit
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Locale
import java.util.TimeZone

internal const val feedPath = "/api/organizations/feed"

@Composable
internal fun feedSurface() = MaterialTheme.colorScheme.background

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun CommunityFeed(gateway: Gateway, userId: String?, login: () -> Unit) {
    var following by rememberSaveable(userId) { mutableStateOf(false) }
    val colors = MaterialTheme.colorScheme

    Column(Modifier.fillMaxSize().background(feedSurface()), horizontalAlignment = Alignment.CenterHorizontally) {
        SecondaryScrollableTabRow(
            selectedTabIndex = if (following) 1 else 0,
            modifier = Modifier.widthIn(max = 640.dp).fillMaxWidth(),
            containerColor = feedSurface(),
            edgePadding = 0.dp,
            indicator = {
                TabRowDefaults.SecondaryIndicator(
                    Modifier.tabIndicatorOffset(if (following) 1 else 0, matchContentSize = true)
                        .clip(RoundedCornerShape(topStart = 3.dp, topEnd = 3.dp)),
                    height = 3.dp,
                    color = colors.primary
                )
            },
            divider = { HorizontalDivider(color = colors.outlineVariant.copy(alpha = .65f)) }
        ) {
            listOf("Nổi bật", "Đang theo dõi").forEachIndexed { index, title ->
                val active = following == (index == 1)
                Tab(
                    selected = active,
                    onClick = { following = index == 1 },
                    selectedContentColor = colors.primary,
                    unselectedContentColor = colors.onSurfaceVariant,
                    text = { Text(title, fontWeight = if (active) FontWeight.Bold else FontWeight.Medium) }
                )
            }
        }
        key(userId, following) {
            FeedTimeline(gateway, userId, following, login, showFeatured = { following = false })
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FeedTimeline(gateway: Gateway, userId: String?, following: Boolean, login: () -> Unit,
                         showFeatured: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val listState = rememberLazyListState()
    val savedPrefs = remember(context) { context.getSharedPreferences("community_saved_posts", Context.MODE_PRIVATE) }
    val savedKey = userId ?: "guest"
    var savedPosts by remember(savedKey) { mutableStateOf(savedPrefs.getStringSet(savedKey, emptySet()).orEmpty().toSet()) }
    var posts by remember { mutableStateOf(emptyList<JSONObject>()) }
    var page by remember { mutableIntStateOf(0) }
    var revision by remember { mutableIntStateOf(0) }
    var hasMore by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }
    var requestedPage by remember { mutableIntStateOf(1) }
    var commentsFor by remember { mutableStateOf<JSONObject?>(null) }
    var gallery by remember { mutableStateOf<FeedGallerySelection?>(null) }
    var loginHeading by remember { mutableStateOf("") }
    var composing by remember { mutableStateOf(false) }
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    val toast = remember { SnackbarHostState() }
    val pending = remember { mutableStateMapOf<String, Unit>() }
    val colors = MaterialTheme.colorScheme
    val publishedMessage = copy("Đã đăng bài trên Bảng tin.")
    val publishers = if (!following && userId != null) rememberServerData(userId, gateway) {
        gateway.get("/api/organizations/workspaces/mine").rows().filter { org ->
            val roles = org.optJSONArray("roles")
            roles != null && (0 until roles.length()).any { roles.optString(it) in setOf("OWNER", "CAMPAIGN_MANAGER") }
        }
    } else null
    val organizations = publishers?.result?.getOrNull().orEmpty()

    suspend fun load(next: Int) {
        if (loading || pending.isNotEmpty()) return
        requestedPage = next
        loading = true
        error = ""
        try {
            val result = gateway.get("$feedPath?page=$next&following=$following") as JSONObject
            val items = result.rows("items")
            posts = (if (next == 1) items else posts + items).distinctBy { it.text("id") }
            if (next == 1) {
                revision++
                listState.requestScrollToItem(0)
            }
            page = next
            hasMore = result.optBoolean("hasMore")
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            error = errorMessage(failure)
        } finally {
            loading = false
        }
    }

    fun update(key: String, id: String, transform: JSONObject.() -> Unit) {
        posts = posts.map { if (it.text(key) == id) JSONObject(it.toString()).apply(transform) else it }
    }

    fun interact(key: String, signInTitle: String, action: suspend () -> Unit) {
        if (userId == null) {
            loginHeading = signInTitle
        } else if (!loading && pending.isEmpty()) {
            pending[key] = Unit
            scope.launch {
                val failure = try {
                    action()
                    null
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (error: Exception) {
                    errorMessage(error)
                } finally {
                    pending.remove(key)
                }
                if (failure != null) toast.showSnackbar(failure)
                else if (following && key.startsWith("follow:")) load(1)
            }
        }
    }

    LaunchedEffect(gateway) {
        if (following && userId == null) page = 1 else load(1)
    }
    LaunchedEffect(gateway, following, userId, composing) {
        while (true) {
            delay(30_000)
            if (!composing && (!following || userId != null)) load(1)
        }
    }
    LaunchedEffect(Unit) {
        while (true) {
            delay(60_000)
            now = System.currentTimeMillis()
        }
    }

    Box(Modifier.widthIn(max = 640.dp).fillMaxSize()) {
        PullToRefreshBox(
            isRefreshing = loading && page > 0,
            onRefresh = { if (!composing && (!following || userId != null)) scope.launch { load(1) } },
            modifier = Modifier.fillMaxSize()
        ) {
            LazyColumn(Modifier.fillMaxSize(), state = listState, contentPadding = PaddingValues(bottom = 16.dp)) {
                if (organizations.isNotEmpty()) item("compose") {
                    Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 4.dp),
                        horizontalArrangement = Arrangement.End) {
                        TextButton(onClick = { composing = true }, enabled = !loading && pending.isEmpty()) {
                            FeedIcon(FeedGlyph.Add, null)
                            Spacer(Modifier.width(6.dp))
                            Text("Viết bài cho tổ chức", fontWeight = FontWeight.SemiBold)
                        }
                    }
                    HorizontalDivider(color = colors.outlineVariant.copy(alpha = .5f))
                }
                if (publishers?.result?.isFailure == true) item("publish-permissions") {
                    TextButton(publishers::refresh, Modifier.padding(horizontal = 14.dp)) {
                        Text("Kiểm tra lại quyền đăng bài")
                    }
                }
                if (page == 0 && error.isEmpty()) items(2, key = { "skeleton-$it" }) { FeedSkeletonCard() }
                if (page > 0 && !loading && error.isEmpty() && posts.isEmpty()) item("empty") {
                    FeedEmptyState(
                        following,
                        action = if (userId == null) login else showFeatured,
                        actionText = if (userId == null) "Đăng nhập" else "Xem bài nổi bật"
                    )
                }
                items(posts, key = { it.text("id") }) { post ->
                    val id = post.text("id")
                    val organizationId = post.text("organizationId")
                    val liked = post.optBoolean("liked")
                    val followsOrganization = post.optBoolean("following")
                    FeedCard(
                        gateway = gateway, post = post, now = now, revision = revision,
                        enabled = !loading && pending.isEmpty(), saved = id in savedPosts,
                        modifier = Modifier.animateItem(),
                        onSave = {
                            savedPosts = if (id in savedPosts) savedPosts - id else savedPosts + id
                            savedPrefs.edit { putStringSet(savedKey, savedPosts) }
                        },
                        onLike = {
                            interact("like:$id", "Đăng nhập để thả tim") {
                                val path = "$feedPath/$id/like"
                                val previousCount = post.optInt("likeCount")
                                update("id", id) {
                                    put("liked", !liked)
                                    put("likeCount", (previousCount + if (liked) -1 else 1).coerceAtLeast(0))
                                }
                                try {
                                    val result = (if (liked) gateway.delete(path) else gateway.put(path, json())) as JSONObject
                                    update("id", id) {
                                        put("liked", result.getBoolean("liked"))
                                        put("likeCount", result.getInt("likeCount"))
                                    }
                                } catch (cancelled: CancellationException) {
                                    throw cancelled
                                } catch (failure: Exception) {
                                    update("id", id) {
                                        put("liked", liked)
                                        put("likeCount", previousCount)
                                    }
                                    throw failure
                                }
                            }
                        },
                        onFollow = {
                            interact("follow:$organizationId", "Đăng nhập để theo dõi") {
                                val path = "$feedPath/following/$organizationId"
                                val result = (if (followsOrganization) gateway.delete(path) else gateway.put(path, json())) as JSONObject
                                val active = result.getBoolean("following")
                                if (following && !active) {
                                    posts = posts.filterNot { it.text("organizationId") == organizationId }
                                } else update("organizationId", organizationId) { put("following", active) }
                            }
                        },
                        onComments = { commentsFor = post },
                        onImage = { gallery = FeedGallerySelection(id, post.feedImageCount(), it) }
                    )
                }
                if (error.isNotEmpty()) item("error") {
                    Column(Modifier.fillMaxWidth().padding(24.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(error, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, color = colors.error)
                        OutlinedButton({ scope.launch { load(requestedPage) } }, enabled = !loading && pending.isEmpty()) {
                            Text("Thử lại")
                        }
                    }
                }
                if (hasMore && error.isEmpty()) item("more") {
                    Box(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 14.dp)) {
                        OutlinedButton({ scope.launch { load(page + 1) } },
                            enabled = !loading && pending.isEmpty(), modifier = Modifier.fillMaxWidth()) {
                            Text(if (loading) "Đang tải…" else "Xem thêm bài viết")
                        }
                    }
                }
            }
        }
        SnackbarHost(toast, Modifier.align(Alignment.BottomCenter))
    }

    gallery?.let { FeedGallery(gateway, it, revision) { gallery = null } }
    if (composing && organizations.isNotEmpty()) {
        FeedComposer(gateway, organizations, close = { composing = false }) {
            composing = false
            scope.launch {
                load(1)
                toast.showSnackbar(publishedMessage)
            }
        }
    }
    commentsFor?.let { post ->
        key(post.text("id")) {
            FeedComments(
                gateway, post, signedIn = userId != null, close = { commentsFor = null },
                login = { commentsFor = null; login() },
                onSent = { update("id", post.text("id")) { put("commentCount", optInt("commentCount") + 1) } }
            )
        }
    }
    if (loginHeading.isNotEmpty()) AlertDialog(
        onDismissRequest = { loginHeading = "" },
        title = { Text(loginHeading) },
        text = { Text("Dùng tài khoản Give-AID để tương tác với bài viết.") },
        confirmButton = { TextButton({ loginHeading = ""; login() }) { Text("Đăng nhập") } },
        dismissButton = { TextButton({ loginHeading = "" }) { Text("Để sau") } }
    )
}

@Composable
private fun FeedSkeletonCard() {
    val colors = MaterialTheme.colorScheme
    val transition = rememberInfiniteTransition(label = "feed loading")
    val alpha by transition.animateFloat(.48f, .9f, infiniteRepeatable(tween(760), RepeatMode.Reverse), label = "skeleton")
    val tint = colors.surfaceVariant.copy(alpha = alpha)
    Column(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 22.dp),
        verticalArrangement = Arrangement.spacedBy(15.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Box(Modifier.size(44.dp).background(tint, CircleShape))
            Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                Box(Modifier.width(152.dp).height(12.dp).background(tint, CircleShape))
                Box(Modifier.width(96.dp).height(9.dp).background(tint, CircleShape))
            }
        }
        Box(Modifier.fillMaxWidth(.86f).height(11.dp).background(tint, CircleShape))
        Box(Modifier.fillMaxWidth().aspectRatio(4f / 3f).background(tint, RoundedCornerShape(17.dp)))
    }
    FeedDivider()
}

@Composable
private fun FeedEmptyState(following: Boolean, action: () -> Unit, actionText: String) {
    val colors = MaterialTheme.colorScheme
    Column(Modifier.fillMaxWidth().padding(horizontal = 36.dp, vertical = 52.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Surface(Modifier.size(62.dp), shape = CircleShape,
            color = colors.tertiaryContainer, contentColor = colors.onTertiaryContainer) {
            Box(contentAlignment = Alignment.Center) { FeedIcon(if (following) FeedGlyph.Follow else FeedGlyph.Photo, null) }
        }
        Text(if (following) "Chưa có bài viết đang theo dõi" else "Chưa có bài viết",
            style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        MaterialText(
            copy(if (following) "Theo dõi tổ chức bạn quan tâm để xem cập nhật của họ tại đây."
                 else "Bài mới từ các tổ chức sẽ xuất hiện tại đây."),
            color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center
        )
        if (following) FilledTonalButton(action) { Text(actionText) }
    }
}

@Composable
private fun FeedDivider() {
    Spacer(Modifier.fillMaxWidth().height(6.dp).background(MaterialTheme.colorScheme.surfaceContainerLow))
}


@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FeedComposer(gateway: Gateway, organizations: List<JSONObject>, close: () -> Unit, onPublished: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var selected by remember { mutableStateOf(organizations.first()) }
    var choosing by remember { mutableStateOf(false) }
    var body by remember { mutableStateOf("") }
    val photos = remember { mutableStateListOf<ByteArray>() }
    var preparing by remember { mutableStateOf(false) }
    var sending by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf("") }

    ModalBottomSheet(onDismissRequest = { if (!sending) close() }) {
        Column(
            Modifier.fillMaxWidth().imePadding().verticalScroll(rememberScrollState()).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text("Đăng bài trên Bảng tin", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Text("Đăng dưới tên tổ chức", style = MaterialTheme.typography.labelLarge)
            if (organizations.size == 1) Text(selected.text("legalName"), fontWeight = FontWeight.SemiBold)
            else Box {
                OutlinedButton({ choosing = true }, enabled = !sending) { Text(selected.text("legalName")) }
                DropdownMenu(expanded = choosing, onDismissRequest = { choosing = false }) {
                    organizations.forEach { org ->
                        DropdownMenuItem(text = { Text(org.text("legalName")) }, onClick = {
                            selected = org
                            choosing = false
                        })
                    }
                }
            }
            OutlinedTextField(body, { if (it.length <= 3000) body = it }, Modifier.fillMaxWidth(),
                label = { Text("Nội dung bài viết") }, supportingText = { Text("${body.length} / 3000") },
                minLines = 3, maxLines = 5, enabled = !sending)
            if (photos.isNotEmpty()) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    photos.forEach { photo ->
                        key(photo) {
                            Box(Modifier.weight(1f).aspectRatio(1f).clip(MaterialTheme.shapes.small)
                                .background(MaterialTheme.colorScheme.surfaceVariant)) {
                                RemotePhoto("attachment", "", 0, Modifier.matchParentSize()) { photo }
                                IconButton({ photos.remove(photo) }, Modifier.align(Alignment.TopEnd),
                                    enabled = !preparing && !sending) {
                                    Box(Modifier.size(28.dp).background(Color.Black.copy(alpha = .65f), CircleShape),
                                        contentAlignment = Alignment.Center) {
                                        FeedIcon(FeedGlyph.Close, copy("Bỏ ảnh"), Modifier.size(17.dp), Color.White)
                                    }
                                }
                            }
                        }
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                PickImage(onImage = { uri ->
                    preparing = true
                    error = ""
                    scope.launch {
                        try {
                            photos.add(compressPhoto(context, uri))
                        } catch (cancelled: CancellationException) {
                            throw cancelled
                        } catch (failure: Exception) {
                            error = errorMessage(failure)
                        } finally {
                            preparing = false
                        }
                    }
                }, enabled = !preparing && !sending && photos.size < maxFeedPhotos)
                Text("${photos.size} / $maxFeedPhotos", style = MaterialTheme.typography.labelMedium)
            }
            if (preparing) LinearProgressIndicator(Modifier.fillMaxWidth())
            if (error.isNotEmpty()) Text(error, color = MaterialTheme.colorScheme.error)
            Button(
                onClick = {
                    sending = true
                    error = ""
                    scope.launch {
                        try {
                            val id = selected.text("id")
                            val path = "/api/organizations/$id/workspace/feed"
                            val fields = mapOf("body" to body.trim())
                            if (photos.size <= 1) gateway.photo(path, "image", photos.firstOrNull(), fields)
                            else gateway.photos(path, "images", photos.toList(), fields)
                            onPublished()
                        } catch (cancelled: CancellationException) {
                            throw cancelled
                        } catch (failure: Exception) {
                            error = errorMessage(failure)
                        } finally {
                            sending = false
                        }
                    }
                },
                enabled = body.isNotBlank() && !sending && !preparing,
                modifier = Modifier.fillMaxWidth()
            ) { Text(if (sending) "Đang đăng…" else "Đăng bài") }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun FeedComments(gateway: Gateway, post: JSONObject, signedIn: Boolean, close: () -> Unit,
                         login: () -> Unit, onSent: () -> Unit) {
    val scope = rememberCoroutineScope()
    val path = "$feedPath/${post.text("id")}/comments"
    var items by remember { mutableStateOf(emptyList<JSONObject>()) }
    var page by remember { mutableIntStateOf(0) }
    var more by remember { mutableStateOf(false) }
    var busy by remember { mutableStateOf(true) }
    var sending by remember { mutableStateOf(false) }
    var draft by remember { mutableStateOf("") }
    var error by remember { mutableStateOf("") }

    suspend fun load(next: Int) {
        busy = true
        error = ""
        try {
            val result = gateway.get("$path?page=$next") as JSONObject
            items = (if (next == 1) result.rows("items") else items + result.rows("items")).distinctBy { it.text("id") }
            page = next
            more = result.optBoolean("hasMore")
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (failure: Exception) {
            error = errorMessage(failure)
        } finally {
            busy = false
        }
    }

    LaunchedEffect(path) {
        load(1)
        while (true) {
            delay(30_000)
            load(1)
        }
    }
    ModalBottomSheet(onDismissRequest = { if (!sending) close() }) {
        Column(Modifier.fillMaxWidth().padding(horizontal = 18.dp).imePadding(),
            verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Text("Bình luận", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            LazyColumn(Modifier.fillMaxWidth().weight(1f, fill = false),
                verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(items, key = { it.text("id") }) { comment ->
                    Card(Modifier.fillMaxWidth().animateItem()) {
                        Column(Modifier.padding(12.dp)) {
                            Text(comment.text("authorName"), fontWeight = FontWeight.SemiBold)
                            Text(comment.text("body"))
                        }
                    }
                }
                if (!busy && error.isEmpty() && items.isEmpty()) item { Text("Chưa có bình luận.") }
                if (more) item {
                    TextButton({ scope.launch { load(page + 1) } }, enabled = !busy && !sending) { Text("Xem thêm bình luận") }
                }
            }
            if (busy) LinearProgressIndicator(Modifier.fillMaxWidth())
            if (error.isNotEmpty()) {
                Text(error, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, color = MaterialTheme.colorScheme.error)
                if (page == 0) TextButton({ scope.launch { load(1) } }) { Text("Thử lại") }
            }
            if (!signedIn) Button(login, Modifier.fillMaxWidth()) { Text("Đăng nhập để bình luận") }
            else {
                OutlinedTextField(draft, { if (it.length <= 600) draft = it },
                    Modifier.fillMaxWidth(), label = { Text("Viết bình luận") }, maxLines = 4, enabled = !sending)
                Button(
                    onClick = {
                        sending = true
                        error = ""
                        scope.launch {
                            try {
                                gateway.post(path, json("body" to draft.trim()))
                                draft = ""
                                onSent()
                                load(1)
                            } catch (cancelled: CancellationException) {
                                throw cancelled
                            } catch (failure: Exception) {
                                error = errorMessage(failure)
                            } finally {
                                sending = false
                            }
                        }
                    },
                    enabled = draft.isNotBlank() && !busy && !sending,
                    modifier = Modifier.fillMaxWidth()
                ) { Text(if (sending) "Đang gửi…" else "Gửi bình luận") }
            }
            Spacer(Modifier.height(8.dp))
        }
    }
}

@Composable
private fun FeedCard(
    gateway: Gateway, post: JSONObject, now: Long, revision: Int, enabled: Boolean, saved: Boolean,
    modifier: Modifier, onSave: () -> Unit, onLike: () -> Unit, onFollow: () -> Unit,
    onComments: () -> Unit, onImage: (Int) -> Unit
) {
    val colors = MaterialTheme.colorScheme
    val organization = post.text("organizationName")
    val source = post.text("body").trim()
    val shouldTranslate = LocalLanguage.current.locale == "en" && source.isNotEmpty()
    var translation by remember(source) { mutableStateOf<String?>(null) }
    var translationFailed by remember(source, shouldTranslate) { mutableStateOf(false) }
    var translationAttempt by remember(source) { mutableIntStateOf(0) }
    LaunchedEffect(gateway, source, shouldTranslate, translationAttempt) {
        if (!shouldTranslate || translation != null) return@LaunchedEffect
        translationFailed = false
        try {
            translation = gateway.translateFeedPost(source)
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            translationFailed = true
        }
    }
    val body = if (shouldTranslate) translation ?: source else source
    val imageCount = post.feedImageCount()
    val liked = post.optBoolean("liked")
    val following = post.optBoolean("following")
    var expanded by rememberSaveable { mutableStateOf(false) }
    var overflow by remember(body) { mutableStateOf(false) }
    var menu by remember { mutableStateOf(false) }
    val heartScale = remember { Animatable(1f) }
    val heartColor by animateColorAsState(if (liked) colors.error else colors.onSurfaceVariant, label = "feed heart")
    LaunchedEffect(liked) {
        heartScale.snapTo(if (liked) 1.25f else 1f)
        if (liked) heartScale.animateTo(1f, spring(dampingRatio = .48f))
    }

    Surface(modifier.fillMaxWidth().padding(horizontal = 14.dp, vertical = 6.dp),
        shape = MaterialTheme.shapes.large, color = colors.surface,
        border = BorderStroke(1.dp, colors.outlineVariant)) {
        Column(Modifier.fillMaxWidth().padding(start = 14.dp, end = 14.dp, top = 14.dp, bottom = 7.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(11.dp)) {
                FeedAvatar(organization)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    MaterialText(organization, color = colors.onSurface,
                        maxLines = 2, overflow = TextOverflow.Ellipsis,
                        style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(if (imageCount == 0) "Đã đăng bài" else copy("Đã thêm {0} ảnh", imageCount),
                            color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                        Box(Modifier.size(3.dp).background(colors.outline, CircleShape))
                        MaterialText(feedTime(post.text("publishedAt"), now), color = colors.onSurfaceVariant,
                            style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }
                }
                Box {
                    IconButton({ menu = true }) {
                        FeedIcon(if (saved) FeedGlyph.Bookmark else FeedGlyph.More, copy("Tùy chọn bài viết"),
                            tint = if (saved) colors.tertiary else colors.onSurfaceVariant)
                    }
                    DropdownMenu(menu, { menu = false }) {
                        DropdownMenuItem(
                            text = { Text(if (following) "Bỏ theo dõi tổ chức" else "Theo dõi tổ chức") },
                            onClick = { menu = false; onFollow() },
                            enabled = enabled && post.text("organizationId").isNotEmpty(),
                            leadingIcon = { FeedIcon(if (following) FeedGlyph.Check else FeedGlyph.Follow, null) }
                        )
                        DropdownMenuItem(
                            text = { Text(if (saved) "Bỏ lưu bài viết" else "Lưu bài viết") },
                            onClick = { menu = false; onSave() },
                            leadingIcon = { FeedIcon(FeedGlyph.Bookmark, null) }
                        )
                    }
                }
            }
            if (body.isNotEmpty()) Column(Modifier.fillMaxWidth().animateContentSize()) {
                MaterialText(
                    body, color = colors.onSurface,
                    style = MaterialTheme.typography.bodyLarge.copy(fontSize = 15.sp, lineHeight = 23.sp),
                    maxLines = if (expanded) Int.MAX_VALUE else 2,
                    overflow = TextOverflow.Ellipsis,
                    onTextLayout = { if (!expanded) overflow = it.hasVisualOverflow }
                )
                if (expanded || overflow) TextButton(
                    onClick = { expanded = !expanded },
                    modifier = Modifier.offset(x = (-4).dp).defaultMinSize(minHeight = 44.dp),
                    contentPadding = PaddingValues(horizontal = 4.dp)
                ) {
                    Text(if (expanded) "Thu gọn" else "Xem thêm",
                        color = colors.primary, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.labelLarge)
                }
                if (shouldTranslate && translation == null) {
                    if (translationFailed) {
                        TextButton(onClick = { translationAttempt++ }) { Text("Thử dịch lại") }
                    } else {
                        Text("Đang dịch bài viết…", color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                    }
                }
            }

            if (imageCount > 0) FeedPhotoGrid(gateway, post.text("id"), imageCount, revision, onImage)

            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                IconButton(onLike, enabled = enabled) {
                    Box(Modifier.graphicsLayer { scaleX = heartScale.value; scaleY = heartScale.value }) {
                        FeedIcon(if (liked) FeedGlyph.HeartFilled else FeedGlyph.Heart,
                            copy(if (liked) "Bỏ tim" else "Thả tim"), tint = heartColor)
                    }
                }
                IconButton(onComments) { FeedIcon(FeedGlyph.Comment, copy("Bình luận")) }
                AnimatedContent(
                    targetState = post.optInt("likeCount") to post.optInt("commentCount"),
                    modifier = Modifier.weight(1f), label = "engagement counts"
                ) { (likes, comments) ->
                    MaterialText(
                        "${copy("{0} lượt thích", likes)}  ·  ${copy("{0} bình luận", comments)}",
                        Modifier.fillMaxWidth().clickable(onClick = onComments).padding(vertical = 8.dp),
                        textAlign = TextAlign.End, color = colors.onSurfaceVariant,
                        style = MaterialTheme.typography.bodySmall, lineHeight = 17.sp
                    )
                }
            }
        }
    }
}

@Composable
private fun FeedAvatar(name: String) {
    val colors = MaterialTheme.colorScheme
    val initials = remember(name) {
        name.replace(Regex("""^\[[^\]]+\]\s*"""), "").split(Regex("""\s+"""))
            .filter { it.firstOrNull()?.isLetterOrDigit() == true }
            .take(2).joinToString("") { it.take(1).uppercase(Locale.ROOT) }.ifBlank { "G" }
    }
    val tones = listOf(
        colors.primaryContainer to colors.onPrimaryContainer,
        colors.tertiaryContainer to colors.onTertiaryContainer,
        colors.surfaceVariant to colors.onSurfaceVariant
    )
    val (background, ink) = tones[Math.floorMod(name.hashCode(), tones.size)]
    Box(Modifier.size(48.dp)) {
        Surface(Modifier.fillMaxSize(), shape = CircleShape, color = background, contentColor = ink) {
            Box(contentAlignment = Alignment.Center) {
                MaterialText(initials, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            }
        }
        Surface(Modifier.align(Alignment.BottomEnd).size(17.dp), shape = CircleShape,
            color = colors.primaryContainer, contentColor = colors.onPrimaryContainer,
            border = androidx.compose.foundation.BorderStroke(1.5.dp, feedSurface())) {
            Box(contentAlignment = Alignment.Center) {
                FeedIcon(FeedGlyph.Check, copy("Tổ chức đang hoạt động"), modifier = Modifier.size(11.dp), tint = colors.primary)
            }
        }
    }
}

@Composable
private fun feedTime(value: String, now: Long): String {
    val date = remember(value) {
        val iso = value.replaceFirst(Regex("""\.\d+(?=Z|[+-]|$)"""), "")
        runCatching {
            SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.ROOT).apply {
                isLenient = false
                timeZone = TimeZone.getTimeZone("UTC")
            }.parse(iso)
        }.getOrNull()
    } ?: return ""
    val minutes = ((now - date.time) / 60_000).coerceAtLeast(0)
    return when {
        minutes == 0L -> copy("Vừa xong")
        minutes < 60 -> copy("{0} phút trước", minutes)
        minutes < 1440 -> copy("{0} giờ trước", minutes / 60)
        minutes < 10080 -> copy("{0} ngày trước", minutes / 1440)
        else -> SimpleDateFormat("dd/MM/yyyy", Locale.ROOT).format(date)
    }
}
