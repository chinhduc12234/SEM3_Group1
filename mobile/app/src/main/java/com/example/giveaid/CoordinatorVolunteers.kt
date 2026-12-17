package com.example.giveaid

import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import org.json.JSONArray
import org.json.JSONObject

@Composable
internal fun CoordinatorVolunteers(api: Gateway, campaignId: String) {
    val root = "/api/volunteers/campaigns/$campaignId"
    var status by rememberSaveable { mutableStateOf("") }
    var page by rememberSaveable { mutableIntStateOf(1) }
    var applicant by rememberSaveable { mutableStateOf("") }
    var expanded by rememberSaveable { mutableStateOf("") }
    var reviewed by remember { mutableStateOf(false) }
    LaunchedEffect(reviewed) {
        if (reviewed) { kotlinx.coroutines.delay(3000); reviewed = false }
    }
    AnimatedVisibility(reviewed) { Box(Modifier.padding(bottom = 8.dp)) { CoordinatorPill("Đã lưu kết quả xét duyệt.") } }
    Load(root, fetch = { api.get("$root/groups") as JSONObject }) { view, refresh ->
        val groups = view.rows("groups")
        if (applicant.isNotEmpty()) {
            val path = "/api/volunteers/registrations/$applicant"
            BackHandler { applicant = "" }
            TextButton({ applicant = "" }) { Text("‹  Hồ sơ đăng ký") }
            Load(path, fetch = { api.get(path) as JSONObject }) { detail, _ ->
                Review(api, path, detail, groups) {
                    reviewed = true
                    applicant = ""
                    page = 1
                    refresh()
                }
            }
        } else {
            CoordinatorBanner(workCopy(view.text("campaignTitle")), "Tình nguyện viên") {
                CoordinatorPill(copy("{0} đã duyệt · {1} chờ duyệt",
                    view.optInt("approvedVolunteers"), view.optInt("pendingRegistrations")))
            }
            TextButton(refresh) { Text("Tải lại") }
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                mapOf("" to "Nhóm", "PENDING" to "Chờ duyệt", "WAITLISTED" to "Danh sách chờ",
                    "APPROVED" to "Đã xếp nhóm", "REJECTED" to "Đã từ chối").forEach { (value, label) ->
                    FilterChip(status == value, { status = value; page = 1 }, { Text(label) })
                }
            }
            if (status.isEmpty()) LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (groups.isEmpty()) item { CoordinatorEmpty("Chưa có nhóm để phân công.") }
                items(groups, key = { it.getString("id") }) { group ->
                    val id = group.getString("id")
                    OutlinedCard({ expanded = if (expanded == id) "" else id }, Modifier.fillMaxWidth(),
                        colors = CardDefaults.outlinedCardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            CoordinatorIdentity(workCopy(group.text("name")), "") { Text(if (expanded == id) "−" else "+") }
                            CoordinatorPill(copy("{0}/{1} đã xếp · {2} đã xác nhận", group.optInt("assignedCount"),
                                group.optInt("target"), group.optInt("confirmedCount")))
                            val target = group.optInt("target")
                            if (target > 0) {
                                val progress by androidx.compose.animation.core.animateFloatAsState(
                                    (group.optInt("assignedCount").toFloat() / target).coerceIn(0f, 1f), label = "Group progress")
                                LinearProgressIndicator({ progress }, Modifier.fillMaxWidth())
                            }
                            Text(listOf(group.text("teamName"), group.text("teamLeaderName"), group.text("date"))
                                .filter(String::isNotBlank).joinToString(" · "))
                            if (expanded == id) Load(id, fetch = { api.get("$root/groups/$id/members").rows() }) { members, _ ->
                                if (members.isEmpty()) Text("Chưa có thành viên.")
                                members.forEach { member ->
                                    HorizontalDivider()
                                    CoordinatorIdentity(member.text("fullName"), member.text("phoneNumber").ifBlank { member.text("email") })
                                }
                            }
                        }
                    }
                }
            } else Load(status, page, fetch = {
                api.get("$root/registrations?status=$status&page=$page&pageSize=12") as JSONObject
            }) { result, _ ->
                LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(bottom = 20.dp)) {
                    if (result.rows("items").isEmpty()) item { CoordinatorEmpty("Không có hồ sơ ở trạng thái này.") }
                    items(result.rows("items"), key = { it.getString("id") }) { row ->
                        OutlinedCard({ applicant = row.getString("id") }, Modifier.fillMaxWidth().animateItem()) {
                            Box(Modifier.padding(14.dp)) {
                                CoordinatorIdentity(row.text("fullName"), row.text("email")) { Text("›") }
                            }
                        }
                    }
                    item {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            TextButton({ page-- }, enabled = page > 1) { Text("Trước") }
                            TextButton({ page++ }, enabled = page * 12 < result.optInt("totalCount")) { Text("Sau") }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Review(api: Gateway, path: String, detail: JSONObject, groups: List<JSONObject>, saved: () -> Unit) {
    val state = formState()
    val active = detail.rows("assignedGroups").filter { it.text("status") == "ACTIVE" }.map { it.text("groupId") }
    var chosen by rememberSaveable(path) { mutableStateOf<List<String>>(active) }
    var note by rememberSaveable(path) { mutableStateOf("") }
    var decision by remember { mutableStateOf("") }
    val status = detail.text("status")
    Column(Modifier.verticalScroll(rememberScrollState()).padding(bottom = 30.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        CoordinatorBanner(detail.text("fullName"), "Hồ sơ đăng ký") {
            Text(detail.text("email"), color = androidx.compose.ui.graphics.Color.White)
            if (detail.text("phoneNumber").isNotBlank()) Text(detail.text("phoneNumber"), color = androidx.compose.ui.graphics.Color.White)
        }
        val fields = mapOf("skills" to "Kỹ năng", "experience" to "Kinh nghiệm", "motivation" to "Động lực",
            "reviewNote" to "Ghi chú", "rejectionReason" to "Lý do từ chối").filterKeys { detail.text(it).isNotBlank() }
        if (fields.isNotEmpty()) CoordinatorPanel {
            fields.forEach { (key, label) ->
                Text(label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                Text(workCopy(detail.text(key)))
            }
        }
        if (status != "REJECTED") {
            CoordinatorPanel {
                Text("Phân công nhóm", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                groups.forEach { group ->
                    val id = group.getString("id")
                    val preferred = detail.rows("groupPreferences").any { it.text("groupId") == id }
                    val label = workCopy(group.text("name")) + if (preferred) copy(" · Nguyện vọng") else ""
                    if (group.optInt("remaining") <= 0 && id !in active) Text(label + copy(" · Đã đủ"))
                    else Check(label, id in chosen) { chosen = if (it) chosen + id else chosen - id }
                }
            }
            Field("Ghi chú / lý do từ chối", note, { note = it.take(2000) }, multiline = true)
            Feedback(state)
            Primary(if (status == "APPROVED") "Cập nhật nhóm" else "Duyệt và phân nhóm", !state.busy && chosen.isNotEmpty()) { decision = "APPROVE" }
            if (status != "APPROVED") {
                OutlinedButton({ decision = "WAITLIST" }, Modifier.fillMaxWidth(), enabled = !state.busy) { Text("Đưa vào danh sách chờ") }
                TextButton({ decision = "REJECT" }, enabled = !state.busy && note.isNotBlank()) { Text("Từ chối") }
            }
        }
    }
    if (decision.isNotBlank()) AlertDialog({ decision = "" },
        title = { Text(when (decision) {
            "APPROVE" -> "Duyệt và phân nhóm"
            "WAITLIST" -> "Đưa vào danh sách chờ"
            else -> "Từ chối"
        }) }, text = { Text(detail.text("fullName")) },
        confirmButton = { Button({
            val command = decision
            decision = ""
            state.run {
                api.post("$path/review", json("decision" to command,
                    "assignedGroupIds" to JSONArray(if (command == "APPROVE") chosen else emptyList<String>()), "note" to note.trim()))
                saved()
            }
        }) { Text("Xác nhận") } },
        dismissButton = { TextButton({ decision = "" }) { Text("Hủy") } })
}
