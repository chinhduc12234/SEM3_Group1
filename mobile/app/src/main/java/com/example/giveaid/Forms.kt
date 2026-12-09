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
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale
import java.util.TimeZone
import java.util.UUID

@Composable
internal fun Field(label: String, value: String, change: (String) -> Unit, type: KeyboardType = KeyboardType.Text, multiline: Boolean = false) {
    OutlinedTextField(value, change, modifier = Modifier.fillMaxWidth(), label = { Text(label) }, singleLine = !multiline,
        shape = MaterialTheme.shapes.medium,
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

@Composable
internal fun MoneyScreen(gateway: Gateway, id: String, next: (String) -> Unit) {
    var selected by rememberSaveable { mutableStateOf("") }
    var amount by rememberSaveable { mutableStateOf("") }
    var publicName by rememberSaveable { mutableStateOf(false) }
    var request by rememberSaveable { mutableStateOf(UUID.randomUUID().toString()) }
    val state = formState()
    Screen {
        Section("Chọn khoản muốn hỗ trợ", "Đây là giao dịch mô phỏng. Không nhập thông tin ngân hàng thật.")
        Load(id, fetch = { gateway.get("/api/donations/campaigns/$id/summary") as JSONObject }) { summary, _ ->
            val rows = summary.rows("targets").filter { it.amount("remainingAmount") > 0 && !it.optBoolean("isComplete") }
            val target = rows.find { it.text("budgetItemId") == selected } ?: rows.firstOrNull()
            if (target == null || summary.text("moneyAvailability") != "OPEN") Text("Chiến dịch hiện không tiếp nhận quyên góp tiền.")
            else {
                ChooseTarget(rows, target) { selected = it; request = UUID.randomUUID().toString() }
                val remaining = target.amount("remainingAmount")
                val value = amount.toLongOrNull()
                Text(copy("Còn cần ") + currency(remaining))
                Field("Số tiền (VNĐ)", amount, { amount = it.filter(Char::isDigit).take(16); request = UUID.randomUUID().toString() }, KeyboardType.Number)
                Check("Công khai tên người quyên góp", publicName) { publicName = it; request = UUID.randomUUID().toString() }
                Feedback(state)
                Primary("Tiếp tục thanh toán mô phỏng", !state.busy && value != null && value > 0 && value <= remaining) {
                    state.run {
                        val row = gateway.post("/api/donations", json("campaignId" to id, "budgetItemId" to target.text("budgetItemId"),
                            "amount" to value, "publishDonorName" to publicName, "requestId" to request)) as JSONObject
                        next(row.getString("id"))
                    }
                }
            }
        }
    }
}

@Composable
internal fun PaymentScreen(gateway: Gateway, id: String) {
    var payer by remember { mutableStateOf("") }
    var otp by remember { mutableStateOf("") }
    var testOtp by remember { mutableStateOf("") }
    var issued by rememberSaveable { mutableStateOf(false) }
    val state = formState()
    Screen {
        Load(id, fetch = { gateway.get("/api/donations/$id") as JSONObject }) { payment, reload ->
            Section(payment.text("campaignTitle"), payment.text("targetName"))
            Text(currency(payment.amount("amount")) + " · " + copy(statusLabel(payment.text("status"))))
            Text(copy("Mã giao dịch: ") + payment.text("reference"))
            if (payment.text("status") in listOf("PENDING", "OTP_PENDING")) {
                Text("Chỉ dùng số tài khoản giả lập. Giao dịch này không chuyển tiền thật.")
                Field("Số tài khoản mô phỏng", payer, { payer = it.filter(Char::isDigit).take(20) }, KeyboardType.Number)
                OutlinedButton({
                    state.run("Đã tạo mã xác thực.") {
                        val row = gateway.post("/api/donations/$id/sandbox/otp", json("payerAccountNumber" to payer)) as JSONObject
                        testOtp = row.text("testOtp")
                        issued = true
                    }
                }, enabled = !state.busy && payer.length >= 6) { Text(if (issued) "Tạo lại mã OTP" else "Tạo mã OTP") }
                if (issued || payment.text("status") == "OTP_PENDING") {
                    if (testOtp.isNotEmpty()) Text(copy("Mã thử nghiệm: {0}", testOtp))
                    Field("Mã OTP", otp, { otp = it.filter(Char::isDigit).take(6) }, KeyboardType.Number)
                    Primary("Xác nhận quyên góp mô phỏng", !state.busy && otp.length == 6) {
                        state.run("Đã xác nhận khoản quyên góp.") {
                            gateway.post("/api/donations/$id/sandbox/confirm", json("otp" to otp))
                            payer = ""; otp = ""; testOtp = ""; reload()
                        }
                    }
                }
            }
            Feedback(state)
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
                Text(copy("Có thể đăng ký tối đa ") + target.text("availableToSchedule") + " " + copy(target.text("unit")))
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

private val phonePattern = Regex("""^\+?[0-9 ()-]{8,30}$""")

@Composable
internal fun VolunteerScreen(gateway: Gateway, id: String, user: JSONObject) {
    var phone by rememberSaveable { mutableStateOf("") }
    var skills by rememberSaveable { mutableStateOf("") }
    var motivation by rememberSaveable { mutableStateOf("") }
    var contact by rememberSaveable { mutableStateOf("") }
    var contactPhone by rememberSaveable { mutableStateOf("") }
    var occupation by rememberSaveable { mutableStateOf("") }
    var experience by rememberSaveable { mutableStateOf("") }
    var health by rememberSaveable { mutableStateOf("") }
    var allDays by rememberSaveable { mutableStateOf(true) }
    var days by rememberSaveable { mutableStateOf(arrayListOf<String>()) }
    var agreed by rememberSaveable { mutableStateOf(false) }
    var submitted by rememberSaveable { mutableStateOf("") }
    val state = formState()
    Screen {
        if (submitted.isNotEmpty()) Section("Đã gửi đăng ký", "Theo dõi phản hồi trong mục Hoạt động.")
        else Load(id, fetch = {
            (gateway.get("/api/campaigns/$id/volunteer-openings") as JSONObject) to
                (gateway.get("/api/volunteers/campaigns/$id/availability") as JSONObject)
        }) { (opening, availability), _ ->
            Section(publicCopy(opening.text("campaignTitle")))
            if (!opening.optBoolean("registrationOpen") || opening.optBoolean("operationalWritesClosed") ||
                availability.rows("groups").none { it.optBoolean("canRegister") }) Text("Chiến dịch hiện không còn suất đăng ký.")
            else {
                val availableDays = opening.rows("days").map { it.text("date") }.filter(String::isNotBlank).distinct().sorted()
                Text(user.text("fullName") + " · " + user.text("email"))
                Field("Số điện thoại", phone, { phone = it.take(30) }, KeyboardType.Phone)
                Field("Nghề nghiệp (không bắt buộc)", occupation, { occupation = it.take(200) })
                Field("Kỹ năng", skills, { skills = it.take(2000) }, multiline = true)
                Field("Kinh nghiệm (không bắt buộc)", experience, { experience = it.take(3000) }, multiline = true)
                Field("Lưu ý sức khỏe (không bắt buộc)", health, { health = it.take(1000) }, multiline = true)
                Field("Lý do tham gia", motivation, { motivation = it.take(3000) }, multiline = true)
                Field("Người liên hệ khẩn cấp", contact, { contact = it.take(200) })
                Field("Số điện thoại liên hệ khẩn cấp", contactPhone, { contactPhone = it.take(30) }, KeyboardType.Phone)
                if (availableDays.isNotEmpty()) {
                    Check("Tôi có thể tham gia tất cả các ngày", allDays) { allDays = it }
                    if (!allDays) availableDays.forEach { date -> Check(date, date in days) { selected ->
                        days = ArrayList(if (selected) days + date else days - date)
                    } }
                }
                Check("Tôi đồng ý cho ban tổ chức sử dụng thông tin trên để xét đăng ký và liên hệ về hoạt động.", agreed) { agreed = it }
                Feedback(state)
                Primary("Gửi đăng ký", !state.busy && agreed && phonePattern.matches(phone) &&
                    (contactPhone.isEmpty() || phonePattern.matches(contactPhone)) && (allDays || availableDays.isEmpty() || days.isNotEmpty())) {
                    state.run {
                        val row = gateway.post("/api/volunteers/registrations", json("campaignId" to id, "autoAssign" to true,
                            "groupIds" to JSONArray(), "availableDates" to days.takeIf { !allDays && it.isNotEmpty() }?.let { JSONArray(it) },
                            "fullName" to user.text("fullName"), "email" to user.text("email"),
                            "phoneNumber" to phone, "skills" to skills, "motivation" to motivation,
                            "occupation" to occupation, "experience" to experience, "healthNote" to health,
                            "emergencyContactName" to contact.takeIf(String::isNotBlank),
                            "emergencyContactPhone" to contactPhone.takeIf(String::isNotBlank), "agreedToTerms" to agreed)) as JSONObject
                        submitted = row.getString("id")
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
