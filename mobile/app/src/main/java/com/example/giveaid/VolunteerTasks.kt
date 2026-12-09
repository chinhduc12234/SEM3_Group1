package com.example.giveaid

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

@Composable
internal fun VolunteerTasks(gateway: Gateway, open: (String) -> Unit) {
    var expanded by rememberSaveable { mutableStateOf(false) }
    val state = formState()
    OutlinedButton({ expanded = !expanded }, Modifier.fillMaxWidth()) { Text("Nhiệm vụ và lịch sử tham gia") }
    if (!expanded) return
    Feedback(state)
    Load(fetch = { gateway.get("/api/volunteers/me/tasks").rows() }) { tasks, reload ->
        if (tasks.isEmpty()) Text("Bạn chưa có nhiệm vụ được giao.")
        tasks.forEach { task ->
            val id = task.text("assignmentId")
            val campaign = task.text("campaignId")
            key(id) {
                var reporting by rememberSaveable { mutableStateOf(false) }
                var note by rememberSaveable { mutableStateOf("") }
                HorizontalDivider()
                Text(task.text("name"), style = MaterialTheme.typography.titleMedium)
                val status = when (task.text("assignmentStatus")) {
                    "ASSIGNED" -> "Chờ nhận việc"
                    "ACCEPTED" -> "Đã nhận việc"
                    "DECLINED" -> "Đã báo vướng mắc"
                    else -> statusLabel(task.text("assignmentStatus"))
                }
                Text(status)
                if (task.text("description").isNotEmpty()) Text(task.text("description"))
                val time = listOf(task.text("startTime"), task.text("endTime")).filter(String::isNotBlank)
                if (time.isNotEmpty()) Text(time.joinToString(" – "))
                TextButton({ open("campaign|$campaign") }) { Text("Xem chiến dịch") }
                if (task.text("responseAvailability") == "AVAILABLE") {
                    if (task.text("assignmentStatus") == "ASSIGNED") OutlinedButton({
                        state.run("Đã nhận việc.") {
                            gateway.post("/api/volunteers/me/tasks/$id/response", json("accept" to true))
                            reload()
                        }
                    }, enabled = !state.busy) { Text("Nhận việc") }
                    TextButton({ reporting = !reporting }, enabled = !state.busy) { Text("Báo vướng mắc") }
                    if (reporting) {
                        Field("Mô tả vướng mắc", note, { note = it.take(1000) }, multiline = true)
                        Primary("Gửi trưởng đội", !state.busy && note.isNotBlank()) {
                            state.run("Đã gửi trưởng đội.") {
                                gateway.post("/api/volunteers/me/tasks/$id/response", json("accept" to false, "note" to note.trim()))
                                reporting = false
                                reload()
                            }
                        }
                    }
                }
            }
        }
    }
    Load(fetch = { gateway.get("/api/volunteers/me/participation-history").rows() }) { rows, _ ->
        if (rows.isNotEmpty()) {
            Section("Kết quả tham gia")
            rows.forEach { row ->
                ListItem(headlineContent = { Text(copy("{0} lượt điểm danh · {1} việc hoàn thành", row.optInt("attendanceCount"), row.optInt("completedTaskCount"))) },
                    supportingContent = { Text(row.text("lastParticipationAt").take(10)) },
                    trailingContent = { TextButton({ open("campaign|" + row.text("campaignId")) }) { Text("Chiến dịch") } })
            }
        }
    }
}
