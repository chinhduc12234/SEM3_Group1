package com.example.giveaid

import org.junit.Assert.*
import org.junit.Test
import java.math.BigDecimal

class StaffIntakeTest {
    @Test fun normalizesOnlyDeliveryUuid() {
        assertEquals("12345678-abcd-1234-abcd-123456789abc", intakeAppointmentId(" 12345678-ABCD-1234-ABCD-123456789ABC "))
        for (invalid in listOf("", "giveaid:sandbox-payment:fake", "https://example.com/12345678-abcd-1234-abcd-123456789abc", "12345678")) {
            assertThrows(IllegalArgumentException::class.java) { intakeAppointmentId(invalid) }
        }
    }

    @Test fun quantityRespectsPrecisionAndRemaining() {
        val remaining = BigDecimal("2.50")
        assertEquals(BigDecimal("1.25"), intakeQuantity("1,25", remaining))
        assertNotNull(intakeQuantity("2.50", remaining))
        for (invalid in listOf("0", "-1", "2.51", "0.001", "a", "NaN", "1e100")) assertNull(intakeQuantity(invalid, remaining))
    }
}
