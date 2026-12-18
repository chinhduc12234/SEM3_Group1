package com.example.giveaid

import android.graphics.Bitmap
import android.app.DatePickerDialog
import android.content.res.Configuration
import android.view.ContextThemeWrapper
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class StaffDashboardTest {
    @Test fun staffAndCoordinatorMembershipsAreRoutedToWorkspaces() {
        val staff = json("roles" to JSONArray(listOf("STAFF")))
        val coordinator = json("roles" to JSONArray(listOf("VOLUNTEER_COORDINATOR")))
        val public = json("roles" to JSONArray(listOf("OWNER")))
        assertEquals(listOf(staff, coordinator), mobileMemberships(JSONArray(listOf(public, staff, coordinator))))
    }

    @Test(expected = org.json.JSONException::class)
    fun invalidMembershipFailsClosed() { mobileMemberships(JSONArray().put(JSONObject())) }

    @Test fun uploadedQrImageDecodesUserAppointmentCode() {
        val id = "12345678-abcd-1234-abcd-123456789abc"
        val matrix = QRCodeWriter().encode(id, BarcodeFormat.QR_CODE, 320, 320)
        val colors = IntArray(320 * 320) { i -> if (matrix[i % 320, i / 320]) android.graphics.Color.BLACK else android.graphics.Color.WHITE }
        val bitmap = Bitmap.createBitmap(colors, 320, 320, Bitmap.Config.ARGB_8888)
        try { assertEquals(id, intakeAppointmentId(decodeQrImage(encodePhoto(bitmap)))) }
        finally { bitmap.recycle() }
    }

    @Test fun essentialStaffLabelsTranslate() {
        val assets = InstrumentationRegistry.getInstrumentation().targetContext.assets
        val copy = JSONObject(assets.open("giveaid-en.json").bufferedReader().use { it.readText() })
        for (key in listOf("Nhân viên", "Công việc của tôi", "Danh bạ nội bộ", "Quét mã QR lịch giao", "Tải ảnh mã QR", "Tiếp nhận thành công!", "{0} chương trình được giao", "Nhóm Cộng đồng Give-AID (Nội bộ)")) {
            assertNotEquals(key, copy.getString(key))
            assertEquals(Regex("\\{[0-9]+\\}").findAll(key).map { it.value }.toList(), Regex("\\{[0-9]+\\}").findAll(copy.getString(key)).map { it.value }.toList())
        }
    }

    @Test fun localizedDateDialogKeepsActivityWindowToken() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                val context = ContextThemeWrapper(activity, 0).apply {
                    applyOverrideConfiguration(Configuration().apply { setLocale(java.util.Locale.ENGLISH) })
                }
                val dialog = DatePickerDialog(context, null, 2026, 11, 18)
                dialog.show()
                assertTrue(dialog.isShowing)
                dialog.dismiss()
            }
        }
    }
}
