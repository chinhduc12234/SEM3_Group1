package com.example.giveaid

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.security.KeyStore
import java.util.UUID
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal fun json(vararg pairs: Pair<String, Any?>) = JSONObject().apply {
    pairs.forEach { (name, value) -> put(name, value ?: JSONObject.NULL) }
}

internal fun JSONObject.text(key: String) = if (isNull(key)) "" else optString(key)
internal fun JSONArray.rows() = (0 until length()).mapNotNull(::optJSONObject)
internal fun JSONObject.rows(key: String) = optJSONArray(key)?.rows().orEmpty()
internal fun Any?.rows(): List<JSONObject> = when (this) {
    is JSONArray -> rows()
    is JSONObject -> rows("items")
    else -> emptyList()
}

internal class GatewayError(val status: Int, message: String, val code: String = "") : IOException(message)

internal class Gateway(context: Context, private val onSessionExpired: () -> Unit) {
    private val vault = SessionVault(context)
    private val sessionLock = Mutex()
    @Volatile private var token: String? = null
    private var refreshCookie: String? = vault.read()

    suspend fun restore(): JSONObject? = sessionLock.withLock {
        refreshCookie?.let { refresh() }
    }

    suspend fun signIn(email: String, password: String): JSONObject = sessionLock.withLock {
        val response = send("/api/auth/login", "POST", json("email" to email, "password" to password))
        accept(response)
    }

    suspend fun signOut(): Unit = sessionLock.withLock {
        try {
            send("/api/auth/logout", "POST", bearer = token, cookie = refreshCookie).check()
            Unit
        } finally {
            clear()
        }
    }

    suspend fun clearLocalSession() = sessionLock.withLock { clear() }

    suspend fun get(path: String) = request(path)
    suspend fun post(path: String, body: JSONObject? = null) = request(path, "POST", body)
    suspend fun put(path: String, body: JSONObject? = null) = request(path, "PUT", body)
    suspend fun delete(path: String) = request(path, "DELETE")

    suspend fun bytes(path: String): ByteArray = authorized(path, "GET").bytes

    suspend fun homeContent(): JSONObject = send("/giveaid-home.json", "GET").check().value() as JSONObject

    suspend fun translateFeedPost(source: String, locale: String = "en"): String {
        val response = send("/feed-translation", "POST", json("text" to source, "locale" to locale)).check().value() as JSONObject
        return response.getString("text").also { check(it.isNotBlank()) }
    }

    suspend fun translate(texts: List<String>, locale: String, retry: Boolean): List<String?> {
        val body = json("texts" to JSONArray(texts), "locale" to locale, "retry" to retry)
        val response = send("/campaign-translation", "POST", body).check().value() as JSONObject
        val values = response.getJSONArray("texts")
        check(values.length() == texts.size)
        return texts.indices.map { if (values.isNull(it)) null else values.getString(it) }
    }

    suspend fun homeImage(path: String): ByteArray {
        require(homeImagePath.matches(path) && path.split('/').none { it == "." || it == ".." })
        return send(path, "GET").check().bytes
    }

    suspend fun photo(path: String, field: String, image: ByteArray?, fields: Map<String, String>, method: String = "POST"): JSONObject =
        photos(path, field, listOfNotNull(image), fields, method)

    suspend fun photos(path: String, field: String, images: List<ByteArray>, fields: Map<String, String>,
                       method: String = "POST"): JSONObject = withContext(Dispatchers.IO) {
        require(images.all { it.size < 5_000_000 })
        val boundary = UUID.randomUUID().toString()
        val payload = java.io.ByteArrayOutputStream().apply {
            fields.forEach { (key, value) ->
                write(("--$boundary\r\nContent-Disposition: form-data; name=\"$key\"\r\n\r\n$value\r\n").toByteArray())
            }
            images.forEachIndexed { index, image ->
                write(("--$boundary\r\nContent-Disposition: form-data; name=\"$field\"; filename=\"photo-$index.jpg\"\r\n" +
                    "Content-Type: image/jpeg\r\n\r\n").toByteArray())
                write(image)
                write("\r\n".toByteArray())
            }
            write("--$boundary--\r\n".toByteArray())
        }.toByteArray()
        authorized(path, method, payload = payload, contentType = "multipart/form-data; boundary=$boundary")
            .value() as? JSONObject ?: JSONObject()
    }

    private suspend fun request(path: String, method: String = "GET", body: JSONObject? = null): Any? =
        authorized(path, method, body).value()

    private suspend fun authorized(
        path: String, method: String, body: JSONObject? = null, payload: ByteArray? = null, contentType: String? = null
    ): Response {
        val previous = token
        var response = send(path, method, body, previous, payload = payload, contentType = contentType)
        if (response.status == 401 && path != "/api/auth/register") {
            val next = sessionLock.withLock {
                if (token == previous && refreshCookie != null) refresh()
                token
            }
            if (next != null) response = send(path, method, body, next, payload = payload, contentType = contentType)
        }
        return response.check()
    }

    private suspend fun refresh(): JSONObject? {
        val response = send("/api/auth/refresh", "POST", cookie = refreshCookie)
        if (response.status == 401) {
            clear()
            onSessionExpired()
            return null
        }
        return accept(response)
    }

    private fun accept(response: Response): JSONObject {
        val data = response.check().value() as JSONObject
        val access = data.getString("accessToken")
        val cookie = checkNotNull(response.cookie) { "Máy chủ không trả về phiên đăng nhập." }
        vault.write(cookie)
        refreshCookie = cookie
        token = access
        return data.getJSONObject("user")
    }

    private fun clear() {
        token = null
        refreshCookie = null
        vault.write(null)
    }

    private data class Response(val status: Int, val bytes: ByteArray, val cookie: String?) {
        fun value(): Any? = if (bytes.isEmpty()) null else JSONTokener(bytes.toString(Charsets.UTF_8)).nextValue()
        fun check(): Response {
            if (status in 200..299) return this
            val problem = runCatching { value() as? JSONObject }.getOrNull()
            val errors = problem?.optJSONObject("errors")
            val detail = errors?.keys()?.asSequence()?.flatMap { key ->
                val list = errors.optJSONArray(key)
                (0 until (list?.length() ?: 0)).asSequence().map { list!!.optString(it) }
            }?.joinToString(" ").orEmpty()
            val message = when (status) {
                401 -> "Phiên đăng nhập không hợp lệ hoặc đã hết hạn."
                403 -> "Bạn không có quyền thực hiện thao tác này."
                404 -> "Không tìm thấy dữ liệu."
                429 -> "Bạn thao tác quá nhanh. Vui lòng thử lại sau."
                in 500..599 -> "Máy chủ đang gặp sự cố. Vui lòng thử lại sau."
                else -> "Không thể xử lý yêu cầu."
            }
            throw GatewayError(status, detail.ifBlank { problem?.text("title").orEmpty().ifBlank { message } },
                problem?.text("code").orEmpty())
        }
    }

    private suspend fun send(
        path: String, method: String, body: JSONObject? = null, bearer: String? = null, cookie: String? = null,
        payload: ByteArray? = null, contentType: String? = null
    ): Response = withContext(Dispatchers.IO) {
        require((path.startsWith("/api/") || path in setOf("/giveaid-home.json", "/campaign-translation", "/feed-translation") ||
            homeImagePath.matches(path)) && !path.contains('\\'))
        val connection = URL(BuildConfig.API_ROOT.trimEnd('/') + path).openConnection() as HttpURLConnection
        try {
            connection.useCaches = false
            connection.instanceFollowRedirects = false
            connection.connectTimeout = 10_000
            connection.readTimeout = if (path.endsWith("-translation")) 25_000 else 20_000
            connection.requestMethod = method
            connection.setRequestProperty("X-Requested-With", "GiveAid")
            bearer?.let { connection.setRequestProperty("Authorization", "Bearer $it") }
            cookie?.let { connection.setRequestProperty("Cookie", it) }
            val output = payload ?: body?.toString()?.toByteArray()
            if (output != null) {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", contentType ?: "application/json; charset=utf-8")
                connection.setFixedLengthStreamingMode(output.size)
                connection.outputStream.use { it.write(output) }
            }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val rotated = connection.headerFields.entries.filter { it.key.equals("Set-Cookie", true) }
                .flatMap { it.value }.map { it.substringBefore(';') }.firstOrNull { it.startsWith("giveaid_refresh=") }
            Response(status, stream?.use { it.readBytes() } ?: ByteArray(0), rotated)
        } finally {
            connection.disconnect()
        }
    }
}

private val homeImagePath = Regex("/images/(?:[A-Za-z0-9_-]+/)*[A-Za-z0-9_.-]+")

private class SessionVault(context: Context) {
    private val store = context.getSharedPreferences("giveaid_session", Context.MODE_PRIVATE)
    private val slot = BuildConfig.API_ROOT
    private val alias = "giveaid.session.v1"

    private fun key(): SecretKey {
        val keys = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keys.getKey(alias, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run {
            init(KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
            generateKey()
        }
    }

    fun write(cookie: String?) {
        if (cookie == null) {
            store.edit().remove(slot).commit()
            return
        }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val data = cipher.iv + cipher.doFinal(cookie.toByteArray())
        check(store.edit().putString(slot, Base64.encodeToString(data, Base64.NO_WRAP)).commit())
    }

    fun read(): String? = runCatching {
        val encoded = store.getString(slot, null) ?: return null
        val data = Base64.decode(encoded, Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, data.copyOf(12)))
        cipher.doFinal(data, 12, data.size - 12).toString(Charsets.UTF_8)
    }.getOrNull()
}
