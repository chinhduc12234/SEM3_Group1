using System.Text.Json;
using CampaignService.Contracts;
using CampaignService.Data;
using Microsoft.EntityFrameworkCore;
using Shared;

namespace CampaignService.Services;

public sealed partial class CampaignApplication
{
    private const string FinanceRole = "FINANCE_MANAGER";
    private const string RecordUnplannedCost = "RECORD_UNPLANNED_EXPENSE";
    private const string ReceivingQrKind = "FUNDRAISING_QR";
    private const decimal MaxBudgetAmount = 1_000_000_000_000_000m;
    private sealed record BudgetCatalog(BudgetCategory[] Categories, BudgetCategory[] Units, BudgetCategory[] FundingTypes);

    private async Task<BudgetCatalog> ReadBudgetCatalog(CancellationToken ct)
    {
        var rows = await db.CatalogItems.AsNoTracking().Where(row => row.Kind == CampaignCatalog.BudgetKind ||
            row.Kind == CampaignCatalog.UnitKind || row.Kind == CampaignCatalog.FundingKind)
            .OrderBy(row => row.Name).ThenBy(row => row.Code).ToArrayAsync(ct);
        BudgetCategory[] Entries(string kind) => rows.Where(row => row.Kind == kind)
            .Select(row => new BudgetCategory(row.Code, row.Name, row.IsActive)).ToArray();
        return new(Entries(CampaignCatalog.BudgetKind), Entries(CampaignCatalog.UnitKind), Entries(CampaignCatalog.FundingKind));
    }

    public async Task<BudgetView> Budget(Guid id, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await RequireRead(campaign, actor, ct);
        var assigned = HasAssignment(campaign, actor, permission, FinanceRole);
        return BudgetResult(campaign, await ReadBudgetCatalog(ct), campaign.Status == "PLANNING" && assigned,
            assigned && IsModernPublication(campaign));
    }

    public async Task<BudgetReceiverCandidate[]> BudgetReceivers(Guid id, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await RequireRead(campaign, actor, ct);
        if (!HasAssignment(campaign, actor, permission, FinanceRole))
            throw new ApiException(403, "Bạn chưa được phân công cấu hình điểm nhận.");
        EnsurePlanning(campaign);
        return (await access.Members(campaign.OrganizationId, ct)).OrderBy(member => member.FullName)
            .Select(member => new BudgetReceiverCandidate(member.UserId, member.FullName)).ToArray();
    }

    public async Task<BudgetView> SaveBudget(Guid id, SaveBudgetRequest request, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await RequireRead(campaign, actor, ct);
        if (!HasAssignment(campaign, actor, permission, FinanceRole))
            throw new ApiException(403, "Chỉ người được phân công ngân sách có thể sửa dự toán.");
        EnsurePlanning(campaign);
        Match(campaign, request.Version);
        var plan = request.Plan with { Receiving = NormalizeReceiving(request.Plan.Receiving) };
        var activities = BudgetActivities(ReadOperationsPlan(campaign));
        var catalog = await ReadBudgetCatalog(ct);
        var previous = ReadBudgetPlan(campaign);
        CheckBudgetShape(plan);
        plan = ApplyBudgetCatalog(plan, previous, catalog);
        ValidateBudget(plan, activities, campaign, request.Confirm, catalog.Categories, previous);
        if (request.Confirm && plan.Receiving?.Goods?.ReceiverUserIds is { Length: > 0 } receiverIds)
        {
            var members = (await access.Members(campaign.OrganizationId, ct)).Select(member => member.UserId).ToHashSet();
            if (receiverIds.Any(id => !members.Contains(id))) throw new ApiException(400, "Người tiếp nhận phải là thành viên đang hoạt động.");
        }
        var actuals = previous?.Expenses.Where(expense => expense.ActualAmount.HasValue)
            .ToDictionary(expense => expense.Id) ?? [];
        if (actuals.Keys.Except(plan.Expenses.Select(expense => expense.Id)).Any())
            throw new ApiException(400, "Khoản đã ghi chi thực tế cần được giữ trong dự toán.");
        plan = plan with { Expenses = plan.Expenses.Select(expense => expense with
        {
            ActualAmount = actuals.GetValueOrDefault(expense.Id)?.ActualAmount,
            ActualNote = actuals.GetValueOrDefault(expense.Id)?.ActualNote
        }).ToArray() };
        var payload = JsonSerializer.Serialize(plan, SnapshotJson);
        if (payload.Length > 500_000)
            throw new ApiException(400, "Dự toán vượt giới hạn dung lượng.");
        var name = request.Confirm
            ? (await access.Members(campaign.OrganizationId, ct)).FirstOrDefault(member => member.UserId == actor)?.FullName ?? ""
            : "";
        campaign.BudgetPlan = payload;
        campaign.UpdatedAt = DateTimeOffset.UtcNow;
        campaign.BudgetConfirmedAt = request.Confirm ? campaign.UpdatedAt : null;
        if (request.Confirm) campaign.BudgetNeedsReview = false;
        Audit(campaign, actor, request.Confirm ? "CONFIRM_BUDGET" : "SAVE_BUDGET", name, request.Confirm ? payload : null);
        await repository.Save(ct);
        return BudgetResult(campaign, catalog, true);
    }

    public async Task<BudgetView> SaveActualExpense(Guid id, Guid expenseId, SaveActualExpenseRequest request, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await RequireRead(campaign, actor, ct);
        if (!HasAssignment(campaign, actor, permission, FinanceRole))
            throw new ApiException(403, "Chỉ người được phân công ngân sách có thể ghi chi thực tế.");
        EnsureOperationalWritesOpen(campaign);
        var published = IsModernPublication(campaign);
        if (!published) EnsurePlanning(campaign);
        Match(campaign, request.Version);
        if (campaign.BudgetConfirmedAt is null)
            throw new ApiException(409, "Hãy xác nhận ngân sách trước khi ghi chi thực tế.");
        var plan = ReadBudgetPlan(campaign)!;
        var expense = plan.Expenses.SingleOrDefault(row => row.Id == expenseId)
            ?? throw new ApiException(404, "Không tìm thấy khoản chi.");
        if (request.ActualAmount is decimal amount && !ValidCurrency(amount))
            throw new ApiException(400, "Chi thực tế phải là số tiền VND hợp lệ.");
        var note = request.ActualAmount is null ? null : request.Note?.Trim();
        if (campaign.StartedAt.HasValue && request.ActualAmount > expense.Quantity * (decimal)expense.Days * expense.UnitPrice &&
            string.IsNullOrWhiteSpace(note))
            throw new ApiException(400, "Ghi lý do khi chi thực tế vượt dự toán.");
        EnsureActualTotal(plan.Expenses.Where(row => row.Id != expenseId).Sum(row => row.ActualAmount ?? 0) +
            (request.ActualAmount ?? 0) + ReadUnplannedExpenses(campaign).Sum(row => row.Amount));
        var catalog = await ReadBudgetCatalog(ct);
        plan = plan with { Expenses = plan.Expenses.Select(row => row.Id == expenseId
            ? row with { ActualAmount = request.ActualAmount, ActualNote = note } : row).ToArray() };
        campaign.BudgetPlan = JsonSerializer.Serialize(plan, SnapshotJson);
        campaign.UpdatedAt = DateTimeOffset.UtcNow;
        Audit(campaign, actor, "UPDATE_ACTUAL_EXPENSE", expenseId.ToString(),
            JsonSerializer.Serialize(new { request.ActualAmount, Note = note }, SnapshotJson));
        await repository.Save(ct);
        return BudgetResult(campaign, catalog, !published, published);
    }

    public async Task<BudgetView> AddUnplannedExpense(Guid id, RecordUnplannedExpense request, Guid actor, CancellationToken ct)
    {
        var campaign = await Get(id, ct);
        var permission = await RequireRead(campaign, actor, ct);
        if (!HasAssignment(campaign, actor, permission, FinanceRole))
            throw new ApiException(403, "Chỉ người được phân công ngân sách có thể ghi chi thực tế.");
        EnsureOperationalWritesOpen(campaign);
        if (!campaign.StartedAt.HasValue || !IsModernPublication(campaign) || campaign.BudgetConfirmedAt is null)
            throw new ApiException(409, "Chỉ ghi khoản phát sinh khi chương trình đang diễn ra và có ngân sách đã xác nhận.");
        var name = request.Name.Trim();
        var reason = request.Reason.Trim();
        if (request.RequestId == Guid.Empty || name.Length == 0 || reason.Length < 5 ||
            !ValidCurrency(request.Amount) || request.Amount <= 0)
            throw new ApiException(400, "Nhập khoản phát sinh, số tiền hợp lệ và lý do ít nhất 5 ký tự.");
        var catalog = await ReadBudgetCatalog(ct);
        var unplanned = ReadUnplannedExpenses(campaign);
        if (unplanned.FirstOrDefault(row => row.Id == request.RequestId) is { } prior)
        {
            if (prior.Name != name || prior.Reason != reason || prior.Category != request.Category ||
                prior.ActivityId != request.ActivityId || prior.Amount != request.Amount || prior.RecordedBy != actor)
                throw new ApiException(409, "Mã ghi nhận này đã được dùng cho khoản chi khác.");
            return BudgetResult(campaign, catalog, false, true);
        }
        if (!catalog.Categories.Any(row => row.Id == request.Category && row.IsActive))
            throw new ApiException(400, "Chọn nhóm chi phí đang sử dụng.");
        Match(campaign, request.Version);
        if (request.ActivityId is Guid activityId && !ApprovedExecutionDays(campaign).SelectMany(day => day.Activities)
            .Any(activity => activity.Id == activityId)) throw new ApiException(400, "Khoản chi phải thuộc hoạt động của chương trình.");
        EnsureActualTotal((ReadBudgetPlan(campaign)?.Expenses.Sum(row => row.ActualAmount ?? 0) ?? 0) +
            unplanned.Sum(row => row.Amount) + request.Amount);
        var item = new UnplannedExpense(request.RequestId, name, request.Category, request.Amount, request.ActivityId,
            reason, DateTimeOffset.UtcNow, actor);
        campaign.UpdatedAt = item.RecordedAt;
        Audit(campaign, actor, RecordUnplannedCost, reason, JsonSerializer.Serialize(item, SnapshotJson));
        await repository.Save(ct);
        return BudgetResult(campaign, catalog, false, true);
    }

    private static UnplannedExpense[] ReadUnplannedExpenses(Campaign campaign) => campaign.Reviews
        .Where(row => row.Action == RecordUnplannedCost && row.SubmittedSnapshot is not null)
        .OrderByDescending(row => row.CreatedAt)
        .Select(row => JsonSerializer.Deserialize<UnplannedExpense>(row.SubmittedSnapshot!, SnapshotJson))
        .OfType<UnplannedExpense>().ToArray();

    private static void EnsureActualTotal(decimal amount)
    {
        if (!ValidCurrency(amount)) throw new ApiException(400, "Tổng chi thực tế vượt giới hạn ngân sách.");
    }

    private static BudgetPlan? ReadBudgetPlan(Campaign campaign) => campaign.BudgetPlan is { } payload
        ? JsonSerializer.Deserialize<BudgetPlan>(payload, SnapshotJson) : null;

    private static BudgetReceiving? NormalizeReceiving(BudgetReceiving? receiving)
    {
        var bank = receiving?.Bank;
        var goods = receiving?.Goods;
        if (bank is null && goods is null) return null;
        return new BudgetReceiving(bank is null ? null : bank with
        {
            BankName = bank.BankName?.Trim() ?? "", AccountHolder = bank.AccountHolder?.Trim() ?? "",
            AccountNumber = bank.AccountNumber?.Trim() ?? "", TransferNote = bank.TransferNote?.Trim() ?? ""
        }, goods is null ? null : goods with
        {
            AcceptedItems = goods.AcceptedItems?.Trim() ?? "", Address = goods.Address?.Trim() ?? "",
            ReceivingHours = goods.ReceivingHours?.Trim() ?? "", Contact = goods.Contact?.Trim() ?? ""
        });
    }

    private BudgetView BudgetResult(Campaign campaign, BudgetCatalog catalog, bool canEdit, bool recordAfterPublication = false)
    {
        var confirmed = campaign.BudgetConfirmedAt;
        var plan = canEdit || confirmed is not null ? ReadBudgetPlan(campaign) : null;
        var confirmer = confirmed is null ? null : campaign.Reviews
            .Where(review => review.Action == "CONFIRM_BUDGET")
            .OrderByDescending(review => review.CreatedAt).FirstOrDefault()?.Note;
        var states = campaign.StartedAt.HasValue ? ExecutionStates(campaign) : [];
        var activities = canEdit || confirmed is not null ? BudgetActivities(ReadOperationsPlan(campaign))
            .Select(activity => activity with { Cancelled = states.GetValueOrDefault(activity.Id)?.Status == "CANCELLED" }).ToArray() : [];
        return new(Convert.ToBase64String(campaign.Version), plan, plan is null ? null : Totals(plan), confirmed,
            confirmer, campaign.BudgetNeedsReview, canEdit, catalog.Categories, activities, campaign.OperationsConfirmedAt is not null,
            confirmed is not null && (canEdit || recordAfterPublication) && !OperationalWritesClosed(campaign),
            recordAfterPublication && campaign.StartedAt.HasValue && !OperationalWritesClosed(campaign),
            ReadUnplannedExpenses(campaign), recordAfterPublication, catalog.Units, catalog.FundingTypes);
    }

    private static BudgetActivity[] BudgetActivities(OperationsPlan plan) => plan.Days.SelectMany(day =>
        day.Activities.Select(activity => new BudgetActivity(activity.Id, activity.Title, day.Date,
            activity.StaffNeeded, activity.VolunteersNeeded))).ToArray();

    private static BudgetTotals Totals(BudgetPlan plan)
    {
        var estimated = plan.Expenses.Sum(row => row.Quantity * (decimal)row.Days * row.UnitPrice);
        var confirmed = plan.Funding.Where(row => row.Confirmed).Sum(row => row.Amount);
        var expected = plan.Funding.Where(row => !row.Confirmed).Sum(row => row.Amount);
        return new(estimated, confirmed, expected, Math.Max(estimated - confirmed, 0));
    }

    private static bool ValidCurrency(decimal amount) => amount >= 0 && amount <= MaxBudgetAmount && decimal.Truncate(amount) == amount;

    private static void CheckBudgetShape(BudgetPlan plan)
    {
        if (plan.Expenses is null || plan.Funding is null || plan.Fundraising?.Categories is null ||
            plan.Expenses.Length > 200 || plan.Funding.Length > 100 || plan.Fundraising.Categories.Length > 200 ||
            plan.Expenses.Any(row => row is null) || plan.Funding.Any(row => row is null))
            throw new ApiException(400, "Dữ liệu dự toán hoặc số lượng khoản chi và nguồn vốn không hợp lệ.");
    }

    private static BudgetPlan ApplyBudgetCatalog(BudgetPlan plan, BudgetPlan? previous, BudgetCatalog catalog)
    {
        var oldExpenses = previous?.Expenses.ToDictionary(row => row.Id) ?? [];
        var oldSources = previous?.Funding.ToDictionary(row => row.Id) ?? [];
        return plan with
        {
            Expenses = plan.Expenses.Select(row =>
            {
                var old = oldExpenses.GetValueOrDefault(row.Id);
                if (row.UnitCode is null) return row.Unit == old?.Unit ? row with { UnitCode = old?.UnitCode } : row;
                var label = row.UnitCode == old?.UnitCode ? old.Unit :
                    ActiveCatalogLabel(catalog.Units, row.UnitCode, "Đơn vị tính đã ngừng sử dụng hoặc không tồn tại.");
                return row with { Unit = label };
            }).ToArray(),
            Funding = plan.Funding.Select(row =>
            {
                var old = oldSources.GetValueOrDefault(row.Id);
                if (row.SourceTypeCode is null) return row with { SourceTypeName = null };
                var label = row.SourceTypeCode == old?.SourceTypeCode ? old.SourceTypeName :
                    ActiveCatalogLabel(catalog.FundingTypes, row.SourceTypeCode, "Loại nguồn vốn đã ngừng sử dụng hoặc không tồn tại.");
                return row with { SourceTypeName = label };
            }).ToArray()
        };
    }

    private static string ActiveCatalogLabel(BudgetCategory[] entries, string code, string error) =>
        entries.FirstOrDefault(entry => entry.Id == code && entry.IsActive)?.Name ?? throw new ApiException(400, error);

    private static void ValidateBudget(BudgetPlan plan, BudgetActivity[] activities, Campaign campaign, bool confirm,
        BudgetCategory[] categories, BudgetPlan? previous)
    {
        var activeCategories = categories.Where(category => category.IsActive).Select(category => category.Id).ToHashSet();
        var previousCategories = previous?.Expenses.ToDictionary(row => row.Id, row => row.Category) ?? [];
        if (plan.Expenses.Any(row => row is null || row.Id == Guid.Empty ||
            string.IsNullOrWhiteSpace(row.Category) ||
            (!activeCategories.Contains(row.Category) && previousCategories.GetValueOrDefault(row.Id) != row.Category) ||
            row.Quantity is < 1 or > 100000 || row.Days is < 1 or > 366 ||
            !ValidCurrency(row.UnitPrice) || row.Name?.Length > 200 || row.Unit?.Length > 40 || row.Notes?.Length > 2000) ||
            plan.Funding.Any(row => row is null || row.Id == Guid.Empty || !ValidCurrency(row.Amount) ||
                row.Name?.Length > 200 || row.Notes?.Length > 2000))
            throw new ApiException(400, "Kiểm tra danh mục, số lượng, số ngày, đơn giá VND và độ dài nội dung.");
        if (plan.Expenses.Select(row => row.Id).Distinct().Count() != plan.Expenses.Length ||
            plan.Funding.Select(row => row.Id).Distinct().Count() != plan.Funding.Length ||
            plan.Expenses.Where(row => !string.IsNullOrWhiteSpace(row.Name))
                .GroupBy(row => (row.Name.Trim().ToUpperInvariant(), row.Category, row.ActivityId)).Any(group => group.Count() > 1))
            throw new ApiException(400, "Dự toán có khoản chi trùng tên, nhóm và hoạt động hoặc mã dòng bị trùng.");
        var totals = Totals(plan);
        if (totals.Estimated > MaxBudgetAmount || totals.ConfirmedFunding + totals.ExpectedFunding > MaxBudgetAmount ||
            !ValidCurrency(plan.MinimumAmount) || plan.Rationale?.Length > 2000)
            throw new ApiException(400, "Tổng dự toán, nguồn vốn, ngưỡng tối thiểu hoặc giải trình không hợp lệ.");
        var fundraising = plan.Fundraising;
        if (fundraising.OpensOn == DateOnly.MinValue || fundraising.ClosesOn == DateOnly.MinValue ||
            fundraising.ClosesOn < fundraising.OpensOn || fundraising.Categories.Any(category =>
                string.IsNullOrWhiteSpace(category) || (!activeCategories.Contains(category) && previous?.Fundraising.Categories.Contains(category) != true)) ||
            fundraising.Categories.Distinct().Count() != fundraising.Categories.Length ||
            fundraising.Purpose?.Length > 2000 || fundraising.ShortfallPolicy?.Length > 2000 || fundraising.PublicExplanation?.Length > 2000)
            throw new ApiException(400, "Khoảng thời gian hoặc nội dung gây quỹ không hợp lệ.");
        if (plan.EventScope is not (null or "INDEPENDENT" or "PARENT_ALLOCATION") ||
            (campaign.ParentCampaignId is null && plan.EventScope is not null))
            throw new ApiException(400, "Phạm vi ngân sách sự kiện không hợp lệ.");
        if (plan.Receiving?.Bank?.QrMediaId is Guid qrId &&
            !campaign.Media.Any(media => media.Id == qrId && media.Kind == ReceivingQrKind))
            throw new ApiException(400, "Chọn mã QR đã tải cho ngân sách của hồ sơ này.");
        if (plan.Receiving?.Goods is { } point &&
            (point.OpensAt.HasValue != point.ClosesAt.HasValue || point.OpensAt >= point.ClosesAt ||
             point.ReceiverUserIds?.Any(id => id == Guid.Empty) == true ||
             point.BudgetItemIds?.Any(id => !plan.Expenses.Any(expense => expense.Id == id)) == true))
            throw new ApiException(400, "Chọn hạng mục, người tiếp nhận và khung giờ nhận hiện vật hợp lệ.");
        if (!confirm) return;
        if ((plan.Receiving?.Bank is { } bank && (string.IsNullOrWhiteSpace(bank.BankName) ||
            string.IsNullOrWhiteSpace(bank.AccountHolder) || string.IsNullOrWhiteSpace(bank.AccountNumber))) ||
            (plan.Receiving?.Goods is { } goods && (string.IsNullOrWhiteSpace(goods.AcceptedItems) ||
                string.IsNullOrWhiteSpace(goods.Address) || string.IsNullOrWhiteSpace(goods.Contact))))
            throw new ApiException(400, "Điền đầy đủ tài khoản ngân hàng hoặc thông tin điểm nhận hiện vật đã chọn.");
        if (string.IsNullOrWhiteSpace(plan.Rationale) || plan.MinimumAmount > totals.Estimated ||
            (campaign.ParentCampaignId is not null && plan.EventScope is null) ||
            plan.Expenses.Any(row => string.IsNullOrWhiteSpace(row.Name) || string.IsNullOrWhiteSpace(row.Unit) || row.UnitPrice == 0) ||
            plan.Funding.Any(row => string.IsNullOrWhiteSpace(row.Name) || row.Amount == 0))
            throw new ApiException(400, "Hoàn thiện khoản chi, nguồn vốn, phạm vi và giải trình. Ngưỡng tối thiểu không được vượt tổng dự toán.");
        var activityIds = activities.Select(activity => activity.Id).ToHashSet();
        if (plan.Expenses.Any(row => row.ActivityId is Guid id && !activityIds.Contains(id)))
            throw new ApiException(400, "Có khoản chi gắn với hoạt động đã thay đổi. Hãy chọn lại hoạt động.");
        if (plan.Expenses.Any(row => row.ActivityId.HasValue) && campaign.OperationsConfirmedAt is null)
            throw new ApiException(400, "Cần xác nhận kế hoạch vận hành trước khi xác nhận các khoản chi gắn với hoạt động.");
        if (totals.FundraisingGoal > 0 && (fundraising.OpensOn is null || fundraising.ClosesOn is null ||
            fundraising.Categories.Length == 0 || fundraising.Categories.Any(category => !plan.Expenses.Any(row => row.Category == category)) ||
            string.IsNullOrWhiteSpace(fundraising.Purpose) || string.IsNullOrWhiteSpace(fundraising.ShortfallPolicy) ||
            string.IsNullOrWhiteSpace(fundraising.PublicExplanation)))
            throw new ApiException(400, "Điền thời gian, mục đích, nhóm chi phí, cách xử lý thiếu vốn và nội dung công khai cho kế hoạch gây quỹ.");
    }

    private static string BudgetBasis(OperationsPlan plan) => JsonSerializer.Serialize(new
    {
        Days = plan.Days.OrderBy(day => day.Id).Select(day => new { day.Id, day.Date, day.Location,
            Activities = day.Activities.OrderBy(activity => activity.Id).Select(activity => new
            {
                activity.Id, activity.Title, activity.Start, activity.End, activity.Location, activity.StaffNeeded,
                activity.VolunteersNeeded, Teams = activity.TeamIds.Order()
            }) }),
        Teams = plan.Teams.OrderBy(team => team.Id).Select(team => new { team.Id, team.StaffNeeded, team.VolunteersNeeded }),
        Groups = plan.VolunteerGroups!.OrderBy(group => group.Id)
            .Select(group => new { group.Id, group.VolunteerCount, group.DayId, group.ActivityId, group.TeamId, ActivityIds = group.ActivityIds?.Order().ToArray() })
    }, SnapshotJson);
}
