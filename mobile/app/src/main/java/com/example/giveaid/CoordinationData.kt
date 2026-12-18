package com.example.giveaid

import kotlinx.coroutines.async
import kotlinx.coroutines.coroutineScope
import org.json.JSONArray
import org.json.JSONObject

private const val ROLE = "VOLUNTEER_COORDINATOR"

internal suspend fun mobileWorkspaces(api: Gateway): List<JSONObject> {
    val memberships = api.get("/api/organizations/workspaces/mine") as JSONArray
    return mobileMemberships(memberships)
}

internal fun mobileMemberships(memberships: JSONArray): List<JSONObject> =
    (0 until memberships.length()).map(memberships::getJSONObject).filter { space ->
        hasWorkspaceRole(space, "STAFF") || hasWorkspaceRole(space, ROLE)
    }

internal fun hasWorkspaceRole(space: JSONObject, role: String): Boolean {
    val roles = space.getJSONArray("roles")
    return (0 until roles.length()).any { roles.getString(it) == role }
}

internal fun coordinatorMemberships(memberships: JSONArray): List<JSONObject> =
    (0 until memberships.length()).map(memberships::getJSONObject).filter { space ->
        val roles = space.getJSONArray("roles")
        (0 until roles.length()).any { roles.getString(it) == ROLE }
    }

internal suspend fun coordinatorPrograms(api: Gateway, org: String) = coroutineScope {
    async {
        buildList {
            var page = 1
            do {
                // The coordinator needs the assigned campaign as soon as it enters
                // planning, including the approval stages before publication/start.
                val data = api.get("/api/campaigns/organization/$org?assignedRole=$ROLE&page=$page&pageSize=100") as JSONObject
                val rows = data.rows("items")
                addAll(rows)
                page++
            } while (rows.isNotEmpty() && size < data.optInt("totalCount"))
        }
    }.await().distinctBy { it.getString("id") }.sortedBy {
        when (it.text("managementStage")) {
            "RUNNING" -> 0
            "RECRUITING", "PLANNING" -> 1
            else -> 2
        }
    }
}

internal data class Stage(val day: JSONObject, val work: JSONObject, val team: JSONObject?) {
    val id = work.getString("id")
    val key = team?.text("id").orEmpty() + "/" + id
    val status = work.text("status").ifEmpty { "PENDING" }
    val open = status == "PENDING" || status == "IN_PROGRESS"
    val time = listOf(work.text("start"), work.text("end")).filter(String::isNotBlank).joinToString(" – ") { it.take(5) }
    val place = work.text("location").ifBlank { day.text("location") }
}

internal class Schedule(val root: String, val view: JSONObject, val planning: Boolean,
                        val changes: List<JSONObject>, val reports: List<JSONObject>) {
    val version = view.getString("version")
    val started = view.text("startedAt").isNotBlank()
    val running = view.text("status") == "IN_PROGRESS" && started

    fun canReport(stage: Stage) = running && stage.status != "CANCELLED"
    val stages = buildList {
        fun collect(days: List<JSONObject>, team: JSONObject?) {
            days.forEach { day -> day.rows("activities").forEach { add(Stage(day, it, team)) } }
        }
        if (view.optBoolean("teamExecutionEnabled")) {
            view.rows("teams").forEach { collect(it.rows("days"), it) }
        } else collect((view.optJSONObject("plan") ?: view).rows("days"), null)
    }.sortedWith(compareBy({ it.day.text("date") }, { it.time }))
    fun changesFor(stage: Stage) = changes.filter { it.optJSONObject("before")?.text("activityId") == stage.id }
}

internal suspend fun readSchedule(api: Gateway, campaign: JSONObject): Schedule = coroutineScope {
    val root = "/api/campaigns/" + campaign.getString("id")
    // Before publication, the operations endpoint is the source of the approved
    // working plan. The execution endpoint is only available after publication.
    val planning = campaign.text("status") != "PUBLISHED"
    val reports = async { api.get("$root/operations/photo-reports").rows() }
    val view = if (planning) api.get("$root/operations") as JSONObject else {
        val teams = api.get("$root/team-execution") as JSONObject
        if (teams.optBoolean("teamExecutionEnabled")) teams else api.get("$root/execution") as JSONObject
    }
    val changes = if (view.text("startedAt").isBlank()) emptyList() else api.get("$root/execution/changes").rows()
    Schedule(root, view, planning, changes, reports.await())
}
