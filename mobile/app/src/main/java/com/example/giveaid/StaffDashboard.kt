package com.example.giveaid

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import org.json.JSONObject
import java.net.URLEncoder

internal suspend fun staffPrograms(api: Gateway, orgId: String): List<JSONObject> = buildList {
    var page = 1
    do {
        val response = api.get("/api/campaigns/organization/$orgId/assigned-work?page=$page") as JSONObject
        val rows = response.rows("items")
        addAll(rows)
        page++
    } while (rows.isNotEmpty() && size < response.optInt("totalCount"))
}.distinctBy { it.text("id") }

internal fun staffRoleLabel(role: String) = when (role) {
    "OWNER" -> "Chủ tổ chức"
    "STAFF" -> "Nhân viên"
    "CAMPAIGN_MANAGER" -> "Quản lý chiến dịch"
    "VOLUNTEER_COORDINATOR" -> "Điều phối tình nguyện"
    "FINANCE_MANAGER" -> "Quản lý tài chính"
    "SURVEY_STAFF" -> "Nhân viên khảo sát"
    else -> role
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun StaffDashboard(model: AidModel, user: JSONObject, spaces: List<JSONObject>, switchToCoordinator: (() -> Unit)? = null) {
    var orgId by rememberSaveable(user.text("id")) { mutableStateOf(spaces.first().text("id")) }
    val org = spaces.firstOrNull { it.text("id") == orgId } ?: spaces.first()
    var tab by rememberSaveable { mutableIntStateOf(0) }
    var route by rememberSaveable { mutableStateOf("") }
    var campaignId by rememberSaveable { mutableStateOf("") }
    var activityId by rememberSaveable { mutableStateOf("") }
    var groupId by rememberSaveable { mutableStateOf("") }
    var receiptBusy by remember { mutableStateOf(false) }
    var orgMenu by remember { mutableStateOf(false) }
    val api = model.gateway
    val language = LocalLanguage.current
    val work = rememberServerData(org.text("id"), live = false) { staffPrograms(api, org.text("id")) }
    val unread = rememberServerData(user.text("id"), route, live = true) {
        (api.get("/api/notifications/unread-count") as JSONObject).optInt("count")
    }
    val back = { if (!receiptBusy) { route = ""; work.refresh() } }
    BackHandler(route.isNotBlank()) { back() }
    val titles = listOf("Công việc của tôi", "Danh bạ nội bộ", "Tài khoản")
    val title = when (route) {
        "receipt" -> "Tiếp nhận hiện vật"
        "tasks" -> "Nhiệm vụ nhóm"
        "execution" -> "Lịch và tiến độ"
        "inbox" -> "Thông báo"
        "profile" -> "Thông tin cá nhân"
        "password" -> "Đổi mật khẩu"
        else -> titles[tab]
    }
    Scaffold(modifier = Modifier.fillMaxSize().safeDrawingPadding(),
        topBar = {
            TopAppBar(title = { Text(title, maxLines = 2, style = MaterialTheme.typography.titleLarge) },
                navigationIcon = { if (route.isNotEmpty()) {
                    val label = copy("Quay lại")
                    IconButton(back, Modifier.semantics { contentDescription = label }, enabled = !receiptBusy) { TabIcon(6) }
                } else BrandMark(Modifier.padding(start = 12.dp).size(35.dp)) },
                actions = {
                    if (route.isEmpty()) {
                        val label = copy("Thông báo")
                        IconButton({ route = "inbox" }, Modifier.semantics { contentDescription = label }) {
                            BadgedBox(badge = { val n = unread.result?.getOrNull() ?: 0; if (n > 0) Badge { Text(n.coerceAtMost(99).toString()) } }) { TabIcon(3) }
                        }
                    }
                    Box(Modifier.padding(end = 6.dp)) { LanguageSwitch() }
                })
        },
        bottomBar = {
            if (route.isEmpty()) NavigationBar {
                titles.forEachIndexed { index, label ->
                    NavigationBarItem(tab == index, { tab = index }, icon = { TabIcon(listOf(2, 7, 4)[index]) },
                        label = { Text(label, maxLines = 2) })
                }
            }
        }) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).imePadding()) {
            if (language.hasFailures || language.translatingOnDevice) {
                TextButton(language::retry, enabled = !language.translatingOnDevice, modifier = Modifier.fillMaxWidth()) {
                    Text(if (language.translatingOnDevice) "Đang chuẩn bị bản dịch…" else "Đang hiển thị một phần bản gốc. Thử dịch lại")
                }
            }
            if (language.showsDeviceTranslation) Image(painterResource(R.drawable.google_translate_attribution), "Google Translate", Modifier.padding(horizontal = 16.dp).width(118.dp))
            Box(Modifier.weight(1f).fillMaxWidth()) {
                when (route) {
                    "inbox" -> InboxScreen(api, {}, privateWork = true)
                    "profile" -> EditProfile(model)
                    "password" -> PasswordScreen(model) { back() }
                    "receipt", "tasks", "execution" -> ServerContent(work) { programs, _ ->
                        val program = programs.find { it.text("id") == campaignId }
                        if (program == null) Screen { AidEmpty("Không tìm thấy công việc được giao."); Primary("Quay lại", action = back) }
                        else when (route) {
                            "receipt" -> StaffReceiptScreen(api, program) { receiptBusy = it }
                            "execution" -> StaffExecution(api, program)
                            "tasks" -> {
                                val shift = program.rows("shifts").firstOrNull { it.text("activityId") == activityId && it.rows("groups").any { g -> g.text("id") == groupId } }
                                val group = shift?.rows("groups")?.firstOrNull { it.text("id") == groupId }
                                if (shift != null && group != null) StaffTasks(api, program, shift, group)
                                else Screen { AidEmpty("Không tìm thấy công việc được giao."); Primary("Quay lại", action = back) }
                            }
                        }
                    }
                    else -> when (tab) {
                        0 -> Screen {
                            AidPanel(tinted = true) {
                                AidLabel("Nhân viên")
                                Text(user.text("fullName"), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                                Text(workCopy(org.text("legalName")), style = MaterialTheme.typography.bodyMedium)
                                if (spaces.size > 1) Box {
                                    OutlinedButton({ orgMenu = true }) { Text("Đổi tổ chức") }
                                    DropdownMenu(orgMenu, { orgMenu = false }) { spaces.forEach { space ->
                                        DropdownMenuItem({ Text(workCopy(space.text("legalName"))) }, { orgId = space.text("id"); orgMenu = false })
                                    } }
                                }
                            }
                            ServerContent(work) { programs, reload ->
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    Text(copy("{0} chương trình được giao", programs.size), Modifier.weight(1f), fontWeight = FontWeight.Bold)
                                    TextButton(reload) { Text("Tải lại") }
                                }
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    AidPanel(Modifier.weight(1f)) { Text(programs.sumOf { it.rows("shifts").count { s -> !s.optBoolean("cancelled") } }.toString(), style = MaterialTheme.typography.headlineMedium); Text("Ca được giao") }
                                    AidPanel(Modifier.weight(1f)) { Text(programs.count { it.optBoolean("canReceiveGoods") && !it.optBoolean("operationalWritesClosed") }.toString(), style = MaterialTheme.typography.headlineMedium); Text("Điểm nhận hiện vật") }
                                }
                                if (programs.isEmpty()) AidEmpty("Chưa có ca được phân công.", "Ca và nhiệm vụ sẽ xuất hiện khi tổ chức công bố kế hoạch.")
                                programs.forEach { program -> key(program.text("id")) {
                                    StaffProgramCard(program, onReceipt = { campaignId = program.text("id"); route = "receipt" },
                                        onExecution = { campaignId = program.text("id"); route = "execution" },
                                        onTasks = { shift, group -> campaignId = program.text("id"); activityId = shift; groupId = group; route = "tasks" })
                                } }
                            }
                        }
                        1 -> key(org.text("id")) { StaffDirectory(api, org.text("id")) }
                        2 -> Screen {
                            val state = formState()
                            AidPanel { AidLabel("Nhân viên"); Section(user.text("fullName"), user.text("email")); Text(workCopy(org.text("legalName"))) }
                            AidMenuItem("Thông tin cá nhân", 4) { route = "profile" }
                            AidMenuItem("Đổi mật khẩu", 4) { route = "password" }
                            if (switchToCoordinator != null) AidMenuItem("Dashboard điều phối", 2, action = switchToCoordinator)
                            Feedback(state)
                            Primary("Đăng xuất", !state.busy) { state.run { model.signOut() } }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun StaffProgramCard(program: JSONObject, onReceipt: () -> Unit, onExecution: () -> Unit, onTasks: (String, String) -> Unit) {
    val closed = program.optBoolean("operationalWritesClosed")
    val canRun = program.optBoolean("canRunActivities") || program.optBoolean("canRunTeamActivities")
    val shifts = program.rows("shifts")
    var expanded by rememberSaveable { mutableStateOf(false) }
    AidPanel {
        AidLabel(if (closed) "Đã khóa cập nhật" else if (canRun) "Có thể cập nhật tiến độ" else "Đã phân công", closed)
        Text(publicCopy(program.text("title")), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
        if (shifts.isNotEmpty()) OutlinedButton({ expanded = !expanded }, Modifier.fillMaxWidth()) {
            Text(copy(if (expanded) "Ẩn ca được giao ({0})" else "Xem ca và nhóm được giao ({0})", shifts.size))
        }
        if (expanded) shifts.forEach { shift ->
            HorizontalDivider()
            AidLabel(if (shift.optBoolean("cancelled")) "Đã hủy" else "Đã phân công")
            Text(workCopy(shift.text("activity")), fontWeight = FontWeight.SemiBold)
            Text(shift.text("date") + " · " + shift.text("start").take(5) + " – " + shift.text("end").take(5))
            Text(workCopy(shift.text("team")))
            Text(workCopy(shift.text("location")))
            shift.rows("groups").forEach { group ->
                OutlinedButton({ onTasks(shift.text("activityId"), group.text("id")) }, Modifier.fillMaxWidth()) {
                    Text(copy(if (closed || shift.optBoolean("cancelled")) "Xem nhiệm vụ" else "Quản lý nhiệm vụ") + " · " + workCopy(group.text("name")))
                }
            }
        }
        if (canRun) Primary(if (closed) "Xem lịch và kết quả" else "Mở lịch và cập nhật", action = onExecution)
        if (program.optBoolean("canReceiveGoods")) Primary(if (closed) "Phiếu tiếp nhận hiện vật" else "Tiếp nhận hiện vật", action = onReceipt)
    }
}

@Composable
private fun StaffDirectory(api: Gateway, org: String) {
    var input by rememberSaveable { mutableStateOf("") }
    var search by rememberSaveable { mutableStateOf("") }
    var page by rememberSaveable { mutableIntStateOf(1) }
    Screen {
        Section("Danh bạ nội bộ", "Danh sách thành viên và vai trò trong tổ chức.")
        Field("Tìm thành viên", input, { input = it.take(100) })
        Primary("Tìm kiếm") { search = input.trim(); page = 1 }
        Load(org, search, page, fetch = {
            api.get("/api/organizations/$org/workspace/members?page=$page&pageSize=10&search=" + URLEncoder.encode(search, "UTF-8")) as JSONObject
        }) { data, reload ->
            if (data.rows("items").isEmpty()) AidEmpty("Không có thành viên phù hợp.")
            data.rows("items").forEach { person -> AidPanel {
                Text(person.text("fullName"), fontWeight = FontWeight.Bold)
                val roles = person.optJSONArray("roles")
                val roleNames = (0 until (roles?.length() ?: 0)).map { copy(staffRoleLabel(roles!!.optString(it))) }
                Text(roleNames.joinToString(" · "))
                listOf("email", "phone").map(person::text).filter(String::isNotBlank).forEach { Text(it) }
                AidLabel(if (person.optBoolean("isActive") && person.optBoolean("accountActive")) "Đang hoạt động" else "Không hoạt động")
            } }
            Row { if (page > 1) TextButton({ page-- }) { Text("Trang trước") }; if (page * data.optInt("pageSize", 10) < data.optInt("totalCount")) TextButton({ page++ }) { Text("Trang sau") }; TextButton(reload) { Text("Tải lại") } }
        }
    }
}

@Composable
private fun StaffExecution(api: Gateway, program: JSONObject) {
    val data = rememberServerData(program.text("id"), live = false) {
        val root = "/api/campaigns/${program.text("id") }"
        val view = api.get(root + if (program.optBoolean("canRunTeamActivities")) "/team-execution" else "/execution") as JSONObject
        val changes = if (view.text("startedAt").isBlank()) emptyList() else api.get("$root/execution/changes").rows()
        val reports = api.get("$root/operations/photo-reports").rows()
        Schedule(root, view, false, changes, reports)
    }
    var selected by remember { mutableStateOf<Stage?>(null) }
    var notice by remember { mutableStateOf("") }
    BackHandler(selected != null) { selected = null; data.refresh() }
    ServerContent(data) { board, reload ->
        val stage = selected
        if (stage != null) Column(Modifier.padding(horizontal = 16.dp)) {
            TextButton({ selected = null; reload() }) { Text("Quay lại") }
            StageDetails(api, board, stage, readOnly = program.optBoolean("operationalWritesClosed")) { notice = it; selected = null; reload() }
        } else Screen {
            Section(publicCopy(program.text("title")), copy("Lịch và tiến độ"))
            if (notice.isNotBlank()) AidLabel(notice)
            if (board.stages.isEmpty()) AidEmpty("Chưa có hoạt động trong kế hoạch.")
            board.stages.forEach { item -> AidPanel {
                AidLabel(item.label())
                Text(workCopy(item.work.text("title")), fontWeight = FontWeight.Bold)
                Text(item.day.text("date") + " · " + item.time)
                Text(workCopy(item.place))
                Primary("Chi tiết") { selected = item }
            } }
            TextButton(reload) { Text("Tải lại") }
        }
    }
}
