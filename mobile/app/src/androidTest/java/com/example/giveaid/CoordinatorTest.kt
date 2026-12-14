package com.example.giveaid

import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class CoordinatorTest {
    @Test fun onlyCoordinatorMembershipsAreEligible() {
        val regular = json("roles" to JSONArray(listOf("STAFF", "OWNER")))
        val dual = json("roles" to JSONArray(listOf("STAFF", "VOLUNTEER_COORDINATOR")))
        assertTrue(coordinatorMemberships(JSONArray().put(regular)).isEmpty())
        assertEquals(listOf(dual), coordinatorMemberships(JSONArray().put(regular).put(dual)))
    }

    @Test(expected = org.json.JSONException::class)
    fun malformedMembershipCannotOpenPublicNavigation() {
        coordinatorMemberships(JSONArray().put(JSONObject()))
    }

    @Test fun activitiesAreDistinctPerTeamAndShareScheduleChanges() {
        val work = json("id" to "a", "status" to "IN_PROGRESS", "start" to "08:30:00")
        val day = json("id" to "d", "activities" to JSONArray().put(work))
        val teams = listOf("first", "second").map { json("id" to it, "days" to JSONArray().put(day)) }
        val view = json("version" to "v", "teamExecutionEnabled" to true, "teams" to JSONArray(teams))
        val change = json("before" to json("activityId" to "a"), "status" to "PENDING")
        val board = Schedule("", view, false, listOf(change), emptyList())
        assertEquals(2, board.stages.distinctBy { it.key }.size)
        assertTrue(board.stages.all { it.open && it.time == "08:30" && board.changesFor(it) == listOf(change) })
    }

    @Test fun legacyAndPlanningSchedulesHaveNoTeam() {
        val work = json("id" to "a", "status" to "COMPLETED")
        val days = JSONArray().put(json("id" to "d", "activities" to JSONArray().put(work)))
        val plan = json("version" to "v", "days" to days)
        for (planning in listOf(true, false)) {
            val data = if (planning) json("version" to "v", "plan" to plan) else plan
            val stage = Schedule("", data, planning, emptyList(), emptyList()).stages.single()
            assertNull(stage.team)
            assertFalse(stage.open)
        }
    }

    @Test fun fieldReportsRequireRunningCampaignAndNonCancelledStage() {
        fun board(status: String, startedAt: String? = null, planning: Boolean = false) = Schedule(
            "", json("version" to "v", "status" to status, "startedAt" to startedAt), planning, emptyList(), emptyList()
        )
        val scheduled = Stage(JSONObject(), json("id" to "a", "status" to "PENDING"), null)
        val cancelled = Stage(JSONObject(), json("id" to "b", "status" to "CANCELLED"), null)
        val startedAt = "2026-08-11T00:00:00Z"

        assertFalse(board("PENDING", planning = true).canReport(scheduled))
        assertFalse(board("PENDING").canReport(scheduled))
        assertFalse(board("IN_PROGRESS").canReport(scheduled))
        assertTrue(board("IN_PROGRESS", startedAt).canReport(scheduled))
        assertFalse(board("IN_PROGRESS", startedAt).canReport(cancelled))
        assertFalse(board("COMPLETED", startedAt).canReport(scheduled))
    }

    @Test fun translatedLabelsRetainAllArguments() {
        val assets = InstrumentationRegistry.getInstrumentation().targetContext.assets
        val strings = JSONObject(assets.open("giveaid-en.json").bufferedReader().use { it.readText() })
        val placeholders = Regex("""\{[0-9]+\}""")
        fun args(text: String) = placeholders.findAll(text).map { it.value }.sorted().toList()
        listOf("Điều phối", "Xong", "Báo cáo sự cố", "Đề xuất đổi lịch", "Đề xuất hủy chặng",
            "Cập nhật tình hình", "Lịch điều phối", "{0}/{1} chặng đã xong", "{0}/{1} đã xếp · {2} đã xác nhận",
            "Tình nguyện viên", "Duyệt và phân nhóm", "Chụp ảnh", "Chọn ảnh").forEach { key ->
            val value = strings.getString(key)
            assertNotEquals(key, value)
            assertEquals(args(key), args(value))
        }
    }
}
