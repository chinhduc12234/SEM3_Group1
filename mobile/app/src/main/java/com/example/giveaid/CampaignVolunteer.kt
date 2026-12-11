package com.example.giveaid

import android.app.DatePickerDialog
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

@Composable
internal fun CampaignVolunteerCard(
    gateway: Gateway, id: String, revision: Int, signedIn: Boolean, completed: Boolean, open: () -> Unit
) {
    val availability = rememberServerData(gateway, id, revision, completed) {
        if (completed) null else gateway.optional("/api/volunteers/campaigns/$id/availability")
    }
    val result = availability.result
    val isOpen = result?.getOrNull()?.rows("groups")?.any { it.optBoolean("canRegister") } == true
    val isClosed = completed || (result?.isSuccess == true && !isOpen)
    val colors = MaterialTheme.colorScheme
    Card(
        Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large,
        colors = CardDefaults.cardColors(containerColor = colors.primaryContainer, contentColor = colors.onPrimaryContainer)
    ) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Surface(Modifier.size(42.dp), shape = CircleShape, color = colors.surface, contentColor = colors.primary) {
                    Box(contentAlignment = Alignment.Center) { TabIcon(5) }
                }
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text("Tình nguyện cùng chiến dịch", Modifier.semantics { heading() },
                        style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Text(when {
                        isOpen -> "Chọn ngày phù hợp và gửi hồ sơ."
                        isClosed -> "Chiến dịch đã đóng đăng ký tình nguyện."
                        result?.isFailure == true -> "Chưa tải được tình trạng tuyển."
                        else -> "Đang kiểm tra tình trạng tuyển…"
                    }, style = MaterialTheme.typography.bodySmall)
                }
            }
            when {
                isOpen -> Primary("Đăng ký tình nguyện", action = open)
                isClosed || result?.isFailure == true -> OutlinedButton(open, Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                    Text(if (isClosed && !signedIn) "Xem nhóm tình nguyện" else "Xem thông tin tình nguyện")
                }
                else -> LinearProgressIndicator(Modifier.fillMaxWidth())
            }
        }
    }
}

private val volunteerPhone = Regex("""^\+?[0-9 ()-]{8,30}$""")
private val availableDatesSaver = listSaver<List<String>, String>(save = { it }, restore = { it.toList() })

private suspend fun Gateway.volunteerApplication(id: String): JSONObject? =
    get("/api/volunteers/me/registrations?campaignId=$id").rows()
        .firstOrNull { it.text("status") != "WITHDRAWN" }

@Composable
internal fun VolunteerScreen(
    gateway: Gateway, id: String, user: JSONObject?, login: () -> Unit, history: () -> Unit
) {
    val data = rememberServerData(gateway, id, user?.text("id"), live = false) {
        coroutineScope {
            val opening = async { gateway.optional("/api/campaigns/$id/volunteer-openings") }
            val availability = async { gateway.optional("/api/volunteers/campaigns/$id/availability") }
            val existing = if (user == null) null else gateway.volunteerApplication(id)
            Triple(opening.await(), availability.await(), existing)
        }
    }
    var receipt by remember { mutableStateOf<JSONObject?>(null) }
    var justSubmitted by rememberSaveable { mutableStateOf(false) }
    var reviewing by rememberSaveable { mutableStateOf(false) }
    val form = formState()
    val formScroll = rememberScrollState()
    val reviewScroll = rememberScrollState()
    val receiptScroll = rememberScrollState()
    val scroll = when {
        receipt != null -> receiptScroll
        reviewing -> reviewScroll
        else -> formScroll
    }
    Screen(scroll) {
        ServerContent(data) { (opening, availability, existing), _ ->
            val title = publicCopy(opening?.text("campaignTitle").orEmpty())
            val application = receipt ?: existing
            val isOpen = opening?.optBoolean("registrationOpen") == true &&
                !opening.optBoolean("operationalWritesClosed") &&
                availability?.rows("groups")?.any { it.optBoolean("canRegister") } == true
            when {
                application != null -> {
                    EditorialBanner(if (justSubmitted) "Đã gửi đăng ký" else "Hồ sơ tình nguyện của bạn", title)
                    Section(statusLabel(application.text("status")),
                        application.text("note").ifBlank { "Theo dõi phản hồi trong mục Hoạt động." })
                    Primary("Xem hồ sơ trong Hoạt động", action = history)
                }
                !isOpen || user == null -> {
                    EditorialBanner(if (isOpen) "Tham gia tình nguyện" else "Đã đóng đăng ký tình nguyện", title)
                    if (isOpen) {
                        Text("Đăng nhập hoặc tạo tài khoản để gửi hồ sơ và theo dõi kết quả xếp nhóm.")
                        Primary("Đăng nhập để tiếp tục", action = login)
                    } else {
                        Text("Chiến dịch hiện không tiếp nhận hồ sơ tình nguyện mới.")
                        if (user == null) OutlinedButton(login, Modifier.fillMaxWidth()) { Text("Đăng nhập để xem hồ sơ") }
                    }
                    if (opening != null && availability != null) VolunteerGroups(opening, availability, expandedInitially = true)
                }
                else -> VolunteerApplicationForm(
                    opening, availability, user, id, gateway, title, reviewing, form,
                    changeStep = { form.clearFeedback(); reviewing = it },
                    onSubmitted = { row, sent -> receipt = row; justSubmitted = sent }
                )
            }
        }
    }
}

@Composable
private fun VolunteerApplicationForm(
    opening: JSONObject, availability: JSONObject, user: JSONObject, id: String, gateway: Gateway,
    title: String, reviewing: Boolean, form: FormState, changeStep: (Boolean) -> Unit,
    onSubmitted: (JSONObject, Boolean) -> Unit
) {
    var phone by rememberSaveable { mutableStateOf("") }
    var birth by rememberSaveable { mutableStateOf("") }
    var occupation by rememberSaveable { mutableStateOf("") }
    var healthNote by rememberSaveable { mutableStateOf("") }
    var skills by rememberSaveable { mutableStateOf("") }
    var experience by rememberSaveable { mutableStateOf("") }
    var motivation by rememberSaveable { mutableStateOf("") }
    var emergencyName by rememberSaveable { mutableStateOf("") }
    var emergencyPhone by rememberSaveable { mutableStateOf("") }
    var allDays by rememberSaveable { mutableStateOf(true) }
    var selected by rememberSaveable(stateSaver = availableDatesSaver) { mutableStateOf(emptyList<String>()) }
    var agreed by rememberSaveable { mutableStateOf(false) }
    var extrasOpen by rememberSaveable { mutableStateOf(false) }
    var showErrors by rememberSaveable { mutableStateOf(false) }

    val days = opening.rows("days").filter { it.text("date").isNotBlank() }.distinctBy { it.text("date") }
    val dates = days.map { it.text("date") }
    val chosenDays = dates.filter { it in selected }
    val canAttendAll = allDays || dates.size <= 1
    val fullName = user.text("fullName")
    val email = user.text("email")
    val validPhone = volunteerPhone.matches(phone.trim())
    val validEmergency = emergencyPhone.isBlank() || volunteerPhone.matches(emergencyPhone.trim())
    val validDates = canAttendAll || chosenDays.isNotEmpty()
    val phoneHint = "Nhập số theo dạng 0912 345 678 hoặc +84912345678."
    val extras = listOf(
        "Nghề nghiệp" to occupation, "Kỹ năng" to skills, "Kinh nghiệm" to experience,
        "Lý do tham gia" to motivation, "Lưu ý sức khỏe (không bắt buộc)" to healthNote,
        "Người liên hệ khẩn cấp" to emergencyName,
        "Số điện thoại liên hệ khẩn cấp" to emergencyPhone
    )

    EditorialBanner(if (reviewing) "Xem lại hồ sơ" else "Tham gia tình nguyện", title)
    Text(if (reviewing) "Bước 2/2 · Kiểm tra và gửi" else "Bước 1/2 · Thông tin và lịch rảnh",
        color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold,
        style = MaterialTheme.typography.labelLarge)
    LinearProgressIndicator({ if (reviewing) 1f else .5f }, Modifier.fillMaxWidth())

    if (reviewing) {
        VolunteerFormCard("Thông tin liên hệ") {
            ReviewLine("Họ và tên", fullName)
            ReviewLine("Email", email)
            ReviewLine("Số điện thoại", phone.trim())
            ReviewLine("Ngày sinh", birth.takeIf(String::isNotBlank)?.let { volunteerDate(it) } ?: copy("Chưa cung cấp"))
        }
        VolunteerFormCard("Ngày có thể tham gia") {
            if (canAttendAll) Text("Tất cả các ngày")
            else chosenDays.forEach { Text(volunteerDate(it)) }
        }
        if (extras.any { it.second.isNotBlank() }) VolunteerFormCard("Thông tin bổ sung") {
            extras.filter { it.second.isNotBlank() }.forEach { (label, value) -> ReviewLine(label, value.trim()) }
        }
        Text("Ban tổ chức sẽ nhận hồ sơ và xếp nhóm theo ngày bạn có thể tham gia.",
            style = MaterialTheme.typography.bodyMedium)
        Feedback(form)
        Primary(if (form.busy) "Đang gửi hồ sơ…" else "Gửi đăng ký",
            enabled = !form.busy && validPhone && validEmergency && validDates && agreed) {
            form.run {
                val payload = json(
                    "campaignId" to id, "autoAssign" to true, "groupIds" to JSONArray(),
                    "availableDates" to if (canAttendAll) null else JSONArray(chosenDays),
                    "fullName" to fullName, "email" to email, "phoneNumber" to phone.trim(),
                    "dateOfBirth" to birth.ifBlank { null }, "occupation" to occupation.trim(),
                    "skills" to skills.trim(), "experience" to experience.trim(), "motivation" to motivation.trim(),
                    "healthNote" to healthNote.trim(),
                    "emergencyContactName" to emergencyName.trim(),
                    "emergencyContactPhone" to emergencyPhone.trim().ifBlank { null },
                    "agreedToTerms" to agreed
                )
                try {
                    onSubmitted(gateway.post("/api/volunteers/registrations", payload) as JSONObject, true)
                } catch (failure: GatewayError) {
                    if (failure.status != 409) throw failure
                    val existing = gateway.volunteerApplication(id) ?: throw failure
                    onSubmitted(existing, false)
                }
            }
        }
        OutlinedButton({ changeStep(false) }, Modifier.fillMaxWidth().heightIn(min = 48.dp), enabled = !form.busy) {
            Text("Sửa hồ sơ")
        }
    } else {
        VolunteerFormCard("Thông tin liên hệ") {
            ReviewLine("Họ và tên", fullName)
            ReviewLine("Email", email)
            Field("Số điện thoại *", phone, { phone = it.take(30) }, KeyboardType.Phone,
                error = if (showErrors && !validPhone) phoneHint else "")
            VolunteerBirthDate(birth) { birth = it }
        }
        if (days.isNotEmpty()) VolunteerFormCard("Ngày có thể tham gia") {
            if (days.size == 1) {
                Text(volunteerDate(dates.single()) + " · " + publicCopy(days.single().text("title")))
            } else {
                VolunteerCheck("Tất cả các ngày", allDays) {
                    if (allDays) selected = dates
                    allDays = it
                }
                if (!allDays) days.forEach { day ->
                    val date = day.text("date")
                    val label = volunteerDate(date) + " · " + publicCopy(day.text("title"))
                    VolunteerCheck(label, date in selected) { checked ->
                        selected = if (checked) selected + date else selected - date
                    }
                }
                if (showErrors && !validDates) VolunteerError("Chọn ít nhất một ngày có thể tham gia.")
            }
        }
        VolunteerGroups(opening, availability)
        VolunteerFormCard("Thông tin bổ sung") {
            TextButton({ extrasOpen = !extrasOpen }) { Text(if (extrasOpen) "Thu gọn" else "Thêm thông tin (không bắt buộc)") }
            if (extrasOpen) {
                Field("Nghề nghiệp", occupation, { occupation = it.take(200) })
                Field("Kỹ năng", skills, { skills = it.take(2000) }, multiline = true)
                Field("Kinh nghiệm", experience, { experience = it.take(3000) }, multiline = true)
                Field("Lý do tham gia", motivation, { motivation = it.take(3000) }, multiline = true)
                Field("Lưu ý sức khỏe (không bắt buộc)", healthNote, { healthNote = it.take(1000) }, multiline = true)
                Field("Người liên hệ khẩn cấp", emergencyName, { emergencyName = it.take(200) })
                Field("Số điện thoại liên hệ khẩn cấp", emergencyPhone, { emergencyPhone = it.take(30) },
                    KeyboardType.Phone, error = if (showErrors && !validEmergency) phoneHint else "")
            }
        }
        VolunteerCheck("Tôi đồng ý cho ban tổ chức sử dụng thông tin trên để xét đăng ký và liên hệ về hoạt động.", agreed) { agreed = it }
        if (showErrors) when {
            !validPhone -> VolunteerError("Kiểm tra lại số điện thoại của bạn.")
            !validEmergency -> VolunteerError("Kiểm tra lại số điện thoại liên hệ khẩn cấp.")
            !validDates -> VolunteerError("Chọn ít nhất một ngày có thể tham gia.")
            !agreed -> VolunteerError("Bạn cần đồng ý với điều khoản ứng tuyển.")
        }
        Primary("Xem lại hồ sơ") {
            showErrors = true
            if (!validEmergency) extrasOpen = true
            if (validPhone && validEmergency && validDates && agreed) changeStep(true)
        }
    }
}

@Composable
private fun VolunteerFormCard(title: String, content: @Composable ColumnScope.() -> Unit) {
    Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large,
        color = MaterialTheme.colorScheme.surfaceContainerLow) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            content()
        }
    }
}

@Composable
private fun ReviewLine(label: String, value: String) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        androidx.compose.material3.Text(value, style = MaterialTheme.typography.bodyLarge)
    }
}

@Composable
private fun VolunteerCheck(label: String, checked: Boolean, change: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(checked, role = Role.Checkbox, onValueChange = change),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
        Checkbox(checked, onCheckedChange = null, modifier = Modifier.padding(horizontal = 4.dp))
        Text(label, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
private fun VolunteerError(message: String) = Text(message, color = MaterialTheme.colorScheme.error,
    style = MaterialTheme.typography.bodyMedium)

@Composable
private fun VolunteerGroups(opening: JSONObject, availability: JSONObject, expandedInitially: Boolean = false) {
    val groups = opening.rows("groups")
    if (groups.isEmpty()) return
    var expanded by rememberSaveable { mutableStateOf(expandedInitially) }
    val counts = availability.rows("groups").associateBy { it.text("groupId") }
    VolunteerFormCard("Nhóm tình nguyện") {
        Text(copy("{0} hồ sơ đã gửi", availability.optInt("submittedCount")),
            style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
        if (counts.values.any { it.optBoolean("canRegister") })
            Text("Hệ thống tự xếp nhóm khi đủ điều kiện. Điều phối viên sẽ xem hồ sơ cần xác minh.",
                style = MaterialTheme.typography.bodyMedium)
        if (expanded) groups.forEach { group ->
            HorizontalDivider()
            val count = counts[group.text("id")]
            val assigned = count?.optInt("assigned") ?: 0
            val target = group.optInt("target")
            Text(publicCopy(group.text("name")), fontWeight = FontWeight.SemiBold)
            if (group.text("notes").isNotBlank()) Text(publicCopy(group.text("notes")), style = MaterialTheme.typography.bodyMedium)
            if (target > 0 && count != null) {
                LinearProgressIndicator({ (assigned.toFloat() / target).coerceIn(0f, 1f) }, Modifier.fillMaxWidth())
                val status = when {
                    assigned >= target -> "Đã đủ chỗ"
                    count.optBoolean("canRegister") -> "Còn chỗ"
                    else -> "Đã đóng"
                }
                Text(copy("{0}/{1} đã được xếp nhóm", assigned, target) + " · " + copy(status),
                    style = MaterialTheme.typography.bodySmall)
            }
        }
        TextButton({ expanded = !expanded }) { Text(if (expanded) "Thu gọn" else "Xem các nhóm") }
    }
}

@Composable
private fun VolunteerBirthDate(value: String, update: (String) -> Unit) {
    val context = localizedContext()
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            OutlinedButton({
                val today = Calendar.getInstance()
                val initial = Calendar.getInstance().apply {
                    time = parseVolunteerDate(value) ?: time
                    if (value.isBlank()) add(Calendar.YEAR, -18)
                }
                DatePickerDialog(context, { _, year, month, day ->
                    update(String.format(Locale.ROOT, "%04d-%02d-%02d", year, month + 1, day))
                }, initial.get(Calendar.YEAR), initial.get(Calendar.MONTH), initial.get(Calendar.DAY_OF_MONTH)).apply {
                    datePicker.maxDate = today.timeInMillis
                }.show()
            }, Modifier.weight(1f).heightIn(min = 48.dp)) {
                Text(if (value.isBlank()) "Chọn ngày sinh" else copy("Ngày sinh") + " · " + volunteerDate(value))
            }
            if (value.isNotBlank()) TextButton({ update("") }) { Text("Bỏ ngày sinh") }
        }
        Text("Có thể bỏ qua ngày sinh. Hồ sơ sẽ được điều phối viên xem xét.",
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

private fun parseVolunteerDate(value: String) = runCatching {
    SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).apply { isLenient = false }.parse(value)
}.getOrNull()

@Composable
private fun volunteerDate(value: String): String {
    val locale = Locale.forLanguageTag(if (LocalLanguage.current.locale == "en") "en-US" else "vi-VN")
    return parseVolunteerDate(value)?.let { java.text.DateFormat.getDateInstance(java.text.DateFormat.MEDIUM, locale).format(it) }
        ?: value
}
