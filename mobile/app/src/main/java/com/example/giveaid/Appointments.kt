package com.example.giveaid

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.unit.dp
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone

internal fun qrImage(payload: String): androidx.compose.ui.graphics.ImageBitmap {
    val grid = QRCodeWriter().encode(payload, BarcodeFormat.QR_CODE, 320, 320)
    val colors = IntArray(grid.width * grid.height) { index ->
        if (grid[index % grid.width, index / grid.width]) android.graphics.Color.BLACK else android.graphics.Color.WHITE
    }
    return Bitmap.createBitmap(colors, grid.width, grid.height, Bitmap.Config.ARGB_8888).asImageBitmap()
}

@Composable
internal fun AppointmentScreen(gateway: Gateway, id: String) {
    val state = formState()
    var edit by rememberSaveable { mutableStateOf(false) }
    var confirm by rememberSaveable { mutableStateOf(false) }
    val context = localizedContext()
    Screen {
        Feedback(state)
        Load(id, fetch = {
            val appointment = gateway.get("/api/donations/in-kind/me/$id") as JSONObject
            val campaign = appointment.text("campaignId")
            appointment to gateway.optional("/api/donations/campaigns/$campaign/in-kind/point")
        }) { (appointment, point), reload ->
            val status = appointment.text("status")
            val scheduled = appointment.text("scheduledAt")
            val open = status == "APPROVED" && scheduled.isNotEmpty() && appointment.amount("receivedQuantity") == 0.0
            val showQr = status == "APPROVED" && appointment.amount("receivedQuantity") < appointment.amount("quantity")
            Section(appointment.text("targetName"), statusLabel(status))
            Text(copy("Đã tiếp nhận ") + appointment.text("receivedQuantity") + "/" + appointment.text("quantity") + " " + copy(appointment.text("unit")))
            val timezone = TimeZone.getTimeZone(point?.text("timezone")?.ifEmpty { "Asia/Ho_Chi_Minh" } ?: "Asia/Ho_Chi_Minh")
            val displayTime = runCatching {
                val instant = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.ROOT).parse(scheduled.replace(Regex("""\.\d+(?=[+-Z])"""), ""))
                SimpleDateFormat("HH:mm dd/MM/yyyy", Locale.ROOT).apply { timeZone = timezone }.format(requireNotNull(instant))
            }.getOrDefault(scheduled)
            if (scheduled.isNotEmpty()) Text(copy("Lịch giao {0}", displayTime))
            point?.let { data ->
                listOf("address", "receivingHours", "contact").map(data::text).filter(String::isNotBlank).forEach { Text(it) }
            }
            if (showQr) {
                val qr = remember(id) { qrImage(id) }
                Image(qr, "Mã QR lịch giao hiện vật", Modifier.size(180.dp))
                Text(copy("Mã lịch giao {0}", id))
            }
            if (open) {
                OutlinedButton({ edit = !edit }, enabled = !state.busy) { Text(if (edit) "Đóng chọn lịch" else "Đổi lịch") }
            }
            if (open || status == "PENDING") OutlinedButton({ confirm = true }, enabled = !state.busy) { Text("Hủy lịch") }
            if (edit && open) {
                var day by rememberSaveable { mutableStateOf("") }
                var time by rememberSaveable { mutableStateOf("") }
                OutlinedButton({
                    val now = Calendar.getInstance(timezone)
                    DatePickerDialog(context, { _, y, m, d -> day = String.format(Locale.ROOT, "%04d-%02d-%02d", y, m+1, d) },
                        now.get(Calendar.YEAR), now.get(Calendar.MONTH), now.get(Calendar.DAY_OF_MONTH)).show()
                }) { Text(day.ifEmpty { "Chọn ngày mới" }) }
                OutlinedButton({
                    TimePickerDialog(context, { _, h, m -> time = String.format(Locale.ROOT, "%02d:%02d", h, m) }, 8, 0, true).show()
                }) { Text(time.ifEmpty { "Chọn giờ mới" }) }
                Primary("Lưu lịch mới", day.isNotEmpty() && time.isNotEmpty() && !state.busy) {
                    state.run("Đã đổi lịch giao.") {
                        val parser = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.ROOT).apply { timeZone = timezone }
                        val instant = requireNotNull(parser.parse("$day $time"))
                        require(instant.time > System.currentTimeMillis()) { "Chọn thời gian giao trong tương lai." }
                        val format = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.ROOT).apply { timeZone = timezone }
                        gateway.put("/api/donations/in-kind/appointments/$id", json("scheduledAt" to format.format(instant)))
                        edit = false
                        reload()
                    }
                }
            }
            if (confirm) AlertDialog(onDismissRequest = { confirm = false }, title = { Text("Hủy lịch giao hiện vật?") },
                confirmButton = { TextButton({
                    confirm = false
                    state.run("Đã hủy lịch giao.") { gateway.delete("/api/donations/in-kind/appointments/$id"); reload() }
                }) { Text("Hủy lịch") } },
                dismissButton = { TextButton({ confirm = false }) { Text("Giữ lịch") } })
        }
    }
}
