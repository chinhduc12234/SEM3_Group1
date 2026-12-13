namespace OrganizationService.Data;

public sealed class CommunityPost
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid OrganizationId { get; set; }
    public Organization Organization { get; set; } = null!;
    public string Body { get; set; } = "";
    public DateTimeOffset PublishedAt { get; set; } = DateTimeOffset.UtcNow;
    public string? ImageType { get; set; }
    public byte[]? Image { get; set; }
    public List<CommunityPostImage> AdditionalImages { get; set; } = [];
    public List<CommunityLike> Likes { get; set; } = [];
    public List<CommunityComment> Comments { get; set; } = [];
}

public sealed class CommunityPostImage
{
    public Guid PostId { get; set; }
    public int Position { get; set; }
    public string ContentType { get; set; } = "";
    public byte[] Bytes { get; set; } = [];
}

public sealed class CommunityFollow
{
    public Guid UserId { get; set; }
    public Guid OrganizationId { get; set; }
}

public sealed class CommunityLike
{
    public Guid PostId { get; set; }
    public Guid UserId { get; set; }
}

public sealed class CommunityComment
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid PostId { get; set; }
    public string AuthorName { get; set; } = "";
    public string Body { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
