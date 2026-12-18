package com.example.giveaid

import androidx.activity.compose.BackHandler
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.*
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import kotlinx.coroutines.launch
import org.json.JSONObject

private val pine = CoordinatorPine
private val gold = Color(0xFFFFD18E)

@Composable
internal fun CoordinatorDashboard(model: AidModel, user: JSONObject, spaces: List<JSONObject>, switchToStaff: (() -> Unit)? = null) {
    var orgId by rememberSaveable { mutableStateOf(spaces.first().getString("id")) }
    val org = spaces.find { it.text("id") == orgId } ?: spaces.first()
    var menu by remember { mutableStateOf(false) }
    var signOut by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val language = LocalLanguage.current
    val api = model.gateway
    Box {
        Column(Modifier.fillMaxSize().background(pine).safeDrawingPadding().imePadding()) {
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 10.dp),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Column(Modifier.weight(1f)) {
                    Text("Điều phối", color = Color.White, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                    Text(workCopy(org.text("legalName")), color = Color(0xFFB6D7CC), style = MaterialTheme.typography.labelMedium, maxLines = 2)
                }
                LanguageSwitch(true)
                val accountLabel = copy("Tài khoản điều phối")
                Box {
                    Surface({ menu = true }, shape = CircleShape, color = gold, modifier = Modifier.size(46.dp).semantics { contentDescription = accountLabel }) {
                        Box(contentAlignment = Alignment.Center) {
                            Text(user.text("fullName").trim().substringAfterLast(' ').take(1).uppercase().ifBlank { "•••" },
                                color = pine, fontWeight = FontWeight.Bold)
                        }
                    }
                    DropdownMenu(menu, { menu = false }) {
                        Text(user.text("fullName"), Modifier.padding(16.dp), fontWeight = FontWeight.Bold)
                        if (spaces.size > 1) spaces.forEach { space ->
                            DropdownMenuItem({ Text(workCopy(space.text("legalName"))) }, { menu = false; orgId = space.getString("id") })
                        }
                        HorizontalDivider()
                        if (switchToStaff != null) DropdownMenuItem({ Text("Dashboard nhân viên") }, { menu = false; switchToStaff() })
                        DropdownMenuItem({ Text("Đăng xuất") }, { menu = false; signOut = true })
                    }
                }
            }
            Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background, shape = RoundedCornerShape(topStart = 22.dp, topEnd = 22.dp)) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.TopCenter) {
                    Column(Modifier.widthIn(max = 680.dp).fillMaxSize().padding(horizontal = 14.dp)) {
                        if (language.hasFailures || language.translatingOnDevice) {
                            FilledTonalButton(language::retry, Modifier.fillMaxWidth().padding(top = 8.dp), enabled = !language.translatingOnDevice) {
                                Text(if (language.translatingOnDevice) "Đang chuẩn bị bản dịch…" else "Đang hiển thị một phần bản gốc. Thử dịch lại")
                            }
                        }
                        if (language.showsDeviceTranslation) Image(painterResource(R.drawable.google_translate_attribution),
                            "Google Translate", Modifier.padding(top = 6.dp).width(118.dp))
                        key(org.text("id")) {
                            var selected by rememberSaveable { mutableStateOf("") }
                            val programs = rememberServerData(live = false) { coordinatorPrograms(api, org.getString("id")) }
                            ServerContent(programs) { rows, refresh ->
                                if (rows.isEmpty()) {
                                    Spacer(Modifier.height(32.dp))
                                    CoordinatorPanel {
                                        Section("Chưa có chiến dịch được giao", "Lịch và các đội sẽ xuất hiện khi bạn được phân công điều phối.")
                                        OutlinedButton(refresh) { Text("Tải lại") }
                                    }
                                } else Programs(api, rows, selected, { selected = it }, refresh)
                            }
                        }
                    }
                }
            }
        }
        if (signOut) AlertDialog({ signOut = false }, title = { Text("Đăng xuất") },
            text = { Text(user.text("email")) }, confirmButton = {
                Button({ signOut = false; scope.launch { runCatching { model.signOut() } } }) { Text("Đăng xuất") }
            }, dismissButton = { TextButton({ signOut = false }) { Text("Hủy") } })
    }
}

@Composable
@OptIn(ExperimentalLayoutApi::class)
private fun Programs(api: Gateway, rows: List<JSONObject>, selected: String,
                     select: (String) -> Unit, refresh: () -> Unit) {
    var volunteers by rememberSaveable { mutableStateOf(false) }
    var picker by remember { mutableStateOf(false) }
    val program = rows.find { it.text("id") == selected } ?: rows.first()
    key(program.getString("id")) {
        var stageKey by rememberSaveable { mutableStateOf("") }
        val data = rememberServerData(live = true) { readSchedule(api, program) }
        val current = data.result?.getOrNull()
        // Keep the version and form stable while editing, even when a camera resumes the app.
        var editing by remember { mutableStateOf<Schedule?>(null) }
        val schedule = editing ?: current
        val stage = schedule?.stages?.find { it.key == stageKey }
        val close = { editing = null; stageKey = ""; data.refresh() }
        var notice by remember { mutableStateOf("") }
        LaunchedEffect(notice) {
            if (notice.isNotEmpty()) { kotlinx.coroutines.delay(3000); notice = "" }
        }
        BackHandler(stage != null) { close() }
        BackHandler(volunteers) { volunteers = false }
        if (stage == null && !volunteers) {
            Row(Modifier.fillMaxWidth().padding(top = 12.dp, bottom = 6.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                FilledTonalButton({ picker = true }, Modifier.weight(1f)) {
                    Text(copy("Chiến dịch ({0})  ▾", rows.size))
                }
                OutlinedButton(refresh) { Text("Tải lại") }
            }
            if (program.text("status") == "PUBLISHED") {
                OutlinedButton({ volunteers = true }, Modifier.fillMaxWidth().padding(bottom = 9.dp),
                    shape = MaterialTheme.shapes.medium) {
                    Text("Tình nguyện viên", Modifier.weight(1f))
                    Text("›")
                }
            }
        } else {
            TextButton({ if (volunteers) volunteers = false else close() }, Modifier.padding(vertical = 5.dp)) {
                Text("‹  Lịch điều phối", fontWeight = FontWeight.Bold)
            }
        }
        AnimatedVisibility(notice.isNotBlank()) {
            Box(Modifier.padding(bottom = 8.dp)) { CoordinatorPill(notice) }
        }
        if (volunteers) CoordinatorVolunteers(api, program.getString("id"))
        else if (stage != null) {
            key(stage.key) { StageDetails(api, schedule, stage) { notice = it; close() } }
        } else ServerContent(data) { board, _ ->
            Timeline(program, board) { editing = board; stageKey = it.key }
        }
    }
    if (picker) AlertDialog({ picker = false }, title = { Text("Chọn chiến dịch") }, text = {
        LazyColumn(Modifier.heightIn(max = 420.dp)) {
            items(rows, key = { it.getString("id") }) { row ->
                OutlinedCard(onClick = { select(row.getString("id")); picker = false },
                    modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp)) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
                        CoordinatorPill(if (row.text("status") == "PLANNING") "Lập kế hoạch" else "Đã công bố")
                        Text(workCopy(row.text("title")), fontWeight = FontWeight.Bold)
                    }
                }
            }
        }
    }, confirmButton = { TextButton({ picker = false }) { Text("Đóng") } })
}

@Composable
private fun Timeline(program: JSONObject, board: Schedule, open: (Stage) -> Unit) {
    val all = board.stages
    val days = all.groupBy { it.day.getString("id") }
    var selected by rememberSaveable { mutableStateOf("") }
    val next = all.firstOrNull { it.status == "IN_PROGRESS" } ?: all.firstOrNull { it.open } ?: all.firstOrNull()
    val dayId = selected.takeIf { it in days } ?: next?.day?.text("id")
    val visible = dayId?.let { days[it] }.orEmpty()
    val pending = board.changes.count { it.text("status") == "PENDING" } + all.count { it.status == "EXCEPTION_PENDING" }
    val dayIndex = days.keys.indexOf(dayId.orEmpty())
    val scroll = rememberLazyListState()
    LaunchedEffect(dayIndex) { if (dayIndex >= 0) scroll.animateScrollToItem(dayIndex) }
    LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp), contentPadding = PaddingValues(bottom = 30.dp)) {
        item {
            Summary(workCopy(program.text("title")), board)
            if (pending > 0) Box(Modifier.padding(top = 8.dp)) {
                AidLabel(copy("{0} đề xuất chờ duyệt", pending), warm = true)
            }
        }
        item {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Lịch điều phối", Modifier.weight(1f), style = MaterialTheme.typography.titleLarge)
                AidLabel(copy("{0} chặng", visible.size))
            }
            if (days.isEmpty()) CoordinatorEmpty("Chưa có hoạt động trong kế hoạch.")
            LazyRow(state = scroll, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                itemsIndexed(days.values.toList()) { i, entries ->
                    val day = entries.first().day
                    val date = day.text("date").take(10).split("-").reversed().take(2).joinToString("/")
                    FilterChip(day.text("id") == dayId, { selected = day.getString("id") },
                        { Text(listOf(copy("Ngày {0}", i + 1), date).filter(String::isNotBlank).joinToString(" · ")) })
                }
            }
            visible.firstOrNull()?.day?.text("title")?.takeIf(String::isNotBlank)?.let {
                Text(workCopy(it), color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
            }
        }
        itemsIndexed(visible, key = { _, stage -> stage.key }) { i, stage ->
            val active = stage.status == "IN_PROGRESS"
            val done = stage.status == "COMPLETED"
            val waiting = board.changesFor(stage).any { it.text("status") == "PENDING" }
            val colors = MaterialTheme.colorScheme
            val tint by animateColorAsState(when {
                waiting || stage.status == "EXCEPTION_PENDING" -> colors.tertiaryContainer
                active -> colors.primaryContainer
                else -> colors.surface
            })
            Row(Modifier.animateItem(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Box(Modifier.padding(top = 14.dp).size(32.dp).background(if (done || active) colors.primary else tint, CircleShape),
                    contentAlignment = Alignment.Center) {
                    Text(if (done) "✓" else (i + 1).toString(), color = if (done || active) colors.onPrimary else colors.onSurface,
                        fontWeight = FontWeight.Bold)
                }
                Surface({ open(stage) }, Modifier.weight(1f), shape = MaterialTheme.shapes.large, color = tint,
                    border = BorderStroke(1.dp, colors.outlineVariant)) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(stage.time.ifBlank { copy("Chưa chốt giờ") }, Modifier.weight(1f), style = MaterialTheme.typography.labelLarge)
                            CoordinatorPill(if (waiting) "Chờ duyệt" else stage.label(), attention = waiting)
                        }
                        Text(workCopy(stage.work.text("title")), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                        if (stage.place.isNotBlank()) Text(stage.place, style = MaterialTheme.typography.bodySmall)
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text(stage.team?.text("name") ?: stage.work.text("leadName"), Modifier.weight(1f), style = MaterialTheme.typography.labelMedium)
                            Text("Chi tiết  ›",
                                color = colors.primary, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }
        }
    }
}

internal fun Stage.label() = when (status) {
    "PENDING" -> "Chưa bắt đầu"
    "COMPLETED" -> "Đã xong"
    "EXCEPTION_PENDING" -> "Đang chờ duyệt hủy"
    else -> statusLabel(status)
}

@Composable
private fun Summary(title: String, board: Schedule) {
    val stages = board.stages
    val done = stages.count { it.status == "COMPLETED" }
    val cancelled = stages.count { it.status == "CANCELLED" }
    val count = stages.size - cancelled
    val status = when {
        board.planning -> "Lập kế hoạch"
        board.running -> "Đang diễn ra"
        board.view.text("status") == "PENDING_REVIEW" -> "Chờ duyệt tổng kết"
        board.view.text("status") == "CLOSED" -> "Đã kết thúc"
        board.view.text("startedAt").isBlank() -> "Chưa bắt đầu"
        else -> "Đang tổng kết"
    }
    val colors = MaterialTheme.colorScheme
    AidPanel {
        AidLabel(status, warm = !board.running)
        Text(title, style = MaterialTheme.typography.headlineSmall)
        HorizontalDivider(Modifier.padding(vertical = 3.dp), color = colors.outlineVariant)
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(copy("{0}/{1} chặng đã xong", done, count), style = MaterialTheme.typography.titleMedium)
                Text(copy("{0} báo cáo ảnh", board.reports.size), color = colors.onSurfaceVariant,
                    style = MaterialTheme.typography.bodySmall)
            }
            Text(if (count == 0) "–" else "${done * 100 / count}%", color = colors.primary,
                style = MaterialTheme.typography.headlineSmall)
        }
        AidMeter(done.toFloat() / count.coerceAtLeast(1))
        if (cancelled > 0) Text(copy("{0} chặng đã hủy", cancelled), color = colors.tertiary,
            style = MaterialTheme.typography.bodySmall)
    }
}
