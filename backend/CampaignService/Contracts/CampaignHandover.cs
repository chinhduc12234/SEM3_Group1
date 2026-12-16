using System.ComponentModel.DataAnnotations;

namespace CampaignService.Contracts;

public sealed record CampaignHandoverRequest([Required, MaxLength(24)] string Version, Guid AssignmentId, Guid NewUserId,
    [Required, StringLength(500, MinimumLength = 5)] string Reason);
public sealed record CurrentCampaignLead(Guid Id, Guid UserId, string FullName, string Role, bool IsPrimary, bool IsEligible);
public sealed record HandoverCandidate(Guid UserId, string FullName, string[] Roles);
public sealed record CampaignHandoverEntry(Guid OldUserId, string OldName, Guid NewUserId,
    string NewName, string Role, bool IsPrimary, string Reason, Guid ActorId, DateTimeOffset ChangedAt);
public sealed record CampaignHandoverView(string Version, bool CanChange, CurrentCampaignLead[] Assignments,
    HandoverCandidate[] Candidates, CampaignHandoverEntry[] History);
