using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace DonationService.Data;

public sealed class DonationRecord
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CampaignId { get; set; }
    public Guid BudgetItemId { get; set; }
    public Guid DonorUserId { get; set; }
    public Guid? RequestId { get; set; }
    public bool PublishDonorName { get; set; }
    public string DonorName { get; set; } = "";
    public string DonorEmail { get; set; } = "";
    public string CampaignTitle { get; set; } = "";
    public string TargetName { get; set; } = "";
    public string? PayerAccountLast4 { get; set; }
    public decimal Amount { get; set; }
    public string PaymentMethod { get; set; } = "SIMULATED_QR";
    public string Status { get; set; } = "PENDING";
    public string Reference { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? ConfirmedAt { get; set; }
}

public sealed class SandboxOtpChallenge
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid DonationId { get; set; }
    public string CodeHash { get; set; } = "";
    public DateTimeOffset IssuedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset ExpiresAt { get; set; }
    public int FailedAttempts { get; set; }
    public DateTimeOffset? UsedAt { get; set; }
}

public sealed class DonationNotificationOutbox
{
    public Guid Id { get; set; }
    public string Payload { get; set; } = "";
    public string Route { get; set; } = "internal/notifications/donation-confirmed";
    public DateTimeOffset NextAttemptAt { get; set; } = DateTimeOffset.UtcNow;
    public int Attempts { get; set; }
    public DateTimeOffset? DeliveredAt { get; set; }
    public string? LastErrorCode { get; set; }
}

public sealed class InKindPledge
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid CampaignId { get; set; }
    public Guid BudgetItemId { get; set; }
    public Guid DonorUserId { get; set; }
    public string DonorName { get; set; } = "";
    public string DonorEmail { get; set; } = "";
    public string CampaignTitle { get; set; } = "";
    public string TargetName { get; set; } = "";
    public decimal Quantity { get; set; }
    public decimal ReceivedQuantity { get; set; }
    public string Unit { get; set; } = "";
    public string? Note { get; set; }
    public string Status { get; set; } = "PENDING";
    public Guid? ReviewedBy { get; set; }
    public DateTimeOffset? ReviewedAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? CompletedAt { get; set; }
    public Guid? PointId { get; set; }
    public DateTimeOffset? ScheduledAt { get; set; }
    public DateTimeOffset? ExpiresAt { get; set; }
    public Guid? SettlementBy { get; set; }
    public DateTimeOffset? SettlementAt { get; set; }
    public string? SettlementReason { get; set; }
}

public sealed class InKindReceipt
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid RequestId { get; set; }
    public string RequestHash { get; set; } = "";
    public Guid CampaignId { get; set; }
    public Guid PointId { get; set; }
    public Guid ReceiverUserId { get; set; }
    public Guid? ReversesReceiptId { get; set; }
    public string? ReversalReason { get; set; }
    public DateTimeOffset ReceivedAt { get; set; }
    public List<InKindReceiptLine> Lines { get; set; } = [];
}

public sealed class InKindReceiptLine
{
    public Guid Id { get; set; } = Guid.NewGuid();
    public Guid ReceiptId { get; set; }
    public Guid BudgetItemId { get; set; }
    public Guid? PledgeId { get; set; }
    public decimal Quantity { get; set; }
    public string? Note { get; set; }
    public InKindReceipt Receipt { get; set; } = null!;
}

public sealed class DonationLaunchGoodsHold
{
    public Guid CampaignId { get; set; }
    public Guid Token { get; set; }
    public DateTimeOffset ExpiresAt { get; set; }
}

public sealed class FundraisingClosure
{
    public Guid CampaignId { get; set; }
    public DateTimeOffset ClosedAt { get; set; } = DateTimeOffset.UtcNow;
}

public sealed class DonationDb(DbContextOptions<DonationDb> options) : DbContext(options)
{
    public DbSet<DonationLaunchGoodsHold> LaunchGoodsHolds => Set<DonationLaunchGoodsHold>();
    public DbSet<DonationRecord> Donations => Set<DonationRecord>();
    public DbSet<SandboxOtpChallenge> SandboxOtpChallenges => Set<SandboxOtpChallenge>();
    public DbSet<DonationNotificationOutbox> NotificationOutbox => Set<DonationNotificationOutbox>();
    public DbSet<InKindPledge> InKindPledges => Set<InKindPledge>();
    public DbSet<InKindReceipt> InKindReceipts => Set<InKindReceipt>();
    public DbSet<InKindReceiptLine> InKindReceiptLines => Set<InKindReceiptLine>();
    public DbSet<InKindHandover> InKindHandovers => Set<InKindHandover>();
    public DbSet<FundraisingClosure> FundraisingClosures => Set<FundraisingClosure>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<DonationLaunchGoodsHold>().HasKey(item => item.CampaignId);
        var donation = b.Entity<DonationRecord>();
        donation.ToTable("Donations", t => t.HasCheckConstraint("CK_Donations_Amount", "[Amount] > 0"));
        donation.HasIndex(x => new { x.CampaignId, x.Status, x.BudgetItemId });
        donation.HasIndex(x => new { x.DonorUserId, x.CreatedAt });
        donation.HasIndex(x => new { x.DonorUserId, x.CampaignId, x.RequestId }).IsUnique()
            .HasFilter("[RequestId] IS NOT NULL");
        donation.HasIndex(x => x.Reference).IsUnique();
        donation.Property(x => x.DonorName).HasMaxLength(200);
        donation.Property(x => x.DonorEmail).HasMaxLength(320);
        donation.Property(x => x.CampaignTitle).HasMaxLength(200);
        donation.Property(x => x.TargetName).HasMaxLength(200);
        donation.Property(x => x.PayerAccountLast4).HasMaxLength(4);
        donation.Property(x => x.Amount).HasPrecision(18, 2);
        donation.Property(x => x.PaymentMethod).HasMaxLength(30);
        donation.Property(x => x.Status).HasMaxLength(20);
        donation.Property(x => x.Reference).HasMaxLength(40);
        var otp = b.Entity<SandboxOtpChallenge>();
        otp.HasIndex(x => x.DonationId).IsUnique();
        otp.Property(x => x.CodeHash).HasMaxLength(64);
        var outbox = b.Entity<DonationNotificationOutbox>();
        outbox.HasIndex(x => x.NextAttemptAt);
        outbox.Property(x => x.Payload).HasColumnType("nvarchar(max)");
        outbox.Property(x => x.Route).HasMaxLength(100);
        outbox.Property(x => x.LastErrorCode).HasMaxLength(80);
        var pledge = b.Entity<InKindPledge>();
        pledge.Property(x => x.SettlementReason).HasMaxLength(1000);
        pledge.ToTable("InKindPledges", t => t.HasCheckConstraint("CK_InKindPledges_Quantity", "[Quantity] > 0 AND [ReceivedQuantity] >= 0 AND [ReceivedQuantity] <= [Quantity]"));
        pledge.HasIndex(x => new { x.CampaignId, x.BudgetItemId, x.Status });
        pledge.HasIndex(x => new { x.CampaignId, x.CreatedAt, x.Id }).IsDescending(false, true, true);
        pledge.HasIndex(x => new { x.DonorUserId, x.CreatedAt });
        pledge.HasIndex(x => new { x.CampaignId, x.PointId, x.Status, x.ScheduledAt });
        pledge.Property(x => x.Quantity).HasPrecision(18, 2);
        pledge.Property(x => x.ReceivedQuantity).HasPrecision(18, 2);
        pledge.Property(x => x.DonorName).HasMaxLength(200);
        pledge.Property(x => x.DonorEmail).HasMaxLength(320);
        pledge.Property(x => x.CampaignTitle).HasMaxLength(200);
        pledge.Property(x => x.TargetName).HasMaxLength(200);
        pledge.Property(x => x.Unit).HasMaxLength(40);
        pledge.Property(x => x.Note).HasMaxLength(1000);
        pledge.Property(x => x.Status).HasMaxLength(20);
        var receipt = b.Entity<InKindReceipt>();
        receipt.Property(x => x.ReversalReason).HasMaxLength(1000);
        receipt.HasIndex(x => x.ReversesReceiptId).IsUnique().HasFilter("[ReversesReceiptId] IS NOT NULL");
        receipt.Property(x => x.RequestHash).HasMaxLength(64);
        receipt.HasIndex(x => new { x.CampaignId, x.RequestId }).IsUnique();
        receipt.HasIndex(x => new { x.CampaignId, x.PointId, x.ReceivedAt });
        var receiptLine = b.Entity<InKindReceiptLine>();
        receiptLine.ToTable("InKindReceiptLines", table => table.HasCheckConstraint("CK_InKindReceiptLines_Quantity", "[Quantity] > 0"));
        receiptLine.Property(x => x.Quantity).HasPrecision(18, 2);
        receiptLine.Property(x => x.Note).HasMaxLength(500);
        receiptLine.HasOne(x => x.Receipt).WithMany(x => x.Lines).HasForeignKey(x => x.ReceiptId);
        receiptLine.HasOne<InKindPledge>().WithMany().HasForeignKey(x => x.PledgeId).OnDelete(DeleteBehavior.Restrict);
        var handover = b.Entity<InKindHandover>();
        handover.ToTable("InKindHandovers", table => table.HasCheckConstraint("CK_InKindHandovers_Quantity", "[Quantity] > 0"));
        handover.Property(x => x.Quantity).HasPrecision(18, 2);
        handover.Property(x => x.ActivityTitle).HasMaxLength(200);
        handover.Property(x => x.Note).HasMaxLength(500);
        handover.Property(x => x.RequestHash).HasMaxLength(64);
        handover.HasIndex(x => new { x.CampaignId, x.RequestId }).IsUnique();
        handover.HasIndex(x => new { x.CampaignId, x.BudgetItemId });
        handover.HasIndex(x => new { x.CampaignId, x.ActivityId, x.RecordedAt });
        var closure = b.Entity<FundraisingClosure>();
        closure.ToTable("FundraisingClosures");
        closure.HasKey(x => x.CampaignId);
    }
}

public sealed class DonationDbFactory : IDesignTimeDbContextFactory<DonationDb>
{
    public DonationDb CreateDbContext(string[] args) => new(new DbContextOptionsBuilder<DonationDb>()
        .UseSqlServer("Server=localhost;Database=GiveAid_Donation;Integrated Security=True;TrustServerCertificate=True").Options);
}
