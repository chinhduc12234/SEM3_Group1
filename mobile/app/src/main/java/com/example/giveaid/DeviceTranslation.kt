package com.example.giveaid

import com.google.android.gms.tasks.Task
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.TranslatorOptions
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException

internal suspend fun translateOnDevice(texts: List<String>, target: String): List<String?> {
    val translator = Translation.getClient(
        TranslatorOptions.Builder()
            .setSourceLanguage(if (target == "en") "vi" else "en")
            .setTargetLanguage(target)
            .build()
    )
    try {
        val downloaded = withTimeoutOrNull(90_000) {
            translator.downloadModelIfNeeded().awaitResult()
            true
        }
        if (downloaded != true) return List(texts.size) { null }
        return texts.map { text ->
            try {
                withTimeoutOrNull(15_000) { translator.translate(text).awaitResult() }
                    ?.trim()?.takeIf { it.isNotEmpty() && it != text }
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                null
            }
        }
    } finally {
        translator.close()
    }
}

private suspend fun <T> Task<T>.awaitResult(): T = suspendCancellableCoroutine { continuation ->
    addOnCompleteListener { result ->
        when {
            result.isCanceled -> continuation.cancel()
            result.isSuccessful -> continuation.resume(result.result)
            else -> continuation.resumeWithException(result.exception ?: IllegalStateException("Translation task failed"))
        }
    }
}
