package com.example.giveaid

import android.graphics.BitmapFactory
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import org.json.JSONObject
import java.net.URLEncoder
import java.text.NumberFormat
import java.util.Locale

@Composable
internal fun currency(number: Number): String {
    val english = LocalLanguage.current.locale == "en"
    return NumberFormat.getCurrencyInstance(Locale.forLanguageTag(if (english) "en-US" else "vi-VN")).apply {
        currency = java.util.Currency.getInstance("VND")
        maximumFractionDigits = 0
    }.format(number)
}
internal fun encoded(value: String) = URLEncoder.encode(value, "UTF-8")
internal fun JSONObject.amount(key: String) = optDouble(key, 0.0)

@Composable
internal fun RemotePhoto(gateway: Gateway, path: String, description: String, modifier: Modifier, revision: Any? = null) {
    val bitmap by produceState<android.graphics.Bitmap?>(null, gateway, path, revision) {
        value = null
        try {
            val bytes = gateway.bytes(path)
            value = withContext(Dispatchers.Default) { BitmapFactory.decodeByteArray(bytes, 0, bytes.size) }
        } catch (e: CancellationException) { throw e } catch (_: Exception) { }
    }
    bitmap?.let { Image(it.asImageBitmap(), description, modifier, contentScale = ContentScale.Crop) }
}

internal val campaignCauses = mapOf("CHILDREN" to "Trẻ em", "EDUCATION" to "Giáo dục", "HEALTH" to "Sức khỏe",
    "COMMUNITY" to "Cộng đồng", "ELDERLY" to "Người cao tuổi", "DISASTER_RELIEF" to "Thiên tai",
    "DISABLED" to "Người khuyết tật", "WOMEN" to "Phụ nữ", "YOUTH" to "Thanh niên", "ENVIRONMENT" to "Môi trường")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun CampaignFeed(gateway: Gateway, initialCause: String, support: Boolean = false,
    open: (String) -> Unit) {
    var search by rememberSaveable { mutableStateOf("") }
    var query by rememberSaveable { mutableStateOf("") }
    var cause by rememberSaveable(initialCause) { mutableStateOf(initialCause) }
    var page by rememberSaveable(initialCause) { mutableIntStateOf(1) }
    var onlyAccepting by rememberSaveable { mutableStateOf(false) }
    var onlyAcceptingVolunteers by rememberSaveable { mutableStateOf(false) }
    var filtersOpen by rememberSaveable { mutableStateOf(false) }
    val catalogData = rememberServerData(gateway) {
        gateway.get("/api/campaigns/catalogs/causes").rows()
            .filter { it.optBoolean("isActive") }
            .associate { it.text("code") to it.text("name") }
    }
    val catalog = catalogData.result?.getOrNull() ?: campaignCauses
    val listing = rememberServerData(gateway, query, cause, page, support, onlyAccepting, onlyAcceptingVolunteers) {
        val data = gateway.get("/api/campaigns?page=$page&search=${encoded(query)}&cause=${encoded(cause)}") as JSONObject
        val rows = data.rows("items")
        val cards = if (support) {
            val summaries = availableSupport(gateway, rows).toMap()
            val volunteering = if (onlyAcceptingVolunteers) availableVolunteering(gateway, rows) else emptySet()
            rows.mapNotNull { campaign ->
                val summary = summaries[campaign]
                val acceptsDonations = !onlyAccepting || summary != null
                val acceptsVolunteers = !onlyAcceptingVolunteers || campaign.text("id") in volunteering
                if (acceptsDonations && acceptsVolunteers) campaign to summary else null
            }
        } else rows.map { it to null }
        data to cards
    }
    LaunchedEffect(catalog, cause) {
        if (catalogData.result?.isSuccess == true && cause.isNotEmpty() && cause !in catalog) {
            cause = ""
            page = 1
        }
    }
    LaunchedEffect(search) {
        delay(300)
        if (query != search.trim()) { query = search.trim(); page = 1 }
    }
    val selected = catalog[initialCause]
    val filters = listOf("" to "Tất cả chủ đề") +
        listOfNotNull(selected?.let { initialCause to it }) + catalog.filterKeys { it != initialCause }.toList()
    PullToRefreshBox(isRefreshing = listing.refreshing || catalogData.refreshing, onRefresh = {
        listing.refresh()
        catalogData.refresh()
    }) {
        Screen {
            if (support) EditorialBanner("Góp sức cho cộng đồng", "Xem chiến dịch và chọn cách ủng hộ phù hợp.", warm = true)
            else EditorialBanner("Tìm chiến dịch phù hợp", "Tìm theo tên hoặc lọc theo chủ đề bạn quan tâm.")
            OutlinedTextField(search, { search = it.take(200) }, Modifier.fillMaxWidth(),
                label = { Text("Tìm chiến dịch") }, singleLine = true,
                trailingIcon = {
                    Box {
                        IconButton(onClick = { filtersOpen = true },
                            modifier = Modifier.semantics { contentDescription = "Mở bộ lọc chiến dịch" }) {
                            CampaignFilterIcon()
                        }
                        val selectedCount = (if (cause.isNotEmpty()) 1 else 0) +
                            (if (onlyAccepting) 1 else 0) + (if (onlyAcceptingVolunteers) 1 else 0)
                        if (selectedCount > 0) Badge(Modifier.align(Alignment.TopEnd)) { Text(selectedCount.toString()) }
                    }
                })
            ServerContent(listing) { (data, cards), _ ->
                if (cards.isEmpty()) {
                    if (support && onlyAccepting && onlyAcceptingVolunteers)
                        Section("Trang này chưa có chiến dịch nhận cả ủng hộ và tình nguyện", "Thử đổi bộ lọc hoặc chọn một hình thức đồng hành.")
                    else if (support && onlyAcceptingVolunteers)
                        Section("Trang này chưa có chiến dịch đang nhận tình nguyện viên", "Thử đổi bộ lọc hoặc xem trang tiếp theo nếu còn.")
                    else if (support && onlyAccepting)
                        Section("Trang này chưa có chiến dịch đang nhận ủng hộ", "Thử đổi bộ lọc hoặc xem trang tiếp theo nếu còn.")
                    else Section("Chưa có chiến dịch", "Thử đổi từ khóa hoặc chủ đề.")
                }
                cards.forEach { (campaign, donation) ->
                    key(campaign.text("id")) {
                        CampaignTile(gateway, campaign, catalog, open, donation, listing.revision)
                    }
                }
                val more = page * data.optInt("pageSize", 10) < data.optInt("totalCount")
                if (page > 1 || more) {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        OutlinedButton({ page-- }, enabled = page > 1) { Text("Trang trước") }
                        OutlinedButton({ page++ }, enabled = more) { Text("Trang sau") }
                    }
                }
            }
        }
    }

    if (filtersOpen) ModalBottomSheet(onDismissRequest = { filtersOpen = false }) {
        Column(Modifier.fillMaxWidth().heightIn(max = 640.dp).imePadding()) {
            Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp),
                verticalArrangement = Arrangement.spacedBy(16.dp)) {
                Text("Bộ lọc chiến dịch", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                if (support) {
                    Text("Hình thức đồng hành", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        FilterChip(onlyAccepting, { onlyAccepting = !onlyAccepting; page = 1 },
                            label = { Text("Đang nhận ủng hộ") })
                        FilterChip(onlyAcceptingVolunteers,
                            { onlyAcceptingVolunteers = !onlyAcceptingVolunteers; page = 1 },
                            label = { Text("Đang nhận tình nguyện viên", maxLines = 1, overflow = TextOverflow.Ellipsis) })
                    }
                }
                Text("Chủ đề", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    filters.forEach { (code, label) ->
                        FilterChip(cause == code, { cause = code; page = 1 },
                            label = { Text(publicCopy(label)) })
                    }
                }
            }
            Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp, vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                TextButton(onClick = {
                    cause = ""
                    onlyAccepting = false
                    onlyAcceptingVolunteers = false
                    page = 1
                }, modifier = Modifier.weight(1f)) { Text("Xóa bộ lọc") }
                Button(onClick = { filtersOpen = false }, modifier = Modifier.weight(1f)) { Text("Xong") }
            }
        }
    }
}

@Composable
private fun CampaignFilterIcon() {
    val tint = MaterialTheme.colorScheme.onSurfaceVariant
    Canvas(Modifier.size(22.dp).semantics { contentDescription = "Bộ lọc" }) {
        val scale = size.width / 24f
        val line = androidx.compose.ui.graphics.drawscope.Stroke(width = 1.8f * scale,
            cap = androidx.compose.ui.graphics.StrokeCap.Round, join = androidx.compose.ui.graphics.StrokeJoin.Round)
        drawLine(tint, androidx.compose.ui.geometry.Offset(3f * scale, 5f * scale),
            androidx.compose.ui.geometry.Offset(21f * scale, 5f * scale), line.width, cap = line.cap)
        drawLine(tint, androidx.compose.ui.geometry.Offset(6f * scale, 12f * scale),
            androidx.compose.ui.geometry.Offset(18f * scale, 12f * scale), line.width, cap = line.cap)
        drawLine(tint, androidx.compose.ui.geometry.Offset(10f * scale, 19f * scale),
            androidx.compose.ui.geometry.Offset(14f * scale, 19f * scale), line.width, cap = line.cap)
        drawLine(tint, androidx.compose.ui.geometry.Offset(5f * scale, 5f * scale),
            androidx.compose.ui.geometry.Offset(10f * scale, 19f * scale), line.width, cap = line.cap)
        drawLine(tint, androidx.compose.ui.geometry.Offset(19f * scale, 5f * scale),
            androidx.compose.ui.geometry.Offset(14f * scale, 19f * scale), line.width, cap = line.cap)
    }
}

private suspend fun availableSupport(gateway: Gateway, campaigns: List<JSONObject>): List<Pair<JSONObject, JSONObject>> =
    coroutineScope {
        val limit = Semaphore(4)
        campaigns.map { campaign ->
            async {
                val summary = limit.withPermit { gateway.optional("/api/donations/campaigns/${campaign.text("id")}/summary") }
                if (summary != null && (summary.acceptsMoney() || summary.acceptsGoods())) campaign to summary else null
            }
        }.awaitAll().filterNotNull()
    }

private suspend fun availableVolunteering(gateway: Gateway, campaigns: List<JSONObject>): Set<String> = coroutineScope {
    val limit = Semaphore(4)
    campaigns.filter { it.optInt("volunteerTarget") > 0 }.map { campaign ->
        async {
            val id = campaign.text("id")
            val openings = limit.withPermit { gateway.optional("/api/campaigns/$id/volunteer-openings") }
            id.takeIf {
                openings != null && openings.optBoolean("registrationOpen") &&
                    !openings.optBoolean("operationalWritesClosed") && openings.rows("groups").any { it.optInt("target") > 0 }
            }
        }
    }.awaitAll().filterNotNull().toSet()
}

private fun JSONObject.acceptsSupport() = !optBoolean("operationalWritesClosed") && !optBoolean("isClosed")

private fun JSONObject.acceptsMoney() = acceptsSupport() && text("moneyAvailability") == "OPEN" &&
    rows("targets").any { !it.optBoolean("isComplete") }

private fun JSONObject.acceptsGoods() = acceptsSupport() &&
    rows("inKindTargets").any { it.amount("availableToSchedule") >= 1 }

@Composable
internal fun CampaignTile(
    gateway: Gateway, campaign: JSONObject, catalog: Map<String, String>, open: (String) -> Unit,
    donation: JSONObject? = null, imageRevision: Int = 0
) {
    val id = campaign.text("id")
    val title = publicCopy(campaign.text("title"))
    val location = publicCopy(campaign.text("location"))
    val category = catalog[campaign.text("cause")]
    ElevatedCard(onClick = { open(id) }, modifier = Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large,
        colors = CardDefaults.elevatedCardColors(containerColor = MaterialTheme.colorScheme.surfaceContainerLow)) {
        val cover = campaign.text("coverMediaId")
        Box(Modifier.fillMaxWidth().height(if (cover.isEmpty()) 76.dp else 184.dp)
            .background(Brush.horizontalGradient(listOf(Forest, Color(0xFF3B6D51))))) {
            if (cover.isNotEmpty()) RemotePhoto(gateway, "/api/campaigns/$id/media/$cover", title, Modifier.matchParentSize(), imageRevision)
            else BrandMark(Modifier.align(Alignment.CenterEnd).padding(end = 16.dp).size(34.dp))
            if (category != null) Surface(
                Modifier.align(Alignment.TopStart).padding(12.dp), shape = MaterialTheme.shapes.small,
                color = Forest.copy(alpha = .88f), contentColor = Color.White
            ) {
                Text(publicCopy(category), Modifier.padding(horizontal = 10.dp, vertical = 6.dp),
                    style = MaterialTheme.typography.labelMedium, fontWeight = FontWeight.Medium)
            }
        }
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(title, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
            if (location.isNotBlank()) Text(location, color = MaterialTheme.colorScheme.onSurfaceVariant,
                style = MaterialTheme.typography.bodyMedium)
            val goal = donation?.amount("targetAmount") ?: campaign.amount("goalAmount")
            if (donation != null) {
                val raised = donation.amount("donatedAmount")
                if (goal > 0) {
                    Text(copy("Đã quyên góp ") + currency(raised) + " / " + currency(goal),
                        style = MaterialTheme.typography.labelMedium)
                    LinearProgressIndicator({ (raised / goal).toFloat().coerceIn(0f, 1f) }, Modifier.fillMaxWidth())
                }
                Text(when {
                    donation.acceptsMoney() && donation.acceptsGoods() -> "Nhận tiền và hiện vật"
                    donation.acceptsMoney() -> "Nhận ủng hộ bằng tiền"
                    else -> "Nhận ủng hộ hiện vật"
                }, color = MaterialTheme.colorScheme.tertiary, style = MaterialTheme.typography.labelLarge)
            } else if (goal > 0) {
                Text(copy("Mục tiêu ") + currency(goal), color = MaterialTheme.colorScheme.tertiary,
                    style = MaterialTheme.typography.labelMedium)
            }
            Text(if (donation == null) "Xem chiến dịch →" else "Xem cách ủng hộ →",
                color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.labelLarge)
        }
    }
}

internal suspend fun Gateway.optional(path: String): JSONObject? = try { get(path) as? JSONObject }
catch (e: GatewayError) { if (e.status in listOf(403, 404, 409)) null else throw e }

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun CampaignDetail(gateway: Gateway, id: String, signedIn: Boolean, protected: (String) -> Unit, open: (String) -> Unit) {
    val detail = rememberServerData(gateway, id) { gateway.get("/api/campaigns/$id") as JSONObject }
    PullToRefreshBox(isRefreshing = detail.refreshing, onRefresh = detail::refresh) {
        Screen {
            ServerContent(detail) { campaign, _ ->
                val publicPlan = campaign.optJSONObject("publicPlan")
                val outcome = campaign.optJSONObject("publicOutcome")
                val cover = campaign.rows("media").firstOrNull { it.text("kind") == "COVER" }?.text("id")
                if (!cover.isNullOrBlank()) RemotePhoto(gateway, "/api/campaigns/$id/media/$cover", publicCopy(campaign.text("title")),
                    Modifier.fillMaxWidth().height(225.dp).clip(MaterialTheme.shapes.large),
                    campaign.text("version") to detail.revision)
                Section(publicCopy(campaign.text("title")), publicCopy(campaign.text("location")))
                val dates = listOf(campaign.text("startDate"), campaign.text("endDate")).filter(String::isNotBlank)
                if (dates.isNotEmpty()) Text(dates.joinToString(" – "), color = MaterialTheme.colorScheme.primary)
                Load(id, detail.revision, live = true, fetch = { gateway.optional("/api/donations/campaigns/$id/summary") }) { summary, _ ->
                    if (summary != null) {
                        val goal = summary.amount("targetAmount")
                        val donated = summary.amount("donatedAmount")
                        if (goal > 0) {
                            Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.medium,
                                color = MaterialTheme.colorScheme.tertiaryContainer) {
                                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text("Tiến độ ủng hộ", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                    Text(currency(donated), style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
                                    LinearProgressIndicator({ (donated / goal).toFloat().coerceIn(0f, 1f) }, Modifier.fillMaxWidth())
                                    Text(copy("Mục tiêu ") + currency(goal), style = MaterialTheme.typography.bodyMedium)
                                }
                            }
                        }
                        if (outcome == null && summary.acceptsMoney())
                            Primary("Quyên góp tiền") { protected("money|$id") }
                        if (outcome == null && summary.acceptsGoods())
                            OutlinedButton({ protected("kind|$id") }, Modifier.fillMaxWidth()) { Text("Quyên góp hiện vật") }
                    }
                }
                if (campaign.optInt("volunteerTarget") > 0) {
                    CampaignVolunteerCard(gateway, id, detail.revision, signedIn, outcome != null) {
                        open("volunteer|$id")
                    }
                }
                val summary = publicPlan?.text("summary").orEmpty()
                val description = campaign.text("description")
                if (summary.isNotBlank()) Section("Tóm tắt chiến dịch", publicCopy(summary))
                if (description.isNotBlank() && description.trim() != summary.trim()) {
                    Section("Về chiến dịch", publicCopy(description))
                }
                listOf(
                    "goal" to "Mục tiêu chương trình",
                    "outcomes" to "Kết quả dự kiến",
                    "fundraisingPurpose" to "Mục đích gây quỹ"
                ).forEach { (field, label) ->
                    val value = publicPlan?.text(field).orEmpty()
                    if (value.isNotBlank()) Section(label, publicCopy(value))
                }
                if (campaign.text("beneficiaryDescription").isNotEmpty()) Section("Đối tượng hỗ trợ", publicCopy(campaign.text("beneficiaryDescription")))
                val publicDays = publicPlan?.rows("days").orEmpty()
                if (publicDays.isNotEmpty()) CampaignSchedule(publicDays)
                if (outcome != null) CampaignOutcome(outcome)
                if (outcome == null && publicDays.isEmpty() && campaign.optInt("volunteerTarget") > 0) Load(id, detail.revision, live = true, fetch = {
                    gateway.optional("/api/campaigns/$id/volunteer-openings")
                }) { openings, _ ->
                    if (openings != null) {
                        val days = openings.rows("days")
                        if (days.isNotEmpty()) CampaignSchedule(days)
                    }
                }
                if (signedIn) Load(id, fetch = {
                    val related = gateway.optional("/api/campaigns/$id/related")
                    listOfNotNull(related?.optJSONObject("parent")) + related?.rows("children").orEmpty()
                }) { rows, _ ->
                    if (rows.isNotEmpty()) {
                        Section("Chiến dịch liên quan")
                        rows.take(4).forEach { related ->
                            TextButton({ open("campaign|" + related.text("id")) }) { Text(related.text("title")) }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CampaignSchedule(days: List<JSONObject>) {
    var expanded by rememberSaveable { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween) {
            Text("Lịch hoạt động", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            TextButton(onClick = { expanded = !expanded }) {
                Text(if (expanded) "Thu gọn lịch" else "Xem lịch hoạt động")
            }
        }
        if (expanded) days.forEach { day ->
            val title = listOf(day.text("date"), publicCopy(day.text("title")), publicCopy(day.text("location")))
                .filter(String::isNotBlank).joinToString(" · ")
            Text(title, fontWeight = FontWeight.SemiBold)
            val detail = day.text("description")
            if (detail.isNotBlank()) Text(publicCopy(detail))
            day.rows("activities").forEach { activity ->
                val time = listOf(activity.text("start"), activity.text("end"))
                    .filter(String::isNotBlank).joinToString(" – ") { it.take(5) }
                val cancelled = if (activity.optBoolean("cancelled")) copy("Đã hủy") else ""
                val place = activity.text("location").takeUnless { it == day.text("location") }.orEmpty()
                Text(listOf(time, publicCopy(activity.text("title")), publicCopy(place), cancelled)
                    .filter(String::isNotBlank).joinToString(" · "))
            }
        }
    }
}

@Composable
private fun CampaignOutcome(outcome: JSONObject) {
    Section("Kết quả chiến dịch", publicCopy(outcome.text("summary")))
    listOf(
        "Hoạt động hoàn thành" to outcome.optInt("completedActivities").toString(),
        "Hoạt động đã hủy" to outcome.optInt("cancelledActivities").toString(),
        "Lượt tình nguyện viên có mặt" to outcome.optInt("volunteerAttendances").toString(),
        "Chi phí thực tế" to currency(outcome.amount("actualExpenses"))
    ).forEach { (label, value) -> Text("${copy(label)} · $value") }
}
