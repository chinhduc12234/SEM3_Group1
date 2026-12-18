package com.example.giveaid

import android.graphics.BitmapFactory
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import com.google.zxing.BinaryBitmap
import com.google.zxing.DecodeHintType
import com.google.zxing.ReaderException
import com.google.zxing.RGBLuminanceSource
import com.google.zxing.common.HybridBinarizer
import com.google.zxing.qrcode.QRCodeReader
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.net.URI
import org.json.JSONObject

private val sandboxCodePattern = Regex("""[a-f0-9]{32}\.[0-9]{1,12}\.[A-F0-9]{64}""")

internal fun sandboxQrToken(code: String): String {
    val payload = if (code.startsWith("http://") || code.startsWith("https://")) {
        val uri = URI(code)
        require(uri.scheme in setOf("http", "https") && uri.path == "/api/donations/sandbox/qr/checkout") {
            "Liên kết này không phải mã QR thanh toán Give-AID."
        }
        uri.fragment.orEmpty()
    } else code.removePrefix("giveaid:sandbox-payment:")
    return requireNotNull(sandboxCodePattern.matchEntire(payload)?.value) {
        "Mã này không phải QR thanh toán Give-AID."
    }
}

@Composable
internal fun SandboxQrScannerScreen(gateway: Gateway) {
    val context = LocalContext.current
    val state = formState()
    var receipt by remember { mutableStateOf<JSONObject?>(null) }
    suspend fun settle(code: String) {
        val token = sandboxQrToken(code)
        val result = gateway.post("/api/donations/sandbox/qr/scan", json("token" to token)) as JSONObject
        require(result.getBoolean("confirmed")) { "Chưa ghi nhận được xác nhận." }
        receipt = result
    }
    val scanner = rememberLauncherForActivityResult(ScanContract()) { result ->
        result.contents?.let { code -> state.run { settle(code) } }
    }
    val prompt = copy("Đưa mã QR thanh toán vào khung")
    Screen {
        val payment = receipt
        if (payment == null) {
            EditorialBanner("Quét mã thanh toán", "Quét mã QR Give-AID để ghi nhận xác nhận ủng hộ.")
            Primary("Quét bằng camera", !state.busy) {
                scanner.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                    .setPrompt(prompt).setOrientationLocked(false).setBeepEnabled(false))
            }
            PickImage(onImage = { uri ->
                state.run {
                    val bytes = compressPhoto(context, uri)
                    settle(withContext(Dispatchers.Default) { decodeQrImage(bytes) })
                }
            }, enabled = !state.busy)
            Feedback(state)
        } else {
            EditorialBanner(copy("Đã ghi nhận ủng hộ"), copy("Give-AID đã ghi nhận ủng hộ. Email xác nhận sẽ được gửi tới email đã đăng ký với tài khoản của bạn."))
            Surface(Modifier.fillMaxWidth(), shape = MaterialTheme.shapes.large,
                color = MaterialTheme.colorScheme.primaryContainer) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(currency(payment.amount("amount")), style = MaterialTheme.typography.headlineSmall,
                        fontWeight = FontWeight.Bold)
                    Text(copy("Mã giao dịch: ") + payment.text("reference"), style = MaterialTheme.typography.bodyMedium)
                }
            }
            OutlinedButton({ receipt = null; state.clearFeedback() }, Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                Text("Quét mã khác")
            }
        }
    }
}

internal fun decodeQrImage(bytes: ByteArray): String {
    val bitmap = requireNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size)) { "Không đọc được ảnh." }
    try {
        val pixels = IntArray(bitmap.width * bitmap.height)
        bitmap.getPixels(pixels, 0, bitmap.width, 0, 0, bitmap.width, bitmap.height)
        val source = RGBLuminanceSource(bitmap.width, bitmap.height, pixels)
        return QRCodeReader().decode(BinaryBitmap(HybridBinarizer(source)), mapOf(DecodeHintType.TRY_HARDER to true)).text
    } catch (_: ReaderException) {
        throw IllegalArgumentException("Không tìm thấy mã QR trong ảnh.")
    } finally {
        bitmap.recycle()
    }
}
