package com.example.giveaid

import androidx.compose.runtime.*
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay

internal class ServerData<T> {
    var result by mutableStateOf<Result<T>?>(null)
        internal set
    var refreshing by mutableStateOf(false)
        internal set
    var revision by mutableIntStateOf(0)
        private set

    fun refresh() {
        refreshing = true
        revision++
    }
}

@Composable
internal fun <T> rememberServerData(
    vararg keys: Any?,
    live: Boolean = true,
    fetch: suspend () -> T
): ServerData<T> {
    val lifecycle = LocalLifecycleOwner.current.lifecycle
    val state = remember(keys.toList(), live) { ServerData<T>() }
    val request by rememberUpdatedState(fetch)
    LaunchedEffect(state, state.revision, lifecycle) {
        suspend fun load() {
            state.result = try {
                Result.success(request())
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (failure: Exception) {
                Result.failure(failure)
            } finally {
                state.refreshing = false
            }
        }
        if (live) {
            lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
                while (true) {
                    load()
                    delay(30_000)
                }
            }
        } else {
            state.result = null
            load()
        }
    }
    return state
}
