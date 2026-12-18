package com.example.giveaid

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.expandVertically
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.Saver
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.scale
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.math.BigDecimal
import java.util.UUID

internal fun intakeAppointmentId(value: String): String {
    val code = value.trim().lowercase(java.util.Locale.ROOT)
    require(Regex("[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}").matches(code)) { "Mã lịch giao không hợp lệ." }
    return code
}

internal fun intakeQuantity(value: String, remaining: BigDecimal?): BigDecimal? {
    val amount = value.trim().replace(',', '.').toBigDecimalOrNull() ?: return null
    if (amount.signum() <= 0 || amount.stripTrailingZeros().scale() > 2 || amount > BigDecimal("9999999999999999.99")) return null
    return amount.takeIf { remaining == null || it <= remaining }
}

private data class IntakeLine(val key: String = UUID.randomUUID().toString(), val target: String = "", val quantity: String = "", val pledge: String = "", val remaining: String = "")

private val intakeLineSaver = Saver<List<IntakeLine>, String>(
    save = { lines -> JSONArray(lines.map { line -> json("key" to line.key, "target" to line.target, "quantity" to line.quantity,
        "pledge" to line.pledge, "remaining" to line.remaining) }).toString() },
    restore = { encoded -> JSONArray(encoded).rows().map { line -> IntakeLine(line.text("key"), line.text("target"), line.text("quantity"), line.text("pledge"), line.text("remaining")) } }
)

@Composable
internal fun StaffReceiptScreen(api: Gateway, program: JSONObject, busyChanged: (Boolean) -> Unit) {
    val endpoint = "/api/donations/campaigns/${program.text("id")}/in-kind"
    val closed = program.optBoolean("operationalWritesClosed") || !program.optBoolean("canReceiveGoods")
    val state = formState()
    LaunchedEffect(state.busy) { busyChanged(state.busy) }
    DisposableEffect(Unit) { onDispose { busyChanged(false) } }
    val context = LocalContext.current
    var code by rememberSaveable { mutableStateOf("") }
    var appointmentData by rememberSaveable { mutableStateOf("") }
    val appointment = remember(appointmentData) { appointmentData.takeIf(String::isNotBlank)?.let(::JSONObject) }
    var lines by rememberSaveable(stateSaver = intakeLineSaver) { mutableStateOf(listOf(IntakeLine())) }
    var receiptData by rememberSaveable { mutableStateOf("") }
    val receipt = remember(receiptData) { receiptData.takeIf(String::isNotBlank)?.let(::JSONObject) }
    var attempt by rememberSaveable { mutableStateOf("") }
    var requestId by rememberSaveable { mutableStateOf("") }
    var confirm by remember { mutableStateOf(false) }
    suspend fun lookup(raw: String) {
        appointmentData = ""
        val id = intakeAppointmentId(raw)
        code = id
        appointmentData = (api.get("$endpoint/appointments/$id") as JSONObject).toString()
    }
    val scanner = rememberLauncherForActivityResult(ScanContract()) { result ->
        result.contents?.let { raw -> state.run { lookup(raw) } }
    }
    val photo = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        if (uri != null) state.run {
            val bytes = compressPhoto(context, uri)
            lookup(withContext(Dispatchers.Default) { decodeQrImage(bytes) })
        }
    }
    val prompt = copy("Đưa mã QR lịch giao vào khung")
    val remote = rememberServerData(endpoint, live = false) {
        val point = api.get("$endpoint/point") as JSONObject
        val summary = api.get("/api/donations/campaigns/${program.text("id")}/summary") as JSONObject
        Triple(point, summary.rows("inKindTargets"), api.get("$endpoint/receipts").rows())
    }
    val success = receipt
    if (success != null) {
        ReceiptSuccess(program, success) {
            receiptData = ""; lines = listOf(IntakeLine()); code = ""; appointmentData = ""
            attempt = ""; requestId = ""; state.clearFeedback(); remote.refresh()
        }
        return
    }
    Screen {
        EditorialBanner("Tiếp nhận hiện vật", publicCopy(program.text("title")))
        Feedback(state)
        ServerContent(remote) { (point, targets, history), reload ->
            AidPanel {
                Text("Điểm nhận hiện vật", fontWeight = FontWeight.Bold)
                Text(publicCopy(point.text("address")))
                if (closed) AidLabel("Đã khóa cập nhật", true)
            }
            if (!closed) {
                AidPanel(tinted = true) {
                    Section("Quét mã QR lịch giao", "Kiểm tra lịch giao và số lượng trước khi ghi nhận.")
                    Primary("Quét bằng camera", !state.busy) {
                        scanner.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE).setPrompt(prompt).setOrientationLocked(false).setBeepEnabled(false))
                    }
                    OutlinedButton({ photo.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }, Modifier.fillMaxWidth(), enabled = !state.busy) { Text("Tải ảnh mã QR") }
                    Field("Mã lịch giao", code, { if (!state.busy) { code = it.take(80); appointmentData = "" } })
                    OutlinedButton({ state.run { lookup(code) } }, Modifier.fillMaxWidth(), enabled = !state.busy && code.isNotBlank()) { Text("Tra cứu lịch giao") }
                    appointment?.let { row ->
                        val remaining = (row.text("quantity").toBigDecimalOrNull() ?: BigDecimal.ZERO) - (row.text("receivedQuantity").toBigDecimalOrNull() ?: BigDecimal.ZERO)
                        val target = targets.find { it.text("budgetItemId") == row.text("budgetItemId") }
                        val linked = lines.any { it.pledge == row.text("id") }
                        HorizontalDivider()
                        AidLabel(if (row.text("status") == "APPROVED") "Đang hẹn giao" else statusLabel(row.text("status")))
                        Text(publicCopy(row.text("targetName")), fontWeight = FontWeight.Bold)
                        Text(copy("Còn lại {0} {1}", remaining.stripTrailingZeros().toPlainString(), copy(row.text("unit"))))
                        if (row.text("scheduledAt").isNotBlank()) Text(row.text("scheduledAt").take(16).replace('T', ' '))
                        if (target != null && row.text("status") == "APPROVED" && remaining.signum() > 0) {
                            Primary(if (linked) "Đã thêm vào phiếu" else "Thêm vào phiếu", !linked && !state.busy && lines.size < 100) {
                                val line = IntakeLine(target = row.text("budgetItemId"), quantity = remaining.stripTrailingZeros().toPlainString(), pledge = row.text("id"), remaining = remaining.toPlainString())
                                lines = if (lines.size == 1 && lines.first().target.isEmpty() && lines.first().quantity.isEmpty()) listOf(line) else lines + line
                            }
                        }
                    }
                }
                Section("Ghi nhận hiện vật theo lô")
                lines.forEach { line -> key(line.key) {
                    AidPanel {
                        val target = targets.find { it.text("budgetItemId") == line.target }
                        var selecting by remember { mutableStateOf(false) }
                        if (line.pledge.isNotBlank()) {
                            AidLabel("Đã liên kết lịch giao")
                            Text(publicCopy(target?.text("name").orEmpty()), fontWeight = FontWeight.Bold)
                        } else Box {
                            OutlinedButton({ selecting = true }, Modifier.fillMaxWidth(), enabled = !state.busy) { Text(target?.let { publicCopy(it.text("name")) } ?: copy("Chọn hạng mục")) }
                            DropdownMenu(selecting, { selecting = false }) { targets.forEach { item ->
                                DropdownMenuItem({ Text(publicCopy(item.text("name"))) }, { lines = lines.map { if (it.key == line.key) it.copy(target = item.text("budgetItemId")) else it }; selecting = false })
                            } }
                        }
                        val unit = target?.text("unit").orEmpty()
                        Field(copy("Số thực nhận") + if (unit.isNotEmpty()) " (${copy(unit)})" else "", line.quantity,
                            { value -> if (!state.busy) lines = lines.map { if (it.key == line.key) it.copy(quantity = value.take(22)) else it } }, KeyboardType.Decimal)
                        if (lines.size > 1 || line.pledge.isNotEmpty()) TextButton({ lines = lines.filterNot { it.key == line.key }.ifEmpty { listOf(IntakeLine()) } }, enabled = !state.busy) { Text("Bỏ dòng") }
                    }
                } }
                OutlinedButton({ lines = lines + IntakeLine() }, Modifier.fillMaxWidth(), enabled = !state.busy && lines.size < 100) { Text("Thêm dòng") }
                val valid = lines.all { line -> targets.any { it.text("budgetItemId") == line.target } && intakeQuantity(line.quantity, line.remaining.toBigDecimalOrNull()) != null }
                Primary("Ghi nhận lô", valid && !state.busy && point.text("id").isNotBlank()) { confirm = true }
                if (confirm) AlertDialog(onDismissRequest = { confirm = false }, title = { Text("Xác nhận tiếp nhận hiện vật?") },
                    text = { Text("Kiểm tra số lượng thực tế. Sau khi ghi nhận, hệ thống sẽ gửi thông báo cho người ủng hộ có lịch giao liên kết.") },
                    confirmButton = { Button({
                        confirm = false
                        val current = lines.toList()
                        state.run {
                            val payload = json("pointId" to point.text("id"), "lines" to JSONArray(current.map { line ->
                                json("budgetItemId" to line.target, "quantity" to requireNotNull(intakeQuantity(line.quantity, line.remaining.toBigDecimalOrNull())), "pledgeId" to line.pledge.ifBlank { null })
                            }))
                            val signature = payload.toString()
                            if (attempt != signature) { attempt = signature; requestId = UUID.randomUUID().toString() }
                            payload.put("requestId", requestId)
                            val saved = api.post("$endpoint/receipts", payload) as JSONObject
                            receiptData = saved.toString()
                        }
                    }, enabled = !state.busy) { Text("Xác nhận") } }, dismissButton = { TextButton({ confirm = false }) { Text("Hủy") } })
            }
            Section("Phiếu tiếp nhận gần đây")
            if (history.isEmpty()) AidEmpty("Chưa có phiếu tiếp nhận.")
            history.forEach { row -> AidPanel {
                AidLabel(if (row.optBoolean("isReversed")) "Đã điều chỉnh" else if (row.text("reversesReceiptId").isNotEmpty()) "Phiếu điều chỉnh" else "Đã ghi nhận")
                Text(row.text("receivedAt").take(16).replace('T', ' '))
                Text(copy("{0} dòng hiện vật", row.rows("lines").size))
                row.rows("lines").forEach { line ->
                    val target = targets.find { it.text("budgetItemId") == line.text("budgetItemId") }
                    Text(listOf(publicCopy(target?.text("name").orEmpty()), line.text("quantity"), copy(target?.text("unit").orEmpty())).joinToString(" · "))
                }
            } }
            TextButton(reload, enabled = !state.busy) { Text("Tải lại") }
        }
    }
}

@Composable
private fun ReceiptSuccess(program: JSONObject, receipt: JSONObject, next: () -> Unit) {
    val scale = remember { Animatable(.3f) }
    val confetti = remember { Animatable(0f) }
    var detail by remember { mutableStateOf(false) }
    LaunchedEffect(receipt.text("id")) { scale.animateTo(1f, spring(dampingRatio = Spring.DampingRatioMediumBouncy)); detail = true; confetti.animateTo(1f, tween(650)) }
    val colors = MaterialTheme.colorScheme
    Screen {
        Spacer(Modifier.height(22.dp))
        Box(Modifier.fillMaxWidth().height(186.dp), contentAlignment = Alignment.Center) {
            Canvas(Modifier.fillMaxSize()) {
                for (i in 0 until 20) {
                    val angle = i * Math.PI / 10
                    val distance = size.minDimension * (.25f + .19f * confetti.value)
                    drawCircle(listOf(Color(0xFF11A997), Color(0xFFFFBD52), Color(0xFF75B867))[i % 3].copy(alpha = 1f - confetti.value * .4f),
                        (3 + i % 3).dp.toPx(), center + Offset((kotlin.math.cos(angle) * distance).toFloat(), (kotlin.math.sin(angle) * distance).toFloat()))
                }
            }
            Surface(Modifier.size(118.dp).scale(scale.value), shape = CircleShape, color = colors.primaryContainer) {
                Canvas(Modifier.padding(29.dp)) {
                    drawLine(colors.primary, Offset(size.width * .12f, size.height * .52f), Offset(size.width * .42f, size.height * .78f), 8.dp.toPx(), StrokeCap.Round)
                    drawLine(colors.primary, Offset(size.width * .42f, size.height * .78f), Offset(size.width * .9f, size.height * .2f), 8.dp.toPx(), StrokeCap.Round)
                }
            }
        }
        Text("Tiếp nhận thành công!", modifier = Modifier.fillMaxWidth(), textAlign = TextAlign.Center,
            style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold, color = colors.primary)
        AnimatedVisibility(detail, enter = fadeIn() + expandVertically()) {
            Column(verticalArrangement = Arrangement.spacedBy(14.dp)) {
                AidPanel(tinted = true) {
                    Text(publicCopy(program.text("title")), fontWeight = FontWeight.Bold)
                    Text(copy("Đã ghi nhận {0} dòng hiện vật.", receipt.rows("lines").size))
                    if (receipt.rows("lines").any { it.text("pledgeId").isNotEmpty() }) Text("Thông báo tiếp nhận đã được đưa vào hàng đợi gửi cho người ủng hộ.")
                    HorizontalDivider()
                    Text("Mã phiếu tiếp nhận", style = MaterialTheme.typography.labelMedium)
                    Text(receipt.text("id"), style = MaterialTheme.typography.bodySmall)
                    Text(receipt.text("receivedAt").take(16).replace('T', ' '))
                }
                Primary("Tiếp nhận hiện vật khác", action = next)
            }
        }
    }
}
