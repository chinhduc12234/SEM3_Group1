package com.example.giveaid

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.material3.pulltorefresh.PullToRefreshBox
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import org.json.JSONObject

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun ExploreScreen(gateway: Gateway) {
    val photos = rememberServerData(gateway) { gateway.homeContent().rows("moments") }
    val organizations = rememberServerData(gateway) { gateway.get("/api/organizations/public").rows() }
    val contributions = rememberServerData(gateway) {
        val campaigns = gateway.get("/api/campaigns?page=1").rows().take(8)
        coroutineScope {
            campaigns.map { campaign -> async {
                val id = campaign.text("id")
                try {
                    gateway.get("/api/donations/campaigns/$id/disclosure?page=1").rows()
                        .map { campaign.text("title") to it }
                } catch (failure: GatewayError) {
                    if (failure.status != 404) throw failure
                    emptyList()
                }
            } }.awaitAll().flatten().sortedByDescending { it.second.text("confirmedAt") }.take(12)
        }
    }
    val moments = photos.result?.getOrNull().orEmpty()
    val donors = contributions.result?.getOrNull().orEmpty()
    val publicOrganizations = organizations.result?.getOrNull().orEmpty()
    PullToRefreshBox(
        isRefreshing = photos.refreshing || organizations.refreshing || contributions.refreshing,
        onRefresh = {
            photos.refresh()
            organizations.refresh()
            contributions.refresh()
        }
    ) {
        LazyColumn(contentPadding = PaddingValues(18.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
            item {
                val shape = MaterialTheme.shapes.extraLarge
                Column {
                    Box(Modifier.fillMaxWidth().height(266.dp).clip(shape).background(Forest)) {
                        Image(
                            painterResource(R.drawable.explore_relief),
                            copy("Trao nhu yếu phẩm sau lũ ở An Giang"),
                            Modifier.matchParentSize(),
                            contentScale = ContentScale.Crop
                        )
                        Box(Modifier.matchParentSize().background(
                            Brush.verticalGradient(0.28f to Color.Transparent, 1f to Color(0xF5112C24))
                        ))
                        Column(
                            Modifier.align(Alignment.BottomStart).padding(22.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Text("Câu chuyện sẻ chia", color = Color.White, fontFamily = FontFamily.Serif,
                                style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
                            Text("Trao nhu yếu phẩm sau lũ ở An Giang", color = Color(0xFFFFEAD5))
                        }
                    }
                }
            }
            item {
                ExploreHeading("Khoảnh khắc sẻ chia")
                Spacer(Modifier.height(12.dp))
                LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    item("school-archive") {
                        Card(Modifier.width(224.dp).height(248.dp), shape = MaterialTheme.shapes.large) {
                            Column {
                                Image(painterResource(R.drawable.explore_school), copy("Hỗ trợ trường mầm non ở Kon Tum"),
                                    Modifier.fillMaxWidth().height(156.dp), contentScale = ContentScale.Crop)
                                Text("Hỗ trợ trường mầm non ở Kon Tum", Modifier.fillMaxWidth().height(54.dp).padding(horizontal = 12.dp, vertical = 8.dp),
                                    fontWeight = FontWeight.SemiBold, maxLines = 2)
                            }
                        }
                    }
                    items(moments, key = { it.text("src") }) { moment ->
                        Card(Modifier.width(224.dp).height(248.dp), shape = MaterialTheme.shapes.large) {
                            Column {
                                Box(Modifier.fillMaxWidth().height(156.dp).background(Forest)) {
                                    WebHomePhoto(gateway, moment.text("src"), moment.text("alt"), photos.revision, Modifier.matchParentSize())
                                }
                                Text(publicCopy(moment.text("label")), Modifier.fillMaxWidth().height(54.dp).padding(horizontal = 12.dp, vertical = 8.dp),
                                    fontWeight = FontWeight.SemiBold, maxLines = 2)
                                Text(publicCopy(moment.text("alt")), Modifier.fillMaxWidth().height(36.dp).padding(horizontal = 12.dp),
                                    style = MaterialTheme.typography.labelSmall, maxLines = 2, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
            if (publicOrganizations.isNotEmpty()) item { ExploreHeading("Tổ chức cộng đồng") }
            items(publicOrganizations, key = { "organization-" + it.text("id") }) { organization ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(5.dp)) {
                        Text(publicCopy(organization.text("name")), fontWeight = FontWeight.Bold)
                        val status = copy(if (organization.text("status") == "ACTIVE") "Đang hoạt động" else "Từng hoạt động")
                        Text(listOf(publicCopy(organization.text("province")), status).filter(String::isNotBlank).joinToString(" · "),
                            style = MaterialTheme.typography.labelMedium)
                        if (organization.text("mission").isNotBlank()) {
                            Text(publicCopy(organization.text("mission")), style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
            }
            item { ExploreHeading("Những tấm lòng vừa sẻ chia") }
            if (donors.isEmpty()) item {
                ServerContent(contributions) { _, _ ->
                    Text("Chưa có khoản ủng hộ công khai gần đây.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            items(donors) { (campaign, donation) ->
                val amount = currency(donation.amount("amount"))
                val campaignTitle = publicCopy(campaign)
                ListItem(
                    headlineContent = { Text(donation.text("donorName").ifBlank { "Nhà hảo tâm ẩn danh" }, fontWeight = FontWeight.SemiBold) },
                    supportingContent = { Text(copy("Ủng hộ {0} · {1}", amount, campaignTitle)) },
                    leadingContent = { Text("♡", color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.headlineSmall) },
                    modifier = Modifier.fillMaxWidth()
                )
            }
        }
    }
}

@Composable
private fun ExploreHeading(title: String) {
    Text(title, style = MaterialTheme.typography.headlineSmall, fontFamily = FontFamily.Serif, fontWeight = FontWeight.Bold)
}
