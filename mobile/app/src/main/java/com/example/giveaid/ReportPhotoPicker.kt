package com.example.giveaid

import android.Manifest
import android.content.pm.PackageManager
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import java.io.File

@Composable
internal fun ReportPhotoPicker(state: FormState, update: (ByteArray) -> Unit) {
    val context = LocalContext.current
    var pending by rememberSaveable { mutableStateOf("") }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { ok ->
        if (pending.isNotBlank()) {
            val file = File(pending)
            pending = ""
            if (!ok) file.delete() else state.run {
                try { update(compressPhoto(context, android.net.Uri.fromFile(file))) }
                finally { file.delete() }
            }
        }
    }
    fun capture() {
        try {
            val folder = File(context.cacheDir, "reports").apply { mkdirs() }
            val file = File.createTempFile("capture", ".jpg", folder)
            pending = file.path
            camera.launch(FileProvider.getUriForFile(context, context.packageName + ".reports", file))
        } catch (_: Exception) {
            if (pending.isNotBlank()) File(pending).delete()
            pending = ""
            state.run { throw IllegalArgumentException("Thiết bị không mở được máy ảnh. Hãy chọn ảnh có sẵn.") }
        }
    }
    val permission = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        if (it) capture() else state.run { throw IllegalArgumentException("Hãy cấp quyền máy ảnh hoặc chọn ảnh có sẵn.") }
    }
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        PickImage({ uri -> state.run { update(compressPhoto(context, uri)) } }, !state.busy)
        OutlinedButton({
            if (context.checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) capture()
            else permission.launch(Manifest.permission.CAMERA)
        }, enabled = !state.busy) { Text("Chụp ảnh") }
    }
}
