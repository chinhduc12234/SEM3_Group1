package com.example.giveaid

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import org.json.JSONObject

internal fun statusLabel(status: String) = when (status) {
    "PENDING" -> "Đang chờ"
    "OTP_PENDING" -> "Chờ xác thực"
    "CONFIRMED" -> "Đã xác nhận"
    "EXPIRED" -> "Đã hết hạn"
    "APPROVED" -> "Đã duyệt"
    "SUBMITTED" -> "Đã tiếp nhận hồ sơ"
    "UNDER_REVIEW" -> "Đang xét duyệt"
    "WAITLIST", "WAITLISTED" -> "Danh sách chờ"
    "REJECTED" -> "Không được duyệt"
    "WITHDRAWN" -> "Đã rút đăng ký"
    "IN_PROGRESS" -> "Đang thực hiện"
    "EXCEPTION_PENDING" -> "Chờ xử lý phát sinh"
    "COMPLETED" -> "Đã hoàn thành"
    "CANCELLED" -> "Đã hủy"
    "SCHEDULED" -> "Đã đặt lịch"
    "PARTIAL_RECEIVED" -> "Đã nhận một phần"
    "RECEIVED" -> "Đã tiếp nhận"
    else -> "Xem chi tiết để theo dõi"
}

@Composable
internal fun HistoryScreen(gateway: Gateway, open: (String) -> Unit, initialTab: Int = 0) {
    val labels = listOf("Tham gia", "Tiền", "Hiện vật")
    val paths = listOf("/api/volunteers/me/registrations", "/api/donations/me", "/api/donations/in-kind/me")
    var tab by rememberSaveable { mutableIntStateOf(initialTab) }
    var page by rememberSaveable { mutableIntStateOf(1) }
    var pending by rememberSaveable { mutableStateOf("") }
    val state = formState()
    Screen {
        EditorialBanner("Lịch sử của bạn", "")
        SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
            labels.forEachIndexed { index, label ->
                SegmentedButton(tab == index, { tab = index; page = 1 }, SegmentedButtonDefaults.itemShape(index, labels.size)) { Text(label) }
            }
        }
        if (tab == 0) VolunteerTasks(gateway, open)
        Feedback(state)
        Load(tab, page, live = true, fetch = { gateway.get(paths[tab] + "?page=$page").rows() }) { rows, reload ->
            if (rows.isEmpty()) AidEmpty("Chưa có dữ liệu ở trang này.")
            rows.forEach { row ->
                val id = row.text("id")
                val campaign = row.text("campaignId")
                val status = row.text("status")
                val title = row.text("campaignTitle").ifEmpty { row.text("targetName") }
                AidPanel {
                        if (title.isNotEmpty()) Text(title, style = MaterialTheme.typography.titleMedium)
                        else if (campaign.isNotEmpty()) Load(campaign, fetch = { gateway.optional("/api/campaigns/$campaign") }) { data, _ ->
                            Text(data?.text("title") ?: "Chiến dịch tình nguyện", style = MaterialTheme.typography.titleMedium)
                        }
                        AidLabel(statusLabel(status), warm = status in setOf("PENDING", "OTP_PENDING", "WAITLIST", "WAITLISTED"))
                        if (tab == 1) Text(currency(row.amount("amount")) + " · " + row.text("reference"))
                        if (tab == 2) {
                            Text(row.text("quantity") + " " + copy(row.text("unit")))
                            if (row.text("scheduledAt").isNotBlank()) Text(copy("Lịch hẹn ") + row.text("scheduledAt").replace("T", " "))
                            Text(copy("Mã lịch hẹn {0}", id), style = MaterialTheme.typography.bodySmall)
                            TextButton({ open("appointment|$id") }) { Text("Xem lịch giao") }
                        }
                        if (tab == 1 && status in listOf("PENDING", "OTP_PENDING"))
                            TextButton({ open("payment|$id") }) { Text("Xem mã QR thanh toán") }
                        if (tab == 1 && status == "CONFIRMED")
                            TextButton({ open("payment|$id") }) { Text("Xem biên nhận") }
                        if (tab == 0 && status in listOf("PENDING", "SUBMITTED", "UNDER_REVIEW", "WAITLIST", "WAITLISTED", "APPROVED"))
                            TextButton({ pending = id }, enabled = !state.busy) { Text("Rút đăng ký") }
                        if (tab == 0 && status == "APPROVED") row.rows("offers").filter {
                            it.text("status") in listOf("ACTIVE", "OFFERED", "PENDING") && it.isNull("confirmedAt")
                        }.forEach { offer ->
                            val offerId = offer.text("id")
                            Row {
                                listOf(true, false).forEach { accept ->
                                    TextButton({
                                        state.run("Đã gửi phản hồi.") {
                                            gateway.post("/api/volunteers/me/registrations/$id/offers/$offerId", json("accept" to accept))
                                            reload()
                                        }
                                    }, enabled = !state.busy) { Text(if (accept) "Nhận phân công" else "Từ chối") }
                                }
                            }
                        }
                        if (campaign.isNotEmpty()) TextButton({ open("campaign|$campaign") }) { Text("Xem chiến dịch") }
                }
            }
            if (pending.isNotEmpty()) AlertDialog(
                onDismissRequest = { pending = "" }, title = { Text("Rút đăng ký tình nguyện?") },
                text = { Text("Ban tổ chức sẽ nhận được thông tin bạn rút đăng ký.") },
                confirmButton = { TextButton({
                    val id = pending
                    pending = ""
                    state.run("Đã rút đăng ký.") { gateway.post("/api/volunteers/me/registrations/$id/withdraw"); reload() }
                }) { Text("Rút đăng ký") } },
                dismissButton = { TextButton({ pending = "" }) { Text("Giữ đăng ký") } }
            )
            Row {
                if (page > 1) TextButton({ page-- }) { Text("Trang trước") }
                if (rows.size >= 20) TextButton({ page++ }) { Text("Trang sau") }
            }
        }
    }
}

@Composable
internal fun InboxScreen(gateway: Gateway, open: (String) -> Unit, privateWork: Boolean = false) {
    val state = formState()
    var page by rememberSaveable { mutableIntStateOf(1) }
    var selected by rememberSaveable { mutableStateOf("") }
    Screen {
        Load(page, live = true, fetch = { gateway.get("/api/notifications?page=$page") as JSONObject }) { inbox, reload ->
            EditorialBanner("Thông báo", inbox.optInt("unreadCount").toString() + copy(" chưa đọc"))
            Feedback(state)
            if (inbox.optInt("unreadCount") > 0) TextButton({
                state.run { gateway.put("/api/notifications/read-all", json("through" to inbox.text("asOf"))); reload() }
            }, enabled = !state.busy) { Text("Đánh dấu tất cả đã đọc") }
            val items = inbox.rows("items")
            if (items.isEmpty()) AidEmpty("Bạn chưa có thông báo ở trang này.", icon = 3)
            items.forEach { row ->
                val unread = row.isNull("readAt")
                AidPanel(tinted = unread) {
                    if (unread) AidLabel("Chưa đọc")
                    Text(if (privateWork) workCopy(row.text("title")) else notificationCopy(row.text("title")), style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Text(if (privateWork) workCopy(row.text("message")) else notificationCopy(row.text("message")), maxLines = 2,
                        color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
                    TextButton({
                        selected = row.text("id")
                        if (unread) state.run { gateway.put("/api/notifications/$selected/read"); reload() }
                    }, enabled = !state.busy) { Text("Mở") }
                }
            }
            items.firstOrNull { it.text("id") == selected }?.let { row ->
                val campaign = if (privateWork) null else Regex("""^/chien-dich/([\da-fA-F-]{36})(?:[?#].*)?$""").matchEntire(row.text("url"))?.groupValues?.get(1)
                val pledge = if (privateWork) null else Regex("""^/account/payments\?pledge=([\da-fA-F-]{36})$""").matchEntire(row.text("url"))?.groupValues?.get(1)
                AlertDialog(onDismissRequest = { selected = "" }, title = { Text(if (privateWork) workCopy(row.text("title")) else notificationCopy(row.text("title"))) },
                    text = { Text(if (privateWork) workCopy(row.text("message")) else notificationCopy(row.text("message"))) }, confirmButton = {
                        TextButton({ selected = ""; if (pledge != null) open("appointment|$pledge") else if (campaign != null) open("campaign|$campaign") }) {
                            Text(if (pledge != null) "Xem lịch giao hiện vật" else if (campaign == null) "Đóng" else "Xem chiến dịch")
                        }
                    }, dismissButton = { if (campaign != null) TextButton({ selected = "" }) { Text("Đóng") } })
            }
            Row {
                if (page > 1) TextButton({ page-- }) { Text("Trang trước") }
                if (page * inbox.optInt("pageSize", 20) < inbox.optInt("totalCount")) TextButton({ page++ }) { Text("Trang sau") }
            }
        }
    }
}

@Composable
private fun notificationCopy(source: String): String {
    val locale = LocalLanguage.current.locale
    if (locale != "en") return source
    val received = Regex("""^Chiến dịch (.+?) đã ghi nhận thêm (.+?) (.+?) cho khoản (.+?); tổng đã nhận (.+?) (.+?)\.$""").matchEntire(source)
    if (received != null) {
        val campaign = publicCopy(received.groupValues[1])
        val unit = publicCopy(received.groupValues[3])
        val target = publicCopy(received.groupValues[4])
        val totalUnit = publicCopy(received.groupValues[6])
        return "$campaign received ${received.groupValues[2]} $unit for $target. Total received: ${received.groupValues[5]} $totalUnit."
    }
    val donation = Regex("""^Khoản ủng hộ ([\d.,]+) đ cho (.+?) trong chiến dịch (.+?) đã được ghi nhận\.$""")
        .matchEntire(source)
    if (donation != null) {
        val amount = donation.groupValues[1]
        val target = publicCopy(donation.groupValues[2])
        val campaign = publicCopy(donation.groupValues[3])
        return "Donation of $amount VND for $target in campaign $campaign has been recorded."
    }
    return publicCopy(source)
}

@Composable
internal fun ProfileScreen(model: AidModel, user: JSONObject, open: (String) -> Unit) {
    val state = formState()
    val gateway = model.gateway
    Screen {
        ProfileHeader(gateway, user) { open("profile|") }
        AidMenuItem("Hoạt động", 2) { open("history|") }
        Load(user.text("id"), live = true, fetch = { assignedCampaigns(gateway, user.text("id")) }) { campaigns, _ ->
            if (campaigns.isNotEmpty()) {
                AidMenuItem("Quản lý nhóm", 4,
                    detail = "Xem hoạt động của đội và gửi cập nhật cho ban tổ chức.") { open("team|") }
            }
        }
        AidMenuItem("Đổi mật khẩu", 4) { open("password|") }
        Feedback(state)
        TextButton({ state.run { model.signOut() } }, Modifier.fillMaxWidth(), enabled = !state.busy) {
            Text("Đăng xuất", color = MaterialTheme.colorScheme.error)
        }
    }
}

@Composable
private fun ProfileHeader(gateway: Gateway, user: JSONObject, edit: () -> Unit) {
    val avatarRevision = rememberResumeRevision()
    AidPanel(tinted = true) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Surface(Modifier.size(66.dp), shape = CircleShape, color = MaterialTheme.colorScheme.surface) {
                Box(Modifier.padding(3.dp).clip(CircleShape)) {
                    BrandMark(Modifier.matchParentSize())
                    RemotePhoto(gateway, "/api/auth/profile/avatar", copy("Ảnh đại diện"),
                        Modifier.matchParentSize(), avatarRevision.intValue)
                }
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                val name = user.text("fullName").ifBlank { user.text("email") }
                Text(name, style = MaterialTheme.typography.titleLarge)
                if (name != user.text("email")) Text(user.text("email"), style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        }
        Spacer(Modifier.height(4.dp))
        Primary("Chỉnh sửa thông tin cá nhân", action = edit)
    }
}

@Composable
internal fun EditProfile(model: AidModel) {
    val gateway = model.gateway
    val context = LocalContext.current
    val state = formState()
    val photoRevision = rememberResumeRevision()
    Screen {
        key(photoRevision.intValue) {
            RemotePhoto(gateway, "/api/auth/profile/avatar", "Ảnh đại diện", Modifier.size(88.dp).clip(CircleShape),
                photoRevision.intValue)
        }
        PickImage({ uri -> state.run("Đã lưu ảnh đại diện.") {
            gateway.photo("/api/auth/profile/avatar", "avatar", compressPhoto(context, uri), emptyMap(), "PUT")
            photoRevision.intValue++
        } }, !state.busy)
        Feedback(state)
        Load(fetch = { gateway.get("/api/auth/profile/details") as JSONObject }) { data, _ ->
            var name by rememberSaveable { mutableStateOf(data.text("fullName")) }
            var email by rememberSaveable { mutableStateOf(data.text("email")) }
            var phone by rememberSaveable { mutableStateOf(data.text("phoneNumber")) }
            var address by rememberSaveable { mutableStateOf(data.text("address")) }
            var birth by rememberSaveable { mutableStateOf(data.text("dateOfBirth")) }
            Field("Họ và tên", name, { name = it.take(200) })
            Field("Email", email, { email = it.take(256) }, KeyboardType.Email)
            Field("Số điện thoại", phone, { phone = it.take(25) }, KeyboardType.Phone)
            Field("Địa chỉ", address, { address = it.take(400) })
            Field("Ngày sinh (YYYY-MM-DD)", birth, { birth = it.take(10) })
            Primary("Lưu thông tin", !state.busy && name.trim().length >= 2 &&
                android.util.Patterns.EMAIL_ADDRESS.matcher(email.trim()).matches() &&
                (birth.isEmpty() || Regex("""\d{4}-\d{2}-\d{2}""").matches(birth))) {
                state.run("Đã lưu thông tin cá nhân.") {
                    gateway.put("/api/auth/profile/details", json("fullName" to name.trim(), "email" to email.trim(),
                        "phoneNumber" to phone, "address" to address, "dateOfBirth" to birth.takeIf(String::isNotBlank)))
                    model.refreshAccount()
                }
            }
        }
    }
}

@Composable
private fun rememberResumeRevision(): androidx.compose.runtime.MutableIntState {
    val revision = remember { mutableIntStateOf(0) }
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    DisposableEffect(lifecycle) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) revision.intValue++
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }
    return revision
}

@Composable
internal fun PasswordScreen(model: AidModel, done: () -> Unit) {
    var current by remember { mutableStateOf("") }
    var next by remember { mutableStateOf("") }
    var repeat by remember { mutableStateOf("") }
    val state = formState()
    Screen {
        Field("Mật khẩu hiện tại", current, { current = it.take(128) }, KeyboardType.Password)
        Field("Mật khẩu mới (ít nhất 12 ký tự)", next, { next = it.take(128) }, KeyboardType.Password)
        Field("Nhập lại mật khẩu mới", repeat, { repeat = it.take(128) }, KeyboardType.Password)
        Feedback(state)
        Primary("Đổi mật khẩu", !state.busy && current.isNotEmpty() && next.length >= 12 && next == repeat) {
            state.run {
                model.gateway.post("/api/auth/password", json("currentPassword" to current, "newPassword" to next))
                model.clearLocalSession()
                done()
            }
        }
    }
}
