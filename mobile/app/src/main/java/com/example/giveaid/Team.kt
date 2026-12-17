package com.example.giveaid

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.unit.dp
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID

internal suspend fun assignedCampaigns(gateway: Gateway, userId: String): List<JSONObject> {
    val orgs = gateway.get("/api/organizations/workspaces/mine").rows()
    return buildList {
        for (org in orgs) {
            val orgId = org.text("id")
            var page = 1
            do {
                val result = gateway.optional("/api/campaigns/organization/$orgId/assigned-work?page=$page") ?: break
                addAll(result.rows("items").filter { campaign ->
                    (campaign.optBoolean("canRunTeamActivities") ||
                        campaign.rows("shifts").any { it.text("teamLeadId").equals(userId, ignoreCase = true) })
                })
                val size = result.optInt("pageSize")
                page++
            } while (size > 0 && (page - 1) * size < result.optInt("totalCount"))
        }
    }.distinctBy { it.text("id") }
}

@Composable
internal fun TeamScreen(gateway: Gateway, user: JSONObject, open: (String) -> Unit) {
    Screen {
        Section("Chiến dịch phụ trách")
        Load(user.text("id"), live = true, fetch = { assignedCampaigns(gateway, user.text("id")) }) { campaigns, reload ->
            if (campaigns.isEmpty()) Text("Bạn chưa có chiến dịch được giao điều hành.")
            campaigns.forEach { item ->
                val title = item.text("title")
                Card({ open(item.text("id")) }, Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(title, style = MaterialTheme.typography.titleLarge)
                        Text(item.rows("shifts").filter { it.text("teamLeadId") == user.text("id") }
                            .map { it.text("team") }.filter(String::isNotBlank).distinct().joinToString(" · "))
                        Text(if (item.optBoolean("operationalWritesClosed")) "Đã khóa cập nhật" else "Xem lịch và tiến độ",
                            color = MaterialTheme.colorScheme.primary)
                    }
                }
            }
            TextButton(reload) { Text("Tải lại danh sách") }
        }
    }
}

@Composable
internal fun ExecutionScreen(gateway: Gateway, id: String) {
    val root = "/api/campaigns/$id/team-execution"
    val state = formState()
    Screen {
        Feedback(state)
        Load(id, live = true, fetch = {
            val view = gateway.get(root) as JSONObject
            val changes = if (view.text("startedAt").isNotEmpty())
                gateway.optional("/api/campaigns/$id/execution/changes")?.rows("items").orEmpty() else emptyList()
            view to changes
        }) { (view, changes), reload ->
            Section(view.text("title"))
            val teams = view.rows("teams")
            if (teams.none { it.optBoolean("canOperate") }) Text("Lịch hiện chỉ xem được. Bạn chưa có quyền cập nhật ở trạng thái này.")
            teams.forEach { team ->
                val teamId = team.text("id")
                val teamPath = "$root/teams/$teamId"
                val version = view.text("version")
                Section(team.text("name"), team.text("description"))
                val attendance = team.optJSONObject("attendance")
                if (attendance?.optBoolean("canRecord") == true && attendance.rows("entries").isNotEmpty()) {
                    Attendance(attendance, state) { entries ->
                        gateway.put("$teamPath/attendance", json("version" to version, "entries" to entries))
                        reload()
                    }
                }
                team.rows("days").sortedBy { it.text("date") }.forEach { day ->
                    HorizontalDivider()
                    Text(listOf(day.text("date"), day.text("title"), day.text("location")).filter(String::isNotBlank).joinToString(" · "),
                        style = MaterialTheme.typography.titleMedium)
                    day.rows("activities").sortedBy { it.text("start") }.forEach { item ->
                        val itemId = item.text("id")
                        key(teamId, itemId) {
                            ActivityEntry(gateway, "$teamPath/activities/$itemId", item,
                                view.optBoolean("teamExecutionEnabled") && view.text("startedAt").isNotEmpty(),
                                changes.filter { it.optJSONObject("before")?.text("activityId") == itemId },
                                version, state, reload)
                        }
                    }
                }
            }
            TextButton(reload, enabled = !state.busy) { Text("Tải lại tiến độ") }
        }
    }
}

@Composable
internal fun Attendance(attendance: JSONObject, state: FormState, save: suspend (JSONArray) -> Unit) {
    val entries = attendance.rows("entries")
    var expanded by rememberSaveable { mutableStateOf(false) }
    val marks = remember { mutableStateMapOf<String, String>() }
    fun status(entry: JSONObject) = marks[entry.text("registrationId")] ?: entry.text("status")
    OutlinedButton({ expanded = !expanded }) { Text(if (expanded) "Ẩn điểm danh" else "Điểm danh ngày đầu") }
    if (expanded) {
        Text("Chọn có mặt hoặc vắng mặt cho từng người.")
        entries.forEach { entry ->
            val id = entry.text("registrationId")
            Text(entry.text("fullName"))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(status(entry) == "PRESENT", { marks[id] = "PRESENT" }, { Text("Có mặt") })
                FilterChip(status(entry) == "ABSENT", { marks[id] = "ABSENT" }, { Text("Vắng mặt") })
            }
        }
        Primary("Lưu điểm danh", !state.busy && entries.all { status(it) in listOf("PRESENT", "ABSENT") }) {
            val body = JSONArray(entries.map { entry ->
                json("registrationId" to entry.text("registrationId"), "status" to status(entry))
            })
            state.run("Đã lưu điểm danh.") { save(body) }
        }
    }
}

@Composable
private fun ActivityEntry(gateway: Gateway, path: String, item: JSONObject, enabled: Boolean, changes: List<JSONObject>, version: String, state: FormState, reload: () -> Unit) {
    var action by rememberSaveable { mutableStateOf("") }
    var evidencePath by rememberSaveable { mutableStateOf("") }
    val status = item.text("status")
    val pendingChange = changes.any { it.text("status") == "PENDING" }
    ElevatedCard(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(item.text("title"), style = MaterialTheme.typography.titleLarge)
            Text(if (status == "PENDING") "Chưa bắt đầu" else statusLabel(status), color = MaterialTheme.colorScheme.primary)
            val schedule = listOf(item.text("start"), item.text("end"), item.text("location")).filter(String::isNotBlank)
            if (schedule.isNotEmpty()) Text(schedule.joinToString(" · "))
            if (item.text("description").isNotEmpty()) Text(item.text("description"))
            if (item.text("note").isNotEmpty()) Text(item.text("note"))
            if (item.text("exceptionReason").isNotEmpty()) Text(item.text("exceptionReason"))
            if (pendingChange) Text("Đề xuất đổi lịch đang chờ duyệt.")
            item.rows("evidence").forEach { evidence ->
                val url = path + "/evidence/" + evidence.text("id")
                TextButton({ evidencePath = url }) { Text(evidence.text("note").ifEmpty { "Xem ảnh minh chứng" }) }
            }
            if (enabled && item.optBoolean("canOperate")) {
                if (status == "PENDING") Primary("Bắt đầu hoạt động", !state.busy) {
                    state.run("Đã bắt đầu hoạt động.") {
                        gateway.post(path, json("version" to version, "action" to "START"))
                        reload()
                    }
                }
                if (status == "IN_PROGRESS" && !pendingChange) Primary("Hoàn thành hoạt động", !state.busy) { action = "COMPLETE" }
                if (status in listOf("PENDING", "IN_PROGRESS")) {
                    OutlinedButton({ action = "EVIDENCE" }, enabled = !state.busy) { Text("Gửi ảnh minh chứng") }
                    if (!pendingChange) {
                        OutlinedButton({ action = "RESCHEDULE" }, enabled = !state.busy) { Text("Đề xuất đổi lịch") }
                        OutlinedButton({ action = "EXCEPTION" }, enabled = !state.busy) { Text("Báo cáo phát sinh") }
                    }
                }
            }
        }
    }
    if (evidencePath.isNotEmpty()) AlertDialog(
        onDismissRequest = { evidencePath = "" }, title = { Text("Ảnh minh chứng") },
        text = { RemotePhoto(gateway, evidencePath, "Ảnh minh chứng đã gửi", Modifier.fillMaxWidth().height(250.dp)) },
        confirmButton = { TextButton({ evidencePath = "" }) { Text("Đóng") } }
    )
    val used = item.optJSONArray("usedEvidenceIds")?.let { array ->
        (0 until array.length()).map(array::optString).toSet()
    }.orEmpty()
    val usedForChanges = changes.map { it.text("evidenceId") }.toSet()
    val reusable = item.rows("evidence").filter { it.text("id") !in used && it.text("id") !in usedForChanges }
    if (action.isNotEmpty()) EvidenceForm(gateway, path, item, action, reusable, { action = "" }) { note, reason, report, slot ->
        if (action != "EVIDENCE") {
            val campaignPath = path.substringBefore("/teams/")
            val fresh = gateway.get(campaignPath) as JSONObject
            if (slot != null) {
                val changePath = campaignPath.substringBeforeLast('/') + "/execution/changes"
                val teamId = path.substringAfter("/teams/").substringBefore('/')
                gateway.post(changePath, json("version" to fresh.text("version"), "activityId" to item.text("id"),
                    "teamId" to teamId, "evidenceId" to report, "kind" to "RESCHEDULE", "reason" to note,
                    "start" to slot.start, "end" to slot.end, "location" to slot.location))
            } else {
                gateway.post(path, json("version" to fresh.text("version"), "action" to action,
                    "note" to note, "openTaskReason" to reason, "evidenceId" to report))
            }
        }
        action = ""
        reload()
    }
}

internal data class ProposedSlot(val start: String, val end: String, val location: String)
private val timeText = Regex("(?:[01][0-9]|2[0-3]):[0-5][0-9]")

@Composable
internal fun EvidenceForm(gateway: Gateway, path: String, item: JSONObject, action: String, reusable: List<JSONObject>,
    cancel: () -> Unit, photoPath: String? = "$path/evidence", coordinatorStyle: Boolean = false,
    submit: suspend (String, String?, String, ProposedSlot?) -> Unit) {
    val state = formState()
    var note by rememberSaveable { mutableStateOf("") }
    var reason by rememberSaveable { mutableStateOf("") }
    var reportId by rememberSaveable { mutableStateOf(UUID.randomUUID().toString()) }
    var uploaded by rememberSaveable { mutableStateOf(false) }
    var selected by rememberSaveable { mutableStateOf("") }
    var start by rememberSaveable { mutableStateOf(item.text("start").take(5)) }
    var end by rememberSaveable { mutableStateOf(item.text("end").take(5)) }
    var location by rememberSaveable { mutableStateOf(item.text("location")) }
    val reschedule = action == "RESCHEDULE"
    val validSlot = !reschedule || (timeText.matches(start) && timeText.matches(end) && start < end && location.isNotBlank() &&
        (start != item.text("start").take(5) || end != item.text("end").take(5) || location.trim() != item.text("location")))
    var image by remember { mutableStateOf<ByteArray?>(null) }
    val title = when (action) {
        "COMPLETE" -> "Xác nhận hoàn thành"
        "EVIDENCE" -> "Gửi ảnh minh chứng"
        "RESCHEDULE" -> "Đề xuất đổi lịch"
        "REPORT" -> "Cập nhật tình hình"
        "INCIDENT" -> "Báo cáo sự cố"
        else -> "Đề xuất hủy chặng"
    }
    AlertDialog(onDismissRequest = { if (!state.busy) cancel() },
        containerColor = if (coordinatorStyle) MaterialTheme.colorScheme.surface else AlertDialogDefaults.containerColor,
        title = {
            if (coordinatorStyle) CoordinatorBanner(title)
            else Text(title)
        },
        text = {
            Column(Modifier.heightIn(max = 450.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                if (action == "EXCEPTION") Text("Chặng chỉ bị hủy sau khi quản lý phê duyệt.")
                if (action == "INCIDENT") Text("Ảnh và mô tả sự cố sẽ được gửi cho chủ tổ chức. Lịch vẫn giữ nguyên.")
                if (photoPath != null) {
                    if (coordinatorStyle) CoordinatorPill("Cần một ảnh minh chứng.")
                    else Text("Cần một ảnh minh chứng.")
                }
                Field(if (action == "EVIDENCE") "Ghi chú cho ảnh" else "Nội dung báo cáo", note,
                    { note = it.take(when (action) { "EVIDENCE", "REPORT" -> 500; "INCIDENT" -> 470; "RESCHEDULE", "EXCEPTION" -> 1000; else -> 2000 }) }, multiline = true)
                if ((reschedule || action == "EXCEPTION") && note.trim().length < 5)
                    Text("Nhập lý do thay đổi ít nhất 5 ký tự.", style = MaterialTheme.typography.bodySmall)
                if (reschedule) {
                    Text("Lịch chỉ thay đổi sau khi quản lý chiến dịch duyệt.")
                    Field("Giờ bắt đầu (HH:mm)", start, { start = it.take(5) })
                    Field("Giờ kết thúc (HH:mm)", end, { end = it.take(5) })
                    Field("Địa điểm", location, { location = it.take(400) })
                    if (!validSlot) Text(if (!timeText.matches(start) || !timeText.matches(end) || start >= end || location.isBlank())
                        "Kiểm tra giờ bắt đầu, giờ kết thúc và địa điểm." else "Giờ hoặc địa điểm mới phải khác lịch hiện tại.",
                        style = MaterialTheme.typography.bodySmall)
                }
                if (action == "COMPLETE") Field("Lý do còn nhiệm vụ mở (nếu có)", reason, { reason = it.take(500) }, multiline = true)
                if (photoPath != null && !uploaded) ReportPhotoPicker(state) {
                    image = it
                    selected = ""
                    reportId = UUID.randomUUID().toString()
                }
                val preview = remember(image) { image?.let { BitmapFactory.decodeByteArray(it, 0, it.size)?.asImageBitmap() } }
                if (preview != null) {
                    if (coordinatorStyle) CoordinatorPanel(tinted = true) {
                        Image(preview, copy("Xem trước ảnh đã chọn"), Modifier.fillMaxWidth().heightIn(max = 160.dp))
                    } else Image(preview, copy("Xem trước ảnh đã chọn"), Modifier.fillMaxWidth().height(78.dp))
                }
                if (action != "EVIDENCE" && !uploaded && reusable.isNotEmpty()) {
                    Text("Hoặc chọn ảnh đã gửi")
                    reusable.forEach { evidence ->
                        val evidenceId = evidence.text("id")
                        Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
                            RadioButton(selected == evidenceId, { selected = evidenceId }, enabled = !state.busy)
                            Text(workCopy(evidence.text("note")).ifBlank { evidence.text("sentAt").take(16).replace("T", " ") })
                        }
                    }
                }
                if (uploaded) Text("Ảnh đã gửi. Có thể thử lại thao tác cập nhật.")
                Feedback(state)
            }
        }, confirmButton = {
            val send: () -> Unit = {
                state.run {
                    if (photoPath != null && !uploaded && selected.isEmpty()) {
                        gateway.photo(photoPath, "file", requireNotNull(image), mapOf("reportId" to reportId, "note" to (if (action == "INCIDENT") "[Sự cố / Incident] " else "") + note.trim().take(500)))
                        uploaded = true
                    }
                    val slot = if (reschedule) ProposedSlot("$start:00", "$end:00", location.trim()) else null
                    submit(note.trim(), reason.trim().takeIf(String::isNotBlank), selected.ifEmpty { reportId }, slot)
                }
            }
            val valid = !state.busy && validSlot &&
                (action == "EVIDENCE" || note.trim().length >= if (reschedule || action == "EXCEPTION") 5 else 1) &&
                (photoPath == null || image != null || uploaded || selected.isNotEmpty())
            val buttonLabel = if (action == "EVIDENCE") "Gửi ảnh" else "Gửi cập nhật"
            if (coordinatorStyle) Button(send, enabled = valid) { Text(buttonLabel) }
            else TextButton(send, enabled = valid) { Text(buttonLabel) }
        }, dismissButton = { TextButton(cancel, enabled = !state.busy) { Text("Hủy") } })
}
