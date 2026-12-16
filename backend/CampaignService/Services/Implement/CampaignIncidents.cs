using System.Text.Json;
using CampaignService.Contracts;
using CampaignService.Data;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    private const string IncidentRecorded = "CAMPAIGN_INCIDENT_RECORDED";
    private const string IncidentAssessment = "CAMPAIGN_INCIDENT_ASSESSMENT";
    private const string IncidentDecision = "CAMPAIGN_INCIDENT_DECISION";
    private const string IncidentSuspended = "SUSPENDED";
    private const string IncidentTerminated = "TERMINATED";
    private sealed record IncidentAccess(string[] Departments, bool Owner)
    {
        public bool CanOpenEvidence => Owner || Departments.Contains("CAMPAIGN_MANAGER") || Departments.Contains(OperationsRole);
    }

    public async Task<CampaignIncidentsView> Incidents(Guid id, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var departments = await IncidentDepartments(campaign, actor, ct);
        return IncidentView(campaign, departments);
    }

    public async Task<CampaignIncidentImpact> IncidentImpact(Guid id, Guid incidentId, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        await IncidentDepartments(campaign, actor, ct);
        var incident = ReadIncidents(campaign).SingleOrDefault(row => row.Id == incidentId)
            ?? throw new ApiException(404, "Không tìm thấy sự cố.");
        var days = ApprovedExecutionDays(campaign);
        var groups = (ReadOperationsPlan(campaign).VolunteerGroups ?? []).Where(group =>
            days.Any(day => day.Activities.Any(activity => (incident.ActivityIds.Length == 0 || incident.ActivityIds.Contains(activity.Id)) &&
                group.CoversActivity(day.Id, activity.Id)))).Select(group => group.Id).ToArray();
        async Task<int?> ReadVolunteers()
        {
            if (groups.Length == 0) return 0;
            try { return (await ConfirmedOperationalVolunteers(id, groups, ct)).Select(row => row.UserId).Distinct().Count(); }
            catch (ApiException error) when (error.Status == 503) { return null; }
        }
        async Task<DonationCloseoutSnapshot?> ReadDonations()
        {
            if (OperationalWritesClosed(campaign) && LastCloseoutSubmission(campaign) is { } submission) return submission.Facts.Donations;
            try { return await CloseoutDonations(id, ct); }
            catch (ApiException error) when (error.Status == 503) { return null; }
        }
        var volunteers = ReadVolunteers();
        var donations = ReadDonations();
        await Task.WhenAll(volunteers, donations);
        var budget = ReadBudgetPlan(campaign);
        return new(await volunteers, budget is null ? 0 : Totals(budget).Estimated,
            (budget?.Expenses.Sum(row => row.ActualAmount ?? 0) ?? 0) + ReadUnplannedExpenses(campaign).Sum(row => row.Amount),
            await donations);
    }

    public async Task<CampaignIncidentsView> ReportIncident(Guid id, ReportCampaignIncident request, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var departments = await IncidentDepartments(campaign, actor, ct);
        Match(campaign, request.Version);
        if (OperationalWritesClosed(campaign)) throw new ApiException(409, "Chương trình đã gửi tổng kết hoặc đã đóng.");
        var now = DateTimeOffset.UtcNow;
        var description = request.Description.Trim();
        if (description.Length < 10 || request.OccurredAt < campaign.StartedAt || request.OccurredAt > now)
            throw new ApiException(400, "Nhập nội dung và thời điểm sự cố trong khoảng chương trình đã diễn ra.");
        var activities = IncidentActivities(campaign).Select(activity => activity.Id).ToHashSet();
        var affected = request.ActivityIds.Distinct().ToArray();
        if (affected.Any(activity => !activities.Contains(activity)))
            throw new ApiException(400, "Chọn hoạt động đã duyệt của chương trình.");
        if (request.EvidenceId is Guid proof && (!departments.CanOpenEvidence || !ReadTeamEvidence(campaign).Any(row =>
                row.Evidence.Id == proof && (affected.Length == 0 || affected.Contains(row.ActivityId)))))
            throw new ApiException(400, "Chọn minh chứng hiện trường thuộc phạm vi sự cố.");
        var incident = new CampaignIncident(Guid.NewGuid(), request.Kind, request.Severity, description, actor,
            request.OccurredAt, now, affected, [], [], request.EvidenceId);
        WriteIncident(campaign, actor, IncidentRecorded, incident);
        await repository.Save(ct);
        return IncidentView(campaign, departments);
    }

    public async Task<CampaignIncidentsView> AssessIncident(Guid id, Guid incidentId, SubmitIncidentAssessment request, Guid actor,
        CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var departments = await IncidentDepartments(campaign, actor, ct);
        if (!departments.Departments.Contains(request.Department)) throw new ApiException(403, "Bạn chưa được phân công báo cáo cho bộ phận này.");
        Match(campaign, request.Version);
        if (OperationalWritesClosed(campaign)) throw new ApiException(409, "Chương trình đã gửi tổng kết hoặc đã đóng.");
        var incident = ReadIncidents(campaign).SingleOrDefault(row => row.Id == incidentId)
            ?? throw new ApiException(404, "Không tìm thấy sự cố.");
        var assessment = request.Assessment.Trim();
        if (assessment.Length < 10) throw new ApiException(400, "Nhập đánh giá từ 10 ký tự trở lên.");
        var item = new CampaignIncidentAssessment(incident.Id, request.Department, assessment, actor, DateTimeOffset.UtcNow);
        WriteIncident(campaign, actor, IncidentAssessment, item);
        await repository.Save(ct);
        return IncidentView(campaign, departments);
    }

    public async Task<CampaignIncidentsView> DecideIncident(Guid id, Guid incidentId, DecideCampaignIncident request, Guid actor,
        CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        await access.Require(campaign.OrganizationId, actor, ["OWNER"], ct);
        EnsureExecutionStarted(campaign);
        Match(campaign, request.Version);
        if (ExecutionStatus(campaign) != "IN_PROGRESS") throw new ApiException(409, "Chương trình đã chuyển sang tổng kết.");
        var incident = ReadIncidents(campaign).SingleOrDefault(row => row.Id == incidentId)
            ?? throw new ApiException(404, "Không tìm thấy sự cố.");
        var reason = request.Reason.Trim();
        if (reason.Length < 10) throw new ApiException(400, "Nhập lý do quyết định từ 10 ký tự trở lên.");
        var suspension = LatestSuspension(campaign);
        var status = request.Action switch
        {
            "SUSPEND" when campaign.LifecycleStatus is null && incident.Decisions.Length == 0 => IncidentSuspended,
            "RESUME" when suspension?.IncidentId == incidentId => "RESUMED",
            "TERMINATE" when suspension?.IncidentId == incidentId => IncidentTerminated,
            _ => throw new ApiException(409, "Quyết định không phù hợp với tình trạng sự cố.")
        };
        var members = (await access.Members(campaign.OrganizationId, ct)).ToDictionary(member => member.UserId);
        var permissions = new IncidentAccess(AssignmentRoles.Where(role =>
            campaign.Assignments.Any(assignment => assignment.UserId == actor && assignment.Role == role &&
                assignment.RevokedAt is null && EligibleLead(assignment, members))).ToArray(), true);
        if (status == "RESUMED")
        {
            var timezone = TimeZoneInfo.FindSystemTimeZoneById(ReadConcept(campaign)?.Timezone ?? "Asia/Ho_Chi_Minh");
            var today = DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(DateTimeOffset.UtcNow, timezone).DateTime);
            if (campaign.EndDate < today || !HasUnfinishedActivities(campaign) ||
                AssignmentRoles.Any(role => !incident.Assessments.Any(report => report.Department == role &&
                    report.SubmittedAt >= suspension!.DecidedAt && campaign.Assignments.Any(assignment => assignment.Role == role &&
                        assignment.UserId == report.SubmittedBy && assignment.RevokedAt is null && EligibleLead(assignment, members)))))
                throw new ApiException(409, "Cần báo cáo mới từ ba bộ phận đang phụ trách và lịch còn hiệu lực để tiếp tục.");
        }

        var rosterPath = $"internal/launch/campaigns/{id}/roster";
        var fundsPath = $"internal/launch/campaigns/{id}/closeout";
        var recipientsPath = $"internal/launch/campaigns/{id}/lifecycle-recipients";
        using var deadline = CancellationTokenSource.CreateLinkedTokenSource(ct);
        deadline.CancelAfter(TimeSpan.FromSeconds(22));
        var token = deadline.Token;
        HoldLaunchRoster? rosterHold = null;
        DonationCloseoutHoldRequest? fundsHold = null;
        try
        {
            var roster = await LifecyclePeer<LaunchRoster>("launch-volunteer", rosterPath, null, token)
                ?? throw new ApiException(503, "Chưa đọc được bản chốt đội hình.");
            rosterHold = new(roster.Revision, Guid.NewGuid());
            await LifecyclePeer<object>("launch-volunteer", rosterPath + "/hold", rosterHold, token);
            fundsHold = new(Guid.NewGuid());
            await LifecyclePeer<object>("launch-donation", fundsPath + "/lifecycle-hold", fundsHold, token);
            var volunteers = LifecyclePeer<Guid[]>("launch-volunteer", recipientsPath, null, token);
            var donors = LifecyclePeer<Guid[]>("launch-donation", recipientsPath, null, token);
            var operational = OperationalRecipients(campaign, members, ApprovedExecutionDays(campaign), token);
            await Task.WhenAll(volunteers, donors, operational);

            var now = DateTimeOffset.UtcNow;
            campaign.LifecycleStatus = status == "RESUMED" ? null : status;
            if (status == IncidentTerminated)
            {
                CancelOpenIncidentWork(campaign, actor, now);
                WriteCloseout(campaign, actor, CloseoutBegan);
            }
            var notice = status switch
            {
                IncidentSuspended => "Chương trình đang tạm dừng. Theo dõi trang chiến dịch để biết cập nhật.",
                IncidentTerminated => "Chương trình đã kết thúc sớm và đang đối soát.",
                _ => "Chương trình đã tiếp tục theo lịch được duyệt."
            };
            Audit(campaign, actor, LifecycleChanged, snapshot:
                JsonSerializer.Serialize(new CampaignLifecycleView(status == "RESUMED" ? "ACTIVE" : status, notice, null, now), SnapshotJson));
            WriteIncident(campaign, actor, IncidentDecision, new CampaignIncidentDecision(incidentId, request.Action, reason, actor, now));
            if (status == IncidentSuspended)
            {
                var offices = (await operational).Where(item => AssignmentRoles.Contains(item.Value.Audience))
                    .ToDictionary(item => item.Key, item => item.Value);
                QueueOperationalNotices(campaign, offices, "INCIDENT_ASSESS", now);
            }
            foreach (var user in (await volunteers ?? []).Concat(await donors ?? []).Concat((await operational).Keys).Append(actor).Distinct())
            {
                var eventId = Guid.NewGuid();
                var item = new CampaignAssignmentEvent(eventId, campaign.OrganizationId, id, user, campaign.Title, [], LifecycleAction: status);
                db.AssignmentNotifications.Add(new CampaignNotification
                {
                    Id = eventId, Payload = JsonSerializer.Serialize(item, SnapshotJson), NextAttemptAt = now
                });
            }
            await repository.Save(token);
            return IncidentView(campaign, permissions);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            throw new ApiException(503, "Chưa cập nhật được trạng thái sự cố. Vui lòng tải lại hồ sơ rồi thử lại.");
        }
        finally
        {
            await Task.WhenAll(ReleaseLifecycleHold("launch-volunteer", rosterPath, rosterHold),
                ReleaseLifecycleHold("launch-donation", fundsPath, fundsHold));
        }
    }

    private static void CancelOpenIncidentWork(Campaign campaign, Guid actor, DateTimeOffset now)
    {
        const string note = "Chương trình kết thúc sớm theo quyết định xử lý sự cố.";
        var activities = ExecutionStates(campaign);
        if (UsesTeamExecution(campaign))
        {
            var states = ReadTeamExecutionStates(campaign);
            foreach (var lane in TeamExecutionLanes(campaign))
            foreach (var activity in lane.Days.SelectMany(day => day.Activities))
            {
                var state = states.GetValueOrDefault((lane.Id, activity.Id)) ?? new TeamActivityState(lane.Id, activity.Id, "OPEN");
                if (activities.GetValueOrDefault(activity.Id)?.Status == "CANCELLED" || state.Status is "COMPLETED" or "CANCELLED") continue;
                var changed = state with { Status = "CANCELLED", PreviousStatus = state.Status, ExceptionReason = note };
                Audit(campaign, actor, TeamExecutionAudit, snapshot: JsonSerializer.Serialize(changed, SnapshotJson));
            }
        }
        else
            foreach (var activity in IncidentActivities(campaign))
            {
                var previous = activities.GetValueOrDefault(activity.Id);
                if (previous?.Status is "COMPLETED" or "CANCELLED") continue;
                var changed = new ActivityExecutionState(activity.Id, "CANCELLED", previous?.StartedAt, null, note);
                Audit(campaign, actor, ActivityExecutionAudit, snapshot: JsonSerializer.Serialize(changed, SnapshotJson));
            }
        foreach (var change in ReadExecutionChanges(campaign).Where(change => change.Status == "PENDING"))
            SaveExecutionChange(campaign, actor, ChangeDecided, change with { Status = "REJECTED", DecidedBy = actor, DecidedAt = now });
    }

    private static CampaignIncidentDecision? LatestSuspension(Campaign campaign) => campaign.LifecycleStatus == IncidentSuspended
        ? IncidentDecisions(campaign).FirstOrDefault(row => row.Action == "SUSPEND") : null;

    private static IEnumerable<CampaignIncidentDecision> IncidentDecisions(Campaign campaign) =>
        campaign.Reviews.Where(row => row.Action == IncidentDecision)
            .OrderByDescending(row => row.CreatedAt).ThenByDescending(row => row.Id)
            .Select(row => JsonSerializer.Deserialize<CampaignIncidentDecision>(row.SubmittedSnapshot!, SnapshotJson))
            .OfType<CampaignIncidentDecision>();

    private static bool IncidentFieldWritesClosed(Campaign campaign) => campaign.LifecycleStatus is IncidentSuspended or IncidentTerminated;

    private static void EnsureIncidentFieldWritesOpen(Campaign campaign)
    {
        if (IncidentFieldWritesClosed(campaign)) throw new ApiException(409, "Cập nhật hiện trường đang bị khóa do sự cố.");
    }

    private async Task<IncidentAccess> IncidentDepartments(Campaign campaign, Guid actor, CancellationToken ct)
    {
        var permission = await access.Require(campaign.OrganizationId, actor, Readers, ct);
        var roles = AssignmentRoles.Where(role => HasAssignment(campaign, actor, permission, role)).ToArray();
        if (roles.Length == 0 && !permission.Roles.Contains("OWNER"))
            throw new ApiException(403, "Bạn chưa được phân công theo dõi sự cố của chương trình.");
        EnsureExecutionStarted(campaign);
        return new(roles, permission.Roles.Contains("OWNER"));
    }

    private static CampaignIncidentActivity[] IncidentActivities(Campaign campaign) =>
        ApprovedExecutionDays(campaign).SelectMany(day => day.Activities.Select(activity =>
            new CampaignIncidentActivity(activity.Id, day.Date, activity.Title))).ToArray();

    private static CampaignIncident[] ReadIncidents(Campaign campaign)
    {
        var assessments = campaign.Reviews.Where(row => row.Action == IncidentAssessment)
            .Select(row => JsonSerializer.Deserialize<CampaignIncidentAssessment>(row.SubmittedSnapshot!, SnapshotJson))
            .OfType<CampaignIncidentAssessment>().OrderByDescending(row => row.SubmittedAt).ToLookup(row => row.IncidentId);
        var decisions = IncidentDecisions(campaign).ToLookup(row => row.IncidentId);
        return campaign.Reviews.Where(row => row.Action == IncidentRecorded)
            .Select(row => JsonSerializer.Deserialize<CampaignIncident>(row.SubmittedSnapshot!, SnapshotJson))
            .OfType<CampaignIncident>().OrderByDescending(row => row.ReportedAt)
            .Select(row => row with { Assessments = assessments[row.Id].DistinctBy(item => item.Department).ToArray(),
                Decisions = decisions[row.Id].ToArray() }).ToArray();
    }

    private static CampaignIncidentsView IncidentView(Campaign campaign, IncidentAccess permission)
    {
        var incidents = ReadIncidents(campaign);
        var evidence = Array.Empty<CampaignIncidentEvidence>();
        if (permission.CanOpenEvidence)
        {
            var referenced = incidents.Select(row => row.EvidenceId).OfType<Guid>().ToHashSet();
            var available = ReadTeamEvidence(campaign).OrderByDescending(row => row.Evidence.SentAt)
                .Select(row => new CampaignIncidentEvidence(row.Evidence.Id, row.TeamId, row.ActivityId, row.Evidence.SentAt)).ToArray();
            evidence = available.Take(100).Concat(available.Where(row => referenced.Contains(row.Id))).DistinctBy(row => row.Id).ToArray();
        }
        return new(Convert.ToBase64String(campaign.Version), !OperationalWritesClosed(campaign),
            OperationalWritesClosed(campaign) ? [] : permission.Departments, IncidentActivities(campaign), incidents,
            permission.Owner && ExecutionStatus(campaign) == "IN_PROGRESS", campaign.LifecycleStatus, LatestSuspension(campaign)?.IncidentId,
            evidence);
    }

    private static void WriteIncident<T>(Campaign campaign, Guid actor, string action, T entry)
    {
        campaign.UpdatedAt = DateTimeOffset.UtcNow;
        Audit(campaign, actor, action, snapshot: JsonSerializer.Serialize(entry, SnapshotJson));
    }
}
