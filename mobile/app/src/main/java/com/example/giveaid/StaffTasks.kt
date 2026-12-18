package com.example.giveaid

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import org.json.JSONArray
import org.json.JSONObject

@Composable
internal fun StaffTasks(api: Gateway, program: JSONObject, shift: JSONObject, group: JSONObject) {
    val campaignId = program.text("id")
    val activityId = shift.text("activityId")
    val groupId = group.text("id")
    val endpoint = "/api/volunteers/campaigns/$campaignId/activities/$activityId/groups/$groupId"
    val readOnly = program.optBoolean("operationalWritesClosed") || shift.optBoolean("cancelled")
    val state = formState()
    var create by rememberSaveable { mutableStateOf(false) }
    var name by rememberSaveable { mutableStateOf("") }
    var desc by rememberSaveable { mutableStateOf("") }
    var required by rememberSaveable { mutableStateOf("1") }
    Screen {
        Section(workCopy(group.text("name")), workCopy(shift.text("activity")))
        if (readOnly) AidLabel("Đã khóa cập nhật", true)
        Feedback(state)
        Load(endpoint, fetch = { api.get("$endpoint/tasks").rows() to if (readOnly) emptyList() else api.get("$endpoint/task-candidates").rows() }) { (tasks, candidates), reload ->
            if (!readOnly) {
                Primary(if (create) "Đóng" else "Tạo nhiệm vụ", !state.busy) { create = !create }
                if (create) AidPanel {
                    Field("Tên nhiệm vụ", name, { name = it.take(255) })
                    Field("Nội dung", desc, { desc = it.take(4000) }, multiline = true)
                    Field("Số người cần", required, { required = it.filter(Char::isDigit).take(5) }, KeyboardType.Number)
                    val count = required.toIntOrNull() ?: 0
                    Primary("Lưu nhiệm vụ", !state.busy && name.trim().length >= 2 && desc.isNotBlank() && count in 1..group.optInt("target")) {
                        state.run("Đã tạo nhiệm vụ.") {
                            api.post("/api/volunteers/tasks", json("campaignId" to campaignId, "activityId" to activityId,
                                "groupId" to groupId, "name" to name.trim(), "description" to desc.trim(), "requiredVolunteers" to count, "priority" to "MEDIUM"))
                            name = ""; desc = ""; required = "1"; create = false; reload()
                        }
                    }
                }
            }
            if (tasks.isEmpty()) AidEmpty("Chưa có nhiệm vụ.")
            tasks.sortedBy { it.text("status") in listOf("COMPLETED", "CANCELLED") }.forEach { task -> key(task.text("id")) {
                val remaining = (task.optInt("requiredVolunteers") - task.optInt("assignedVolunteers")).coerceAtLeast(0)
                val assignments = task.rows("assignments")
                val available = candidates.filter { candidate -> assignments.none { assignment ->
                    assignment.text("registrationId") == candidate.text("registrationId") && assignment.text("status") !in listOf("CANCELLED", "DECLINED") } }
                var selected by remember { mutableStateOf(setOf<String>()) }
                AidPanel {
                    AidLabel(taskStatus(task.text("status")))
                    Text(workCopy(task.text("name")), fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleMedium)
                    Text(workCopy(task.text("description")))
                    val capacity = task.optInt("requiredVolunteers")
                    Text(copy("Đã giao {0}/{1}", task.optInt("assignedVolunteers"), capacity))
                    AidMeter(task.optInt("assignedVolunteers").toFloat() / capacity.coerceAtLeast(1))
                    assignments.forEach { assignment ->
                        HorizontalDivider(); Text(assignment.text("volunteerName")); AidLabel(taskStatus(assignment.text("status")))
                        if (assignment.text("volunteerNote").isNotBlank()) Text(workCopy(assignment.text("volunteerNote")))
                    }
                    if (!readOnly && remaining > 0 && task.text("status") !in listOf("COMPLETED", "CANCELLED")) {
                        Text(copy("Còn thiếu {0} người", remaining))
                        if (available.isEmpty()) Text("Chưa có tình nguyện viên phù hợp để giao thêm.")
                        available.forEach { candidate ->
                            val id = candidate.text("registrationId")
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(id in selected, { checked -> selected = if (checked) selected + id else selected - id },
                                    enabled = !state.busy && (id in selected || selected.size < remaining))
                                Text(candidate.text("fullName"))
                            }
                        }
                        if (available.isNotEmpty()) Primary("Xác nhận giao việc", !state.busy && selected.isNotEmpty() && selected.size <= remaining) {
                            state.run("Đã giao nhiệm vụ.") {
                                api.post("/api/volunteers/tasks/${task.text("id")}/assignments", json("registrationIds" to JSONArray(selected.toList())))
                                selected = emptySet(); reload()
                            }
                        }
                    }
                }
            } }
            TextButton(reload, enabled = !state.busy) { Text("Tải lại") }
        }
    }
}

private fun taskStatus(value: String) = when (value) {
    "OPEN" -> "Đang giao"
    "ASSIGNED" -> "Chờ phản hồi"
    "ACCEPTED" -> "Đã nhận việc"
    "DECLINED" -> "Có vướng mắc"
    else -> statusLabel(value)
}
