namespace OrganizationService.Data;

public sealed class OrganizationFeedback
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OrganizationId { get; set; }
    public Guid ReporterId { get; set; }
    public Guid RequestId { get; set; }
    public string Category { get; set; } = "";
    public string? SubmittedCategory { get; set; }
    public string Subject { get; set; } = "";
    public string Description { get; set; } = "";
    public Guid? AssignedTo { get; set; }
    public string State { get; set; } = "NEW";
    public string? Resolution { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
    public byte[] Version { get; set; } = [];
}
