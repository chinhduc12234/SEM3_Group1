package com.example.giveaid

import android.graphics.BitmapFactory
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.ui.graphics.asImageBitmap
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import org.json.JSONObject

@Composable
internal fun StageDetails(api: Gateway, board: Schedule, stage: Stage, readOnly: Boolean = false, close: (String) -> Unit) {
    val state = formState()
    var action by rememberSaveable { mutableStateOf("") }
    val work = stage.work
    val team = stage.team
    val root = board.root
    val base = "$root/operations/activities/${stage.id}"
    val teamPath = "$root/team-execution/teams/${team?.text("id")}"
    val path = if (team == null) "$root/execution/activities/${stage.id}" else "$teamPath/activities/${stage.id}"
    val changes = board.changesFor(stage)
    val pending = changes.any { it.text("status") == "PENDING" }
    val canEdit = !readOnly && board.running && stage.open && work.optBoolean("canOperate") && (team == null || team.optBoolean("canOperate"))
    val canReport = !readOnly && board.canReport(stage)
    val reporting = action == "REPORT" || action == "INCIDENT"
    val reports = board.reports.filter { it.text("activityId") == stage.id }
    val used = work.optJSONArray("usedEvidenceIds")
    val reusable = work.rows("evidence").filter { proof ->
        val id = proof.text("id")
        (0 until (used?.length() ?: 0)).none { used?.optString(it) == id } &&
            changes.none { it.text("evidenceId") == id }
    }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(bottom = 36.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)) {
        CoordinatorBanner(
            title = workCopy(work.text("title")),
            caption = listOf(stage.day.text("date").take(10), stage.time).filter(String::isNotBlank).joinToString("  ·  ")
        ) {
            CoordinatorPill(stage.label(), attention = pending)
            if (stage.place.isNotBlank()) Text(stage.place, color = androidx.compose.ui.graphics.Color.White)
            team?.let { Text(it.text("name"), fontWeight = FontWeight.Bold, color = androidx.compose.ui.graphics.Color.White) }
            if (work.text("leadName").isNotBlank()) {
                Text(copy("Phụ trách · {0}", work.text("leadName")), color = androidx.compose.ui.graphics.Color.White)
            }
        }
        val notes = listOf("description", "tasks", "note", "exceptionReason").map(work::text).filter(String::isNotBlank)
        if (notes.isNotEmpty()) CoordinatorPanel { notes.forEach { WorkNote(it) } }
        if (!board.planning) Load(stage.id, fetch = { api.get("$root/execution/activities/${stage.id}") as JSONObject }) { detail, _ ->
            val tasks = detail.rows("openTasks")
            if (tasks.isNotEmpty()) {
                CoordinatorPanel(tinted = true) {
                    CoordinatorPill(copy("Còn {0} nhiệm vụ mở", tasks.size), attention = true)
                    tasks.forEach { Text("• " + workCopy(it.text("name"))) }
                }
            }
            if (!readOnly && detail.optBoolean("canRecordAttendance")) CoordinatorPanel {
                Headcount(detail, state) { counts ->
                    api.put("$base/attendance", json("version" to detail.getString("version"), "attendance" to counts))
                    close("Đã lưu quân số.")
                }
            }
        }
        val attendance = team?.optJSONObject("attendance")
        if (!readOnly && attendance?.optBoolean("canRecord") == true && attendance.rows("entries").isNotEmpty()) {
            CoordinatorPanel {
                Attendance(attendance, state) { entries ->
                    api.put("$teamPath/attendance", json("version" to board.version, "entries" to entries))
                    close("Đã lưu điểm danh.")
                }
            }
        }
        Feedback(state)
        if (canEdit && !pending) {
            if (stage.status == "PENDING") Primary("Bắt đầu chặng", !state.busy) {
                state.run {
                    api.post(path, json("version" to board.version, "action" to "START"))
                    close("Đã bắt đầu hoạt động.")
                }
            } else Primary("Xong", !state.busy) { action = "COMPLETE" }
        } else if (board.running && stage.open && !pending) {
            Text("Chỉ người được giao thực hiện chặng này mới có thể bắt đầu hoặc xác nhận xong.")
        }
        if (canReport) {
            FilledTonalButton({ action = "REPORT" }, Modifier.fillMaxWidth(), enabled = !state.busy) { Text("Cập nhật tình hình") }
            OutlinedButton({ action = "INCIDENT" }, Modifier.fillMaxWidth(), enabled = !state.busy) {
                Text("Báo cáo sự cố", color = MaterialTheme.colorScheme.error)
            }
        } else if (!board.started && stage.status != "CANCELLED") {
            CoordinatorEmpty("Bạn có thể cập nhật tình hình và báo cáo sự cố sau khi chiến dịch bắt đầu.")
        }
        if (!readOnly && !pending && stage.open && board.running && (canEdit || team == null && board.view.optBoolean("canProposeAny"))) {
            OutlinedButton({ action = "RESCHEDULE" }, Modifier.fillMaxWidth(), enabled = !state.busy) { Text("Đề xuất đổi lịch") }
            TextButton({ action = "EXCEPTION" }, enabled = !state.busy) { Text("Đề xuất hủy chặng") }
        }
        changes.forEach { change ->
            CoordinatorPanel {
                Text(if (change.text("kind") == "CANCEL") "Đề xuất hủy chặng" else "Đề xuất đổi lịch", fontWeight = FontWeight.Bold)
                CoordinatorPill(statusLabel(change.text("status")), attention = change.text("status") == "PENDING")
                change.optJSONObject("after")?.let {
                    Text(it.text("start").take(5) + " – " + it.text("end").take(5) + " · " + it.text("location"))
                }
                WorkNote(change.text("reason"))
            }
        }
        HorizontalDivider()
        Text("Nhật ký chặng", style = MaterialTheme.typography.titleMedium)
        if (reports.isEmpty() && work.rows("evidence").isEmpty()) CoordinatorEmpty("Chưa có ảnh báo cáo.")
        reports.forEach { ReportEntry(api, it, "$root/media") }
        work.rows("evidence").forEach { ReportEntry(api, it, "$path/evidence") }
    }
    if (action.isNotBlank() && (!reporting || canReport)) key(action) {
        val photoPath = when {
            reporting -> "$base/photo-reports"
            team != null -> "$path/evidence"
            else -> null
        }
        EvidenceForm(api, path, work, action, if (reporting) emptyList() else reusable, { action = "" }, photoPath, coordinatorStyle = true) { note, reason, report, slot ->
            if (!reporting) {
                // Uploading evidence advances the server version before the command.
                val version = if (team == null) board.version else (api.get("$root/team-execution") as JSONObject).getString("version")
                if (slot != null || team == null && action == "EXCEPTION") {
                    api.post("$root/execution/changes", json("version" to version, "activityId" to stage.id,
                        "kind" to if (slot == null) "CANCEL" else "RESCHEDULE", "reason" to note,
                        "teamId" to team?.text("id"), "evidenceId" to report.takeIf { team != null },
                        "start" to slot?.start, "end" to slot?.end, "location" to slot?.location))
                } else api.post(path, json("version" to version, "action" to action, "note" to note,
                    "openTaskReason" to reason, "evidenceId" to report.takeIf { team != null }))
            }
            val message = when {
                reporting -> "Đã gửi báo cáo."
                action == "COMPLETE" -> "Đã hoàn thành chặng."
                else -> "Đã gửi đề xuất."
            }
            action = ""
            close(message)
        }
    }
}

@Composable
private fun ReportEntry(api: Gateway, report: JSONObject, path: String) {
    var show by remember(report.text("id")) { mutableStateOf(false) }
    CoordinatorPanel {
        CoordinatorIdentity(report.text("sender"), report.text("sentAt").take(10))
        if (report.text("note").isNotBlank()) WorkNote(report.text("note"))
        FilledTonalButton({ show = !show }) { Text(if (show) "Ẩn ảnh" else "Xem ảnh minh chứng") }
        AnimatedVisibility(show) { Load(path, report.text("id"), fetch = {
            val bytes = api.bytes(path + "/" + report.getString("id"))
            withContext(Dispatchers.Default) {
                val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
                BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
                options.inJustDecodeBounds = false
                options.inSampleSize = 1
                while (maxOf(options.outWidth, options.outHeight) / options.inSampleSize > 1600) options.inSampleSize *= 2
                requireNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)) {
                    "Không thể tải ảnh. Hãy thử lại."
                }.asImageBitmap()
            }
        }) { bitmap, _ ->
            Image(bitmap, copy("Ảnh minh chứng"), Modifier.fillMaxWidth().heightIn(max = 380.dp))
        }
        }
    }
}

@Composable
private fun Headcount(detail: JSONObject, state: FormState, save: suspend (JSONObject) -> Unit) {
    var expanded by rememberSaveable { mutableStateOf(false) }
    val keys = listOf("volunteersConfirmed", "volunteersPresent", "staffConfirmed", "staffPresent")
    val labels = listOf("Tình nguyện viên xác nhận", "Tình nguyện viên có mặt", "Nhân sự xác nhận", "Nhân sự có mặt")
    val counts = detail.optJSONObject("attendance")
    var inputs by rememberSaveable { mutableStateOf<List<String>>(keys.map { counts?.text(it).orEmpty() }) }
    FilledTonalButton({ expanded = !expanded }) { Text(if (expanded) "Thu gọn" else "Cập nhật quân số") }
    AnimatedVisibility(expanded) {
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            labels.forEachIndexed { index, label ->
                Field(label, inputs[index], { next ->
                    if (next.isEmpty() || next.toIntOrNull() in 0..100000) inputs = ArrayList(inputs).apply { set(index, next) }
                }, KeyboardType.Number)
            }
            val values = inputs.map { it.toIntOrNull() ?: -1 }
            val invalid = values[1] > values[0] || values[3] > values[2]
            if (invalid) Text("Số có mặt không được vượt số đã xác nhận.", color = MaterialTheme.colorScheme.error)
            Primary("Lưu quân số", !state.busy && !invalid && -1 !in values) {
                state.run { save(JSONObject(keys.zip(values).toMap())) }
            }
        }
    }
}


@Composable
private fun WorkNote(source: String) {
    val translated = workCopy(source)
    var original by remember(source, LocalLanguage.current.locale) { mutableStateOf(false) }
    Text(if (original) source else translated)
    if (translated != source) TextButton({ original = !original }) {
        Text(if (original) "Xem bản dịch" else "Xem bản gốc")
    }
}
