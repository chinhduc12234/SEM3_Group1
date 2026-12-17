package com.example.giveaid

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

@Composable
internal fun Field(label: String, value: String, change: (String) -> Unit, type: KeyboardType = KeyboardType.Text,
    multiline: Boolean = false, error: String = "") {
    OutlinedTextField(value, change, modifier = Modifier.fillMaxWidth(), label = { Text(label) }, singleLine = !multiline,
        shape = MaterialTheme.shapes.medium,
        colors = OutlinedTextFieldDefaults.colors(
            focusedContainerColor = MaterialTheme.colorScheme.surface,
            unfocusedContainerColor = MaterialTheme.colorScheme.surface,
            unfocusedBorderColor = MaterialTheme.colorScheme.outlineVariant
        ),
        isError = error.isNotEmpty(), supportingText = if (error.isNotEmpty()) {{ Text(error) }} else null,
        keyboardOptions = KeyboardOptions(keyboardType = type),
        visualTransformation = if (type == KeyboardType.Password) PasswordVisualTransformation() else VisualTransformation.None)
}

@Composable
internal fun ChooseTarget(rows: List<JSONObject>, selected: JSONObject, select: (String) -> Unit) {
    var expanded by remember { mutableStateOf(false) }
    Box {
        OutlinedButton({ expanded = true }, Modifier.fillMaxWidth()) { Text(publicCopy(selected.text("name")) + " ▾") }
        DropdownMenu(expanded, { expanded = false }) {
            rows.forEach { item -> DropdownMenuItem({ Text(publicCopy(item.text("name"))) }, {
                select(item.text("budgetItemId")); expanded = false
            }) }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun MoneyScreen(gateway: Gateway, id: String, next: (String) -> Unit) {
    var selected by rememberSaveable { mutableStateOf("") }
    var amount by rememberSaveable { mutableStateOf("") }
    var publicName by rememberSaveable { mutableStateOf(false) }
    var request by rememberSaveable { mutableStateOf(UUID.randomUUID().toString()) }
    val state = formState()
    Screen {
        EditorialBanner("Chọn khoản muốn hỗ trợ", "")
        Load(id, fetch = { gateway.get("/api/donations/campaigns/$id/summary") as JSONObject }) { summary, _ ->
            val rows = summary.rows("targets").filter { it.amount("remainingAmount") > 0 && !it.optBoolean("isComplete") }
            val target = rows.find { it.text("budgetItemId") == selected } ?: rows.firstOrNull()
            if (target == null || summary.text("moneyAvailability") != "OPEN" ||
                summary.optBoolean("operationalWritesClosed") || summary.optBoolean("isClosed")) {
                Text("Chiến dịch hiện không tiếp nhận quyên góp tiền.")
            }
            else {
                ChooseTarget(rows, target) { selected = it; request = UUID.randomUUID().toString() }
                val remaining = target.amount("remainingAmount")
                val value = amount.toLongOrNull()
                AidLabel(copy("Còn cần ") + currency(remaining), warm = true)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf(100_000L, 200_000L, 500_000L).filter { it <= remaining }.forEach { preset ->
                        FilterChip(selected = value == preset, onClick = {
                            amount = preset.toString()
                            request = UUID.randomUUID().toString()
                        }, enabled = !state.busy, label = { Text(currency(preset)) })
                    }
                }
                Field("Số tiền (VNĐ)", amount, { amount = it.filter(Char::isDigit).take(16); request = UUID.randomUUID().toString() }, KeyboardType.Number)
                Check("Công khai tên người quyên góp", publicName) { publicName = it; request = UUID.randomUUID().toString() }
                Feedback(state)
                Primary("Tiếp tục thanh toán", !state.busy && value != null &&
                    value in 1..1_000_000_000_000_000L && value <= remaining) {
                    state.run {
                        val row = gateway.post("/api/donations", json("campaignId" to id, "budgetItemId" to target.text("budgetItemId"),
                            "amount" to value, "publishDonorName" to publicName, "requestId" to request)) as JSONObject
                        val donationId = row.getString("id")
                        request = UUID.randomUUID().toString()
                        next(donationId)
                    }
                }
            }
        }
    }
}

@Composable
internal fun Check(label: String, checked: Boolean, change: (Boolean) -> Unit) {
    Row(verticalAlignment = androidx.compose.ui.Alignment.CenterVertically) {
        Checkbox(checked, change)
        Text(label, modifier = Modifier.weight(1f))
    }
}

@Composable
internal fun InKindScreen(gateway: Gateway, id: String, open: (String) -> Unit) {
    var selected by rememberSaveable { mutableStateOf("") }
    var quantity by rememberSaveable { mutableStateOf("") }
    var date by rememberSaveable { mutableStateOf("") }
    var time by rememberSaveable { mutableStateOf("") }
    var receipt by rememberSaveable { mutableStateOf("") }
    val context = localizedContext()
    val state = formState()
    Screen {
        if (receipt.isNotEmpty()) {
            Section("Đã đặt lịch giao hiện vật", copy("Mã lịch hẹn: {0}", receipt))
            Primary("Xem mã QR lịch hẹn") { open(receipt) }
        } else Load(id, fetch = {
            (gateway.get("/api/donations/campaigns/$id/summary") as JSONObject) to
                gateway.optional("/api/donations/campaigns/$id/in-kind/point")
        }) { (summary, point), _ ->
            val rows = summary.rows("inKindTargets").filter { it.amount("availableToSchedule") >= 1 && !it.optBoolean("isComplete") }
            val target = rows.find { it.text("budgetItemId") == selected } ?: rows.firstOrNull()
            if (point == null || target == null || summary.optBoolean("operationalWritesClosed") || summary.optBoolean("isClosed")) {
                Section("Chưa nhận hiện vật")
            } else {
                Section("Điểm tiếp nhận", point.text("address"))
                Text(point.text("receivingHours"))
                if (point.text("contact").isNotBlank()) Text(point.text("contact"))
                ChooseTarget(rows, target) { selected = it }
                val availableQuantity = target.text("availableToSchedule").toBigDecimalOrNull()
                    ?.stripTrailingZeros()?.toPlainString() ?: target.text("availableToSchedule")
                Text(copy("Có thể đăng ký tối đa ") + availableQuantity + " " + copy(target.text("unit")))
                Field("Số lượng", quantity, { quantity = it.filter { c -> c.isDigit() || c == '.' || c == ',' }.take(12) }, KeyboardType.Decimal)
                OutlinedButton({
                    val now = Calendar.getInstance()
                    DatePickerDialog(context, { _, y, m, d -> date = String.format(Locale.ROOT, "%04d-%02d-%02d", y, m+1, d) },
                        now.get(Calendar.YEAR), now.get(Calendar.MONTH), now.get(Calendar.DAY_OF_MONTH)).apply {
                        datePicker.minDate = System.currentTimeMillis()
                    }.show()
                }, Modifier.fillMaxWidth()) { Text(date.ifEmpty { "Chọn ngày giao" }) }
                OutlinedButton({
                    TimePickerDialog(context, { _, h, m -> time = String.format(Locale.ROOT, "%02d:%02d", h, m) }, 8, 0, true).show()
                }, Modifier.fillMaxWidth()) { Text(time.ifEmpty { "Chọn giờ giao" }) }
                val value = quantity.replace(',', '.').toBigDecimalOrNull()
                Feedback(state)
                Primary("Đặt lịch giao hiện vật", !state.busy && date.isNotEmpty() && time.isNotEmpty() && value != null &&
                    value >= java.math.BigDecimal.ONE && value.toDouble() <= target.amount("availableToSchedule") && value.stripTrailingZeros().scale() <= 2) {
                    state.run {
                        val timezone = point.text("timezone").ifEmpty { "Asia/Ho_Chi_Minh" }
                        val parser = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.ROOT).apply { timeZone = TimeZone.getTimeZone(timezone); isLenient = false }
                        val scheduled = checkNotNull(parser.parse("$date $time"))
                        require(scheduled.time > System.currentTimeMillis()) { "Chọn thời gian giao trong tương lai." }
                        val output = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.ROOT).apply { timeZone = parser.timeZone }
                        val row = gateway.post("/api/donations/in-kind/appointments", json("campaignId" to id,
                            "budgetItemId" to target.text("budgetItemId"), "pointId" to point.text("id"),
                            "scheduledAt" to output.format(scheduled), "quantity" to value)) as JSONObject
                        receipt = row.getString("id")
                    }
                }
            }
        }
    }
}

internal suspend fun compressPhoto(context: Context, uri: Uri): ByteArray = withContext(Dispatchers.IO) {
    val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
    require(options.outWidth > 0 && options.outHeight > 0) { "Không đọc được ảnh." }
    options.inJustDecodeBounds = false
    options.inSampleSize = 1
    while (maxOf(options.outWidth, options.outHeight) / options.inSampleSize > 1600) options.inSampleSize *= 2
    val bitmap = context.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, options) }
    requireNotNull(bitmap) { "Không đọc được ảnh." }
    try { encodePhoto(bitmap) } finally { bitmap.recycle() }
}

internal fun encodePhoto(bitmap: Bitmap): ByteArray = ByteArrayOutputStream().use {
    check(bitmap.compress(Bitmap.CompressFormat.JPEG, 85, it))
    it.toByteArray()
}

@Composable
internal fun PickImage(onImage: (Uri) -> Unit, enabled: Boolean = true) {
    val picker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri -> uri?.let(onImage) }
    OutlinedButton({ picker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) }, enabled = enabled) {
        Text("Chọn ảnh")
    }
}
