package com.example.giveaid

import android.content.Context
import android.content.res.Configuration
import android.view.ContextThemeWrapper
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text as MaterialText
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import java.util.Locale
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import org.json.JSONObject

internal val LocalLanguage = staticCompositionLocalOf<LanguageState> { error("Missing app language") }

internal class LanguageState(context: Context, gateway: Gateway, scope: CoroutineScope) {
    private val preferences = context.getSharedPreferences("giveaid_language", Context.MODE_PRIVATE)
    var locale by mutableStateOf(preferences.getString("locale", null) ?:
        if (Locale.getDefault().language == "en") "en" else "vi")
        private set
    var retryVersion by mutableIntStateOf(0)
        private set
    private val dictionary = context.assets.open("giveaid-en.json").bufferedReader().use {
        JSONObject(it.readText())
    }
    private val englishCopy = dictionary.keys().asSequence().groupBy { dictionary.getString(it) }
    private data class Key(val locale: String, val source: String, val privateText: Boolean)
    private data class TranslationValue(val text: String, val onDevice: Boolean)
    private val translations = mutableStateMapOf<Key, TranslationValue>()
    private val failures = mutableStateMapOf<Key, Boolean>()
    private val visible = mutableStateMapOf<Key, Int>()
    private val queue = linkedSetOf<Key>()
    private val wake = Channel<Unit>(Channel.CONFLATED)
    private val unavailableLocales = mutableSetOf<String>()
    private var deviceLocale by mutableStateOf<String?>(null)

    init {
        scope.launch {
            for (signal in wake) {
                delay(100)
                while (queue.isNotEmpty()) {
                    val target = locale
                    queue.removeAll { it.locale != target }
                    var remaining = 12_000
                    if (queue.isEmpty()) break
                    val localOnly = queue.first().privateText
                    val batch = queue.asSequence().filter { it.privateText == localOnly }.take(8).map { it to mask(it.source) }.takeWhile { (_, entry) ->
                        remaining -= entry.text.length
                        remaining >= 0
                    }.toList()
                    if (batch.isEmpty()) break
                    val prepared = batch.map { it.second }
                    var out = if (localOnly || target in unavailableLocales) List(batch.size) { null } else request(gateway, prepared, target, false)
                    if (!localOnly && target !in unavailableLocales && out.any { it == null }) {
                        val missing = out.indices.filter { out[it] == null }
                        val retried = request(gateway, missing.map { prepared[it] }, target, true)
                        out = out.toMutableList().apply {
                            missing.forEachIndexed { index, slot -> this[slot] = retried[index] }
                        }
                    }
                    val device = if (out.any { it == null }) {
                        translateMissing(gateway, prepared, out, target, localOnly)
                    } else emptyMap()
                    batch.forEachIndexed { index, (key, _) ->
                        queue.remove(key)
                        val value = out[index] ?: device[index]
                        if (value == null) failures[key] = true
                        else {
                            if (translations.size >= 1500) translations.remove(translations.keys.first())
                            translations[key] = TranslationValue(value, onDevice = out[index] == null)
                        }
                    }
                }
            }
        }
    }

    fun select(value: String) {
        locale = value
        preferences.edit().putString("locale", value).apply()
    }

    fun retry() {
        failures.clear()
        unavailableLocales.clear()
        retryVersion++
    }

    fun reviewed(source: String): String = when (locale) {
        "en" -> dictionary.optString(source, source)
        else -> source
    }

    fun reviewedPublic(source: String): String? = when {
        dictionary.has(source) -> reviewed(source)
        locale == "vi" -> englishCopy[source]?.singleOrNull()
        englishCopy.containsKey(source) -> source
        else -> null
    }

    fun translated(source: String, privateText: Boolean): String? = translations[Key(locale, source, privateText)]?.text

    val hasFailures: Boolean get() = visible.keys.any { it.locale == locale && it in failures }
    val showsDeviceTranslation: Boolean get() = visible.keys.any { it.locale == locale && translations[it]?.onDevice == true }
    val translatingOnDevice: Boolean get() = deviceLocale == locale && visible.keys.any { it.locale == locale }

    fun observe(sources: Set<String>, target: String, privateText: Boolean): () -> Unit {
        val keys = sources.map { Key(target, it, privateText) }
        keys.forEach { visible[it] = (visible[it] ?: 0) + 1 }
        return {
            keys.forEach { key ->
                val count = visible[key] ?: 1
                if (count <= 1) visible.remove(key) else visible[key] = count - 1
            }
        }
    }

    fun enqueue(source: String, target: String, privateText: Boolean) {
        val key = Key(target, source, privateText)
        if (translations.containsKey(key) || failures.containsKey(key)) return
        if (queue.add(key)) wake.trySend(Unit)
    }

    private suspend fun translateMissing(
        gateway: Gateway, batch: List<MaskedCopy>, serverResults: List<String?>, target: String, privateText: Boolean
    ): Map<Int, String> {
        val missing = serverResults.indices.filter { serverResults[it] == null }
        val serverFallback = if (privateText) emptyMap() else coroutineScope {
            missing.map { index -> async {
                val translated = try {
                    gateway.translateFeedPost(batch[index].text, target).trim()
                        .takeIf { it.isNotEmpty() && !it.equals(batch[index].text, ignoreCase = true) }
                        ?.let(batch[index]::restore)
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    null
                }
                index to translated
            } }.mapNotNull { deferred -> deferred.await().takeIf { it.second != null }?.let { it.first to it.second!! } }.toMap()
        }
        val stillMissing = missing.filterNot(serverFallback::containsKey)
        if (stillMissing.isEmpty()) return serverFallback

        deviceLocale = target
        return try {
            val results = translateOnDevice(stillMissing.map { batch[it].text }, target)
            serverFallback + stillMissing.zip(results).mapNotNull { (index, value) ->
                value?.let(batch[index]::restore)?.let { index to it }
            }.toMap()
        } catch (cancelled: CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            serverFallback
        } finally {
            deviceLocale = null
        }
    }

    private suspend fun request(gateway: Gateway, batch: List<MaskedCopy>, target: String, retry: Boolean): List<String?> {
        return try {
            val values = gateway.translate(batch.map { it.text }, target, retry)
            batch.mapIndexed { index, entry ->
                values[index]?.trim()?.takeIf { it.isNotEmpty() && (!it.equals(entry.text, ignoreCase = true) || target == "en" && word.findAll(it).all { token -> token.value.first().isUpperCase() }) }
                    ?.let(entry::restore)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: GatewayError) {
            if (e.code == "TRANSLATION_NOT_CONFIGURED") unavailableLocales.add(target)
            List(batch.size) { null }
        } catch (_: Exception) {
            List(batch.size) { null }
        }
    }
}

private val protectedValue = Regex(
    """(?:https?://|www\.)[^\s<>"()]+|[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}|\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b|(?<![\p{L}\p{N}])\+?\d(?:[ .()-]?\d){6,}(?![\p{L}\p{N}])|\[\[GA\d+\]\]""",
    RegexOption.IGNORE_CASE
)
private val tokenPattern = Regex("""\[\[GA\d+\]\]""")

private data class MaskedCopy(val text: String, val tokens: Map<String, String>) {
    fun restore(value: String): String? {
        if (tokenPattern.findAll(value).map { it.value }.sorted().toList() != tokens.keys.sorted()) return null
        return tokenPattern.replace(value) { tokens.getValue(it.value) }
    }
}

private fun mask(source: String): MaskedCopy {
    val values = mutableMapOf<String, String>()
    var index = 0
    val masked = protectedValue.replace(source) { match ->
        var token: String
        do { token = "[[GA${index++}]]" } while (token in source)
        values[token] = match.value
        token
    }
    return MaskedCopy(masked, values)
}

private val vietnameseLetters = Regex("[ăâđêôơưÀ-ÃÈ-ÊÌÍÒ-ÕÙÚÝà-ãè-êìíò-õùúý\\u1ea0-\\u1ef9]", RegexOption.IGNORE_CASE)
private val word = Regex("""\p{L}+""")
private val prose = Regex("""[^\S\r\n]*[^\r\n]+|\r\n|[\r\n]""")
private val englishWords = ("a an and are as at be before can campaign children community donate donation for from " +
    "drive food help in is it of on or our please reading registration school schedule support that the their this to volunteer we will with you your")
    .split(" ").toSet()
private val unaccentedVietnamese = setOf("va", "cho", "cac", "ho", "tro", "tinh", "nguyen", "chien", "dich")

private fun needsTranslation(source: String, target: String): Boolean {
    val words = word.findAll(source.lowercase(Locale.ROOT)).map { it.value }.toList()
    val hasVietnamese = vietnameseLetters.containsMatchIn(source)
    return if (target == "en") hasVietnamese || words.count { it in unaccentedVietnamese } >= 2
    else words.count { it in englishWords } >= 2
}

@Composable
internal fun copy(source: String, vararg args: Any): String {
    val value = LocalLanguage.current.reviewed(source)
    return if (args.isEmpty()) value else Regex("""\{(\d+)\}""").replace(value) {
        args.getOrNull(it.groupValues[1].toInt())?.toString() ?: it.value
    }
}

@Composable
internal fun localizedContext(): Context {
    val context = LocalContext.current
    val configuration = LocalConfiguration.current
    val locale = LocalLanguage.current.locale
    return remember(context, configuration, locale) {
        ContextThemeWrapper(context, 0).apply {
            applyOverrideConfiguration(Configuration().apply { setLocale(Locale.forLanguageTag(locale)) })
        }
    }
}

// Only call this for fields already visible to the public on the website.
@Composable
internal fun publicCopy(source: String): String = translatedCopy(source, false)

// Work notes, schedules and incident reports must never enter the public translation endpoint.
@Composable
internal fun workCopy(source: String): String = translatedCopy(source, true)

@Composable
private fun translatedCopy(source: String, privateText: Boolean): String {
    val language = LocalLanguage.current
    language.reviewedPublic(source)?.let { return it }
    if (source.isBlank()) return source
    val target = language.locale
    val parts = remember(source) {
        prose.findAll(source).flatMap { line ->
            sequence {
                var rest = line.value
                while (rest.length > 1750) {
                    val boundary = rest.lastIndexOf(' ', 1750).takeIf { it > 0 }
                        ?: if (rest[1749].isHighSurrogate()) 1749 else 1750
                    yield(rest.substring(0, boundary))
                    rest = rest.substring(boundary)
                }
                yield(rest)
            }
        }.toList()
    }
    val candidates = remember(parts, target, privateText) {
        parts.map(String::trim).filter {
            needsTranslation(it, target) || privateText && target == "vi" &&
                !vietnameseLetters.containsMatchIn(it) && word.findAll(it).any { token -> token.value.length > 2 }
        }.toSet()
    }
    DisposableEffect(language, target, privateText, candidates) {
        val stop = language.observe(candidates, target, privateText)
        onDispose { stop() }
    }
    LaunchedEffect(language, target, privateText, candidates, language.retryVersion) {
        candidates.forEach { language.enqueue(it, target, privateText) }
    }
    return parts.joinToString("") { part ->
        val core = part.trim()
        if (core !in candidates) part else language.translated(core, privateText)?.let { part.replaceFirst(core, it) } ?: part
    }
}

@Composable
internal fun LanguageSwitch(onPhoto: Boolean = false) {
    val language = LocalLanguage.current
    val label = copy("Chọn ngôn ngữ")
    val track = if (onPhoto) Color.Black.copy(alpha = .28f) else Color(0xFFF1EDE5)
    Row(
        Modifier
            .background(track, RoundedCornerShape(50))
            .padding(3.dp)
            .semantics { contentDescription = label }
    ) {
        listOf("vi", "en").forEach { option ->
            val active = language.locale == option
            val chipColor by animateColorAsState(
                targetValue = if (active) (if (onPhoto) Color(0xFFFFFBF4) else MaterialTheme.colorScheme.primary) else Color.Transparent,
                animationSpec = tween(220), label = "language-chip"
            )
            val textColor by animateColorAsState(
                targetValue = when {
                    active && onPhoto -> Forest
                    active -> MaterialTheme.colorScheme.onPrimary
                    onPhoto -> Color.White.copy(alpha = .86f)
                    else -> MaterialTheme.colorScheme.onSurfaceVariant
                }, animationSpec = tween(220), label = "language-text"
            )
            MaterialText(
                option.uppercase(Locale.ROOT),
                Modifier
                    .widthIn(min = 42.dp)
                    .background(chipColor, RoundedCornerShape(50))
                    .clickable { language.select(option) }
                    .padding(horizontal = 11.dp, vertical = 7.dp)
                    .semantics { selected = active },
                color = textColor,
                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                textAlign = TextAlign.Center,
                style = MaterialTheme.typography.labelMedium
            )
        }
    }
}

@Composable
internal fun Text(
    text: String,
    modifier: Modifier = Modifier,
    color: Color = Color.Unspecified,
    fontStyle: FontStyle? = null,
    fontWeight: FontWeight? = null,
    fontFamily: FontFamily? = null,
    maxLines: Int = Int.MAX_VALUE,
    style: TextStyle = androidx.compose.material3.LocalTextStyle.current
) = MaterialText(copy(text), modifier, color, fontStyle = fontStyle, fontWeight = fontWeight, fontFamily = fontFamily,
    maxLines = maxLines, style = style)
