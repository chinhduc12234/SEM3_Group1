package com.example.giveaid

import androidx.activity.compose.BackHandler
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
    if (reviewed) Text("Đã lưu kết quả xét duyệt.", color = MaterialTheme.colorScheme.primary)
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
            Row {
                Text(workCopy(view.text("campaignTitle")), Modifier.weight(1f), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                TextButton(refresh) { Text("Tải lại") }
            }
            Text(copy("{0} đã duyệt · {1} chờ duyệt", view.optInt("approvedVolunteers"), view.optInt("pendingRegistrations")),
                color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(vertical = 8.dp))
            Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                mapOf("" to "Nhóm", "PENDING" to "Chờ duyệt", "WAITLISTED" to "Danh sách chờ",
                    "APPROVED" to "Đã xếp nhóm", "REJECTED" to "Đã từ chối").forEach { (value, label) ->
                    FilterChip(status == value, { status = value; page = 1 }, { Text(label) })
                }
            }
            if (status.isEmpty()) LazyColumn(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                if (groups.isEmpty()) item { Text("Chưa có nhóm để phân công.") }
                items(groups, key = { it.getString("id") }) { group ->
                    val id = group.getString("id")
                    Card({ expanded = if (expanded == id) "" else id }, Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceContainer)) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(workCopy(group.text("name")), fontWeight = FontWeight.Bold)
                            Text(copy("{0}/{1} đã xếp · {2} đã xác nhận", group.optInt("assignedCount"),
                                group.optInt("target"), group.optInt("confirmedCount")))
                            Text(listOf(group.text("teamName"), group.text("teamLeaderName"), group.text("date"))
                                .filter(String::isNotBlank).joinToString(" · "))
                            if (expanded == id) Load(id, fetch = { api.get("$root/groups/$id/members").rows() }) { members, _ ->
                                if (members.isEmpty()) Text("Chưa có thành viên.")
                                members.forEach { member ->
                                    HorizontalDivider()
                                    Text(member.text("fullName"))
                                    Text(member.text("phoneNumber").ifBlank { member.text("email") })
                                }
                            }
                        }
                    }
                }
            } else Load(status, page, fetch = {
                api.get("$root/registrations?status=$status&page=$page&pageSize=12") as JSONObject
            }) { result, _ ->
                LazyColumn {
                    if (result.rows("items").isEmpty()) item { Text("Không có hồ sơ ở trạng thái này.") }
                    items(result.rows("items")) { row ->
                        ListItem(headlineContent = { Text(row.text("fullName")) },
                            supportingContent = { Text(row.text("email")) }, trailingContent = { Text("›") },
                            modifier = Modifier.clickable { applicant = row.getString("id") })
                        HorizontalDivider()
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
        Section(detail.text("fullName"), detail.text("email"))
        Text(detail.text("phoneNumber"))
        mapOf("skills" to "Kỹ năng", "experience" to "Kinh nghiệm", "motivation" to "Động lực",
            "reviewNote" to "Ghi chú", "rejectionReason" to "Lý do từ chối").forEach { (key, label) ->
            if (detail.text(key).isNotBlank()) {
                Text(label, fontWeight = FontWeight.Bold)
                Text(workCopy(detail.text(key)))
            }
        }
        if (status != "REJECTED") {
            Text("Phân công nhóm", style = MaterialTheme.typography.titleMedium)
            groups.forEach { group ->
                val id = group.getString("id")
                val preferred = detail.rows("groupPreferences").any { it.text("groupId") == id }
                val label = workCopy(group.text("name")) + if (preferred) copy(" · Nguyện vọng") else ""
                if (group.optInt("remaining") <= 0 && id !in active) Text(label + copy(" · Đã đủ"))
                else Check(label, id in chosen) { chosen = if (it) chosen + id else chosen - id }
            }
            Field("Ghi chú / lý do từ chối", note, { note = it.take(2000) }, multiline = true)
            Feedback(state)
            Primary(if (status == "APPROVED") "Cập nhật nhóm" else "Duyệt và phân nhóm", !state.busy && chosen.isNotEmpty()) { decision = "APPROVE" }
            if (status != "APPROVED") {
                OutlinedButton({ decision = "WAITLIST" }, enabled = !state.busy) { Text("Đưa vào danh sách chờ") }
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
