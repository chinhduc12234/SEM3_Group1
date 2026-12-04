using Microsoft.EntityFrameworkCore;

namespace CampaignService.Data;

public sealed class CampaignCatalogItem
{
    public const string CauseKind = "causes";
    public const string VolunteerKind = "volunteer-groups";
    public const string BudgetKind = "budget-categories";
    public const string UnitKind = "measurement-units";
    public const string FundingKind = "funding-types";
    public const int UnitNameMaxLength = 40;

    public string Kind { get; set; } = "";
    public string Code { get; set; } = "";
    public string Name { get; set; } = "";
    public bool IsActive { get; set; } = true;
    public byte[] Version { get; set; } = [];

    internal static void Configure(ModelBuilder builder)
    {
        var entry = builder.Entity<CampaignCatalogItem>();
        entry.HasKey(x => new { x.Kind, x.Code });
        entry.Property(x => x.Kind).HasMaxLength(24);
        entry.Property(x => x.Code).HasMaxLength(40);
        entry.Property(x => x.Name).HasMaxLength(120);
        entry.Property(x => x.Version).IsRowVersion();
        entry.HasIndex(x => new { x.Kind, x.IsActive, x.Name });
        Seed(CauseKind,
            ("CHILDREN", "Trẻ em"), ("EDUCATION", "Giáo dục"), ("DISABLED", "Người khuyết tật"),
            ("WOMEN", "Phụ nữ"), ("YOUTH", "Thanh niên"), ("ELDERLY", "Người cao tuổi"),
            ("HEALTH", "Sức khỏe"), ("DISASTER_RELIEF", "Thiên tai"), ("ENVIRONMENT", "Môi trường"),
            ("COMMUNITY", "Cộng đồng"));
        Seed(VolunteerKind,
            ("GENERAL", "Hỗ trợ chung"), ("COORDINATION", "Điều phối người tham gia"),
            ("COMMUNITY", "Hỗ trợ người thụ hưởng"), ("EVENT_SUPPORT", "Hỗ trợ tổ chức hoạt động"),
            ("SAFETY", "An toàn và sơ cứu"), ("COMMUNICATIONS", "Truyền thông"));
        Seed(BudgetKind,
            ("TRANSPORT", "Di chuyển"), ("MEALS", "Ăn uống"), ("LODGING", "Lưu trú"),
            ("VENUE", "Địa điểm"), ("EQUIPMENT", "Thiết bị"), ("SUPPLIES", "Vật tư"),
            ("COMMUNICATIONS", "Truyền thông"), ("PERSONNEL", "Nhân sự"),
            ("CONTINGENCY", "Dự phòng"), ("OTHER", "Khác"));
        Seed(UnitKind,
            ("PIECE", "cái"), ("SET", "bộ"), ("PORTION", "suất"), ("BOX", "hộp"),
            ("BAG", "túi"), ("PACK", "gói"), ("KILOGRAM", "kg"), ("LITRE", "lít"),
            ("PERSON", "người"), ("TRIP", "chuyến"), ("DAY", "ngày"), ("HOUR", "giờ"));
        Seed(FundingKind,
            ("ORGANIZATION", "Ngân sách tổ chức"), ("SPONSOR", "Nhà tài trợ"),
            ("PARTNER", "Đơn vị đồng hành"), ("GRANT", "Khoản tài trợ theo chương trình"),
            ("PARENT", "Phân bổ từ chiến dịch cha"), ("OTHER", "Nguồn vốn khác"));

        void Seed(string kind, params (string Code, string Name)[] items) => entry.HasData(
            items.Select(item => new { Kind = kind, item.Code, item.Name, IsActive = true }));
    }
}
