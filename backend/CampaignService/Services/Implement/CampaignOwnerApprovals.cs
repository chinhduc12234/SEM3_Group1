using System.Globalization;
using CampaignService.Contracts;
using CampaignService.Data;
using Microsoft.EntityFrameworkCore;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    private static readonly string[] ApprovalAuditActions =
    [
        "SUBMIT", "SUBMISSION_UPDATED", "APPROVE", "REJECT", "REQUEST_CHANGES", "ASSIGN_TEAM",
        FinalSubmitAction, "FINAL_APPROVE", "FINAL_REJECT", "PUBLISH", "SAVE_OPERATIONS", "APPROVE_EXTRA_DAY",
        ScheduleProposal, ScheduleApprove, ScheduleReject, "LAUNCH_OPERATIONS", "LAUNCH_FINANCE", "LAUNCH_STARTED",
        CloseoutBegan, CloseoutSubmitted, CloseoutReturned, CloseoutApproved, OperationalCompletionAudit, LifecycleChanged,
        IncidentRecorded, IncidentDecision
    ];

    public async Task<OwnerApprovalPage> OwnerApprovals(Guid organizationId, Guid actor, string? search, string? kind, string state,
        bool oldestFirst, int page, CancellationToken ct)
    {
        await access.Require(organizationId, actor, ["OWNER"], ct);
        var campaigns = repository.Query.AsNoTracking().Where(row => row.OrganizationId == organizationId);
        var now = DateTimeOffset.UtcNow;
        var members = (await access.Members(organizationId, ct)).ToDictionary(member => member.UserId, member => member.FullName);
        var records = await campaigns
            .Include(row => row.Reviews.Where(review => ApprovalAuditActions.Contains(review.Action) ||
                review.Action.StartsWith("FINAL_RETURN_")))
            .AsSplitQuery().ToArrayAsync(ct);
        var rows = records.SelectMany(campaign => ApprovalRows(campaign, actor, members, now))
            .Where(row => row.Kind == kind || kind is null)
            .Where(row => string.IsNullOrWhiteSpace(search) ||
                CultureInfo.GetCultureInfo("vi-VN").CompareInfo.IndexOf(row.Title, search.Trim(),
                    CompareOptions.IgnoreCase | CompareOptions.IgnoreNonSpace) >= 0)
            .ToArray();
        var visible = rows.Where(row => (row.ResolvedAt is null) == (state == "PENDING"));
        var ordered = oldestFirst
            ? visible.OrderBy(row => row.ResolvedAt ?? row.RequestedAt)
            : visible.OrderByDescending(row => row.ResolvedAt ?? row.RequestedAt);
        const int pageSize = 15;
        return new(ordered.ThenBy(row => row.Id, StringComparer.Ordinal).Skip((page - 1) * pageSize).Take(pageSize).ToArray(),
            visible.Count(), rows.Count(row => row.ResolvedAt is null && row.CanAct), page, pageSize);
    }

    private static IEnumerable<OwnerApprovalRow> ApprovalRows(Campaign campaign, Guid actor,
        IReadOnlyDictionary<Guid, string> members, DateTimeOffset now)
    {
        var history = campaign.Reviews.OrderBy(row => row.CreatedAt).ThenBy(row => row.Id).ToArray();
        CampaignReview? Latest(params string[] actions) => history.LastOrDefault(row => actions.Contains(row.Action));
        OwnerApprovalRow Create(string kind, CampaignReview? request, string state = "PENDING", CampaignReview? decision = null,
            string? key = null, bool canAct = true, DateTimeOffset? requestedAt = null)
        {
            var since = request?.CreatedAt ?? requestedAt ?? campaign.CreatedAt;
            var memberId = request?.ActorId ?? campaign.CreatedBy;
            var priority = decision is not null ? "NORMAL" : kind is "SCHEDULE" or "START" or "LIFECYCLE" or "INCIDENT" ? "HIGH"
                : now - since >= TimeSpan.FromDays(3) ? "OVERDUE" : "NORMAL";
            return new(key ?? (decision?.Id ?? request?.Id)?.ToString() ?? $"{campaign.Id}-{kind}", campaign.Id,
                campaign.Title, kind, state, members.GetValueOrDefault(memberId), since, decision?.CreatedAt,
                priority, decision is null && canAct);
        }

        var stage = OwnerStage(campaign);
        switch (stage)
        {
            case "PENDING_REVIEW":
            case "PENDING_CONCEPT_APPROVAL":
                var proposal = Latest("SUBMIT", "SUBMISSION_UPDATED");
                yield return Create("CONCEPT", proposal, canAct: campaign.CreatedBy != actor);
                break;
            case "CONCEPT_APPROVED":
                yield return Create("ASSIGNMENT", Latest("APPROVE"));
                break;
            case FinalPending:
                yield return Create("FINAL", Latest(FinalSubmitAction));
                break;
            case FinalApproved:
                yield return Create("PUBLICATION", Latest("FINAL_APPROVE"));
                break;
            case "CLOSEOUT_REVIEW":
                var closeout = Latest(CloseoutSubmitted);
                yield return Create("CLOSEOUT", closeout, canAct: closeout?.ActorId != actor);
                break;
        }

        if (stage == "PLANNING" && campaign.OperationsPlan is not null)
            foreach (var day in ReadOperationsPlan(campaign).Days.Where(day => !IsApprovedExecutionDay(day)))
                yield return Create("EXTRA_DAY", Latest("SAVE_OPERATIONS"), key: $"{campaign.Id}-{day.Id}");

        if (campaign.Status == "PUBLISHED" && campaign.StartedAt is null && stage != "CANCELLED" &&
            PendingScheduleChange(campaign) is { } schedule)
            yield return Create("SCHEDULE", history.FirstOrDefault(row => row.Id == schedule.Id), canAct: schedule.RequestedBy != actor,
                key: schedule.Id.ToString(), requestedAt: schedule.RequestedAt);

        if (campaign.Status == "PUBLISHED" && campaign.StartedAt is null && campaign.LifecycleStatus is null &&
            campaign.LaunchConfirmations is not null && Latest("LAUNCH_OPERATIONS") is not null && Latest("LAUNCH_FINANCE") is not null)
            yield return Create("START", Latest("LAUNCH_OPERATIONS", "LAUNCH_FINANCE"), state: "CHECK_REQUIRED",
                canAct: false, key: $"{campaign.Id}-start");

        var incidentReviews = history.Where(row => row.Action == IncidentRecorded)
            .Select(row => (Review: row, Incident: System.Text.Json.JsonSerializer.Deserialize<CampaignIncident>(row.SubmittedSnapshot!, SnapshotJson)))
            .Where(row => row.Incident is not null).ToDictionary(row => row.Incident!.Id, row => row.Review);
        var incidentHistory = IncidentDecisions(campaign).ToLookup(row => row.IncidentId);
        if (stage is "RUNNING" or IncidentSuspended)
            foreach (var (id, review) in incidentReviews)
                if (stage == IncidentSuspended ? LatestSuspension(campaign)?.IncidentId == id : !incidentHistory.Contains(id))
                    yield return Create("INCIDENT", review, key: id.ToString());

        CampaignReview? conceptRequest = null, conceptApproval = null, finalRequest = null, finalApproval = null;
        CampaignReview? operationsRequest = null, closeoutRequest = null, startRequest = null;
        var scheduleRequests = new Dictionary<string, CampaignReview>();
        foreach (var review in history)
        {
            switch (review.Action)
            {
                case "SUBMIT":
                case "SUBMISSION_UPDATED": conceptRequest = review; break;
                case "APPROVE":
                case "REJECT":
                case "REQUEST_CHANGES":
                    yield return Create("CONCEPT", conceptRequest, review.Action, review);
                    if (review.Action == "APPROVE") conceptApproval = review;
                    break;
                case "ASSIGN_TEAM":
                    yield return Create("ASSIGNMENT", conceptApproval, "ASSIGNED", review); break;
                case FinalSubmitAction: finalRequest = review; break;
                case "FINAL_APPROVE":
                case "FINAL_REJECT":
                case var action when action.StartsWith("FINAL_RETURN_", StringComparison.Ordinal):
                    var result = review.Action == "FINAL_APPROVE" ? "APPROVE" : review.Action == "FINAL_REJECT" ? "REJECT" : "REQUEST_CHANGES";
                    yield return Create("FINAL", finalRequest, result, review);
                    if (review.Action == "FINAL_APPROVE") finalApproval = review;
                    break;
                case "PUBLISH": yield return Create("PUBLICATION", finalApproval, "PUBLISHED", review); break;
                case "SAVE_OPERATIONS": operationsRequest = review; break;
                case "APPROVE_EXTRA_DAY": yield return Create("EXTRA_DAY", operationsRequest, "APPROVE", review); break;
                case ScheduleProposal: scheduleRequests[review.Id.ToString()] = review; break;
                case ScheduleApprove:
                case ScheduleReject:
                    yield return Create("SCHEDULE", scheduleRequests.GetValueOrDefault(review.SubmittedSnapshot ?? ""),
                        review.Action == ScheduleApprove ? "APPROVE" : "REJECT", review);
                    break;
                case "LAUNCH_OPERATIONS":
                case "LAUNCH_FINANCE": startRequest = review; break;
                case "LAUNCH_STARTED": yield return Create("START", startRequest, "STARTED", review); break;
                case CloseoutSubmitted: closeoutRequest = review; break;
                case CloseoutReturned:
                case CloseoutApproved:
                    yield return Create("CLOSEOUT", closeoutRequest, review.Action == CloseoutApproved ? "APPROVE" : "REQUEST_CHANGES", review);
                    break;
                case LifecycleChanged: yield return Create("LIFECYCLE", review, "RECORDED", review); break;
            }
        }
    }
}
