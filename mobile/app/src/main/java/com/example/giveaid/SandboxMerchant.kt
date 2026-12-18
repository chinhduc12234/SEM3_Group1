package com.example.giveaid

import android.os.SystemClock
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.FastOutSlowInEasing
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.lerp
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import org.json.JSONObject
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

@Composable
internal fun PaymentScreen(gateway: Gateway, id: String, openHistory: () -> Unit, openHome: () -> Unit) {
    var latestPayment by remember(id) { mutableStateOf<JSONObject?>(null) }
    val scroll = rememberScrollState()
    Screen(scroll) {
        Load(id, fetch = { gateway.get("/api/donations/$id") as JSONObject }) { payment, _ ->
            val transaction = latestPayment ?: payment
            val status = transaction.text("status")
            if (status == "CONFIRMED") {
                LaunchedEffect(id) { scroll.scrollTo(0) }
                PaymentSuccessScreen(transaction, openHistory, openHome)
            } else {
                Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large,
                    color = MaterialTheme.colorScheme.surfaceContainerLow) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(publicCopy(transaction.text("campaignTitle")), style = MaterialTheme.typography.titleMedium)
                        Text(publicCopy(transaction.text("targetName")), style = MaterialTheme.typography.bodyMedium)
                        Text(currency(transaction.amount("amount")), style = MaterialTheme.typography.headlineSmall,
                            fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                        Text(copy("Mã giao dịch: ") + transaction.text("reference"), style = MaterialTheme.typography.bodyMedium)
                        Text(if (status == "OTP_PENDING") "Đang chờ xác nhận" else statusLabel(status),
                            style = MaterialTheme.typography.labelLarge)
                    }
                }
                when (status) {
                    "PENDING", "OTP_PENDING" -> SandboxQrPayment(gateway, id) { latestPayment = it }
                    "EXPIRED" -> Section("Yêu cầu đã hết hạn", "Quay lại để tạo khoản ủng hộ mới.")
                }
            }
        }
    }
}

@Composable
private fun PaymentSuccessScreen(transaction: JSONObject, openHistory: () -> Unit, openHome: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val english = LocalLanguage.current.locale == "en"
    Column(Modifier.fillMaxWidth().padding(top = 8.dp), horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(20.dp)) {
        Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
            PaymentCelebration(transaction.text("reference"))
            Text(if (english) "Donation recorded" else "Đã ghi nhận ủng hộ", style = MaterialTheme.typography.headlineSmall,
                fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
            Text(if (english) "Give-AID has recorded your donation confirmation. A confirmation email will be sent to the email address registered to your account."
                else "Give-AID đã ghi nhận ủng hộ. Email xác nhận sẽ được gửi tới email đã đăng ký với tài khoản của bạn.",
                modifier = Modifier.widthIn(max = 300.dp), style = MaterialTheme.typography.bodyMedium,
                color = colors.onSurfaceVariant, textAlign = TextAlign.Center)
        }

        Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large,
            color = colors.surfaceContainerLow, border = BorderStroke(1.dp, colors.outlineVariant)) {
            Column {
                Column(Modifier.fillMaxWidth().background(
                    Brush.horizontalGradient(listOf(colors.primaryContainer, colors.surfaceContainerLow))
                ).padding(20.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text("SỐ TIỀN ĐƯỢC GHI NHẬN", style = MaterialTheme.typography.labelMedium,
                        color = colors.onPrimaryContainer)
                    Text(currency(transaction.amount("amount")), style = MaterialTheme.typography.headlineLarge,
                        fontWeight = FontWeight.Bold, color = colors.onPrimaryContainer)
                }
                HorizontalDivider(color = colors.outlineVariant)
                Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("Chiến dịch", style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
                        Text(publicCopy(transaction.text("campaignTitle")), style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold)
                        Text(publicCopy(transaction.text("targetName")), style = MaterialTheme.typography.bodyMedium,
                            color = colors.onSurfaceVariant)
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("Mã giao dịch", style = MaterialTheme.typography.labelMedium, color = colors.onSurfaceVariant)
                        Text(transaction.text("reference"), style = MaterialTheme.typography.bodyMedium,
                            fontWeight = FontWeight.Medium)
                    }
                }
            }
        }
        Primary("Xem lịch sử quyên góp", action = openHistory)
        OutlinedButton(onClick = openHome, modifier = Modifier.fillMaxWidth()) {
            Text("Về trang chủ")
        }
    }
}

@Composable
private fun PaymentCelebration(reference: String) {
    val progress = remember(reference) { Animatable(0f) }
    val colors = MaterialTheme.colorScheme
    LaunchedEffect(progress) { progress.animateTo(1f, tween(960, easing = FastOutSlowInEasing)) }

    Canvas(Modifier.size(152.dp)) {
        val p = progress.value
        val radius = size.minDimension
        val badge = radius * (.28f + .035f * p)
        drawCircle(colors.primaryContainer.copy(alpha = .48f), radius * .42f)
        drawCircle(colors.primary.copy(alpha = .17f), radius * .385f, style = Stroke(1.dp.toPx()))
        drawCircle(Brush.linearGradient(listOf(lerp(colors.primary, colors.tertiary, .23f), colors.primary)), badge)

        repeat(12) { index ->
            val angle = (index * PI / 6 - PI / 12)
            val distance = radius * (.28f + .18f * p + .018f * (index % 3))
            val direction = Offset(cos(angle).toFloat(), sin(angle).toFloat())
            val color = if (index % 3 == 0) colors.tertiary else colors.primary
            val alpha = (1f - p) * .84f
            val position = center + direction * distance
            if (index % 2 == 0)
                drawCircle(color.copy(alpha = alpha), 2.4.dp.toPx(), position)
            else
                drawLine(color.copy(alpha = alpha), position, position + direction * 5.dp.toPx(),
                    strokeWidth = 2.dp.toPx(), cap = StrokeCap.Round)
        }

        val start = center + Offset(-badge * .43f, badge * .02f)
        val bend = center + Offset(-badge * .11f, badge * .32f)
        val end = center + Offset(badge * .47f, -badge * .28f)
        val first = (p * 2.7f).coerceAtMost(1f)
        val second = ((p - .37f) / .63f).coerceIn(0f, 1f)
        val stroke = 5.dp.toPx()
        if (first > 0f)
            drawLine(colors.onPrimary, start, start + (bend - start) * first, stroke, StrokeCap.Round)
        if (second > 0f)
            drawLine(colors.onPrimary, bend, bend + (end - bend) * second, stroke, StrokeCap.Round)
    }
}

@Composable
private fun SandboxQrPayment(gateway: Gateway, id: String, onResult: (JSONObject) -> Unit) {
    var paymentCode by remember(id) { mutableStateOf("") }
    var expiresAt by remember(id) { mutableLongStateOf(0L) }
    var statusError by remember(id) { mutableStateOf("") }
    val state = formState()
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val pollResult by rememberUpdatedState(onResult)
    val seconds by produceState(0L, expiresAt) {
        while (true) {
            val remaining = (expiresAt - SystemClock.elapsedRealtime()).coerceAtLeast(0L)
            value = (remaining + 999L) / 1000L
            if (remaining == 0L) break
            delay(minOf(remaining, 1_000L))
        }
    }
    val issue = {
        state.run {
            val result = gateway.post("/api/donations/$id/sandbox/qr") as JSONObject
            paymentCode = result.getString("paymentCode")
            expiresAt = SystemClock.elapsedRealtime() + result.getLong("validForSeconds") * 1_000L
        }
    }
    val confirm = {
        state.run {
            val token = sandboxQrToken(paymentCode)
            val result = gateway.post("/api/donations/sandbox/qr/scan", json("token" to token)) as JSONObject
            require(result.optBoolean("confirmed")) { "Chưa xác nhận được giao dịch." }
            onResult(gateway.get("/api/donations/$id") as JSONObject)
        }
    }

    LaunchedEffect(id) { issue() }
    LaunchedEffect(id, lifecycle) {
        lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (true) {
                try {
                    val payment = gateway.get("/api/donations/$id") as JSONObject
                    statusError = ""
                    if (payment.text("status") in setOf("CONFIRMED", "EXPIRED")) {
                        pollResult(payment)
                        break
                    }
                } catch (error: CancellationException) { throw error }
                catch (_: Exception) { statusError = "Chưa cập nhật được thanh toán. App sẽ tự thử lại." }
                delay(3_000L)
            }
        }
    }

    if (paymentCode.isNotBlank() && seconds > 0) {
        Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large,
            color = MaterialTheme.colorScheme.primaryContainer) {
            Column(Modifier.padding(16.dp), horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text("Mã QR Thanh Toán", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                val qr = remember(paymentCode) { qrImage(paymentCode) }
                Image(qr, copy("Mã QR Thanh Toán"), Modifier.widthIn(max = 240.dp).fillMaxWidth().aspectRatio(1f))
                Text(copy("Mã hết hạn sau {0} giây", seconds), style = MaterialTheme.typography.bodySmall)
            }
        }
        Text("Quét mã QR thanh toán và xác nhận thanh toán", style = MaterialTheme.typography.bodyMedium)
        Primary("Xác nhận giao dịch", enabled = !state.busy && seconds > 0, action = confirm)
    } else if (!state.busy) {
        if (paymentCode.isNotBlank()) Text("Mã QR đã hết hạn.")
        Primary(if (paymentCode.isEmpty()) "Tạo mã QR" else "Tạo mã QR mới", action = issue)
    }
    Feedback(state)
    if (statusError.isNotEmpty()) Text(statusError, color = MaterialTheme.colorScheme.error)
}
