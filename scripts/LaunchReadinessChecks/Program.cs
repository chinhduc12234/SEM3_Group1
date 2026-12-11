using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text.Json;
using CampaignLaunchService.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Caching.Distributed;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using NotificationService.Services;
using Shared;

using var clients = new LaunchFixture();
var service = new LaunchReadinessService(clients, NullLogger<LaunchReadinessService>.Instance);
clients.Confirm("OPERATIONS", clients.OperationsStamp);
await service.NotifyReady(default);
Check(clients.Commands.Count == 0, "One confirmation must not queue a notification.");

clients.Confirm("FINANCE", clients.FinanceStamp);
clients.Date = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(2);
await service.NotifyReady(default);
Check(clients.Commands.Count == 0, "Both confirmations before the scheduled date must not queue a notification.");

clients.Date = DateOnly.FromDateTime(DateTime.UtcNow);
clients.RosterRevision = "changed";
await service.NotifyReady(default);
Check(clients.Commands.Count == 0, "A stale confirmation must not queue a notification.");

clients.Confirm("OPERATIONS", clients.OperationsStamp);
clients.ConfirmedVolunteers = 0;
await service.NotifyReady(default);
Check(clients.Commands.Count == 0, "A group below minimum must block readiness.");

clients.ConfirmedVolunteers = 2;
clients.VolunteerAvailable = false;
await service.NotifyReady(default);
Check(clients.Commands.Count == 0, "Unavailable VolunteerService must block readiness.");

clients.VolunteerAvailable = true;
clients.HasPendingChange = true;
await service.NotifyReady(default);
Check(clients.Commands.Count == 0, "A pending change must block readiness.");

clients.HasPendingChange = false;
clients.ChangeRosterBeforeHold = true;
await service.NotifyReady(default);
Check(clients.Commands.Count == 0 && !clients.RosterHeld, "A roster revision conflict must prevent the notice.");

clients.ChangeRosterBeforeHold = false;
clients.Confirm("OPERATIONS", clients.OperationsStamp);
clients.HasGoods = true;
clients.Confirm("FINANCE", clients.FinanceStamp);
clients.ChangeGoodsBeforeHold = true;
await service.NotifyReady(default);
Check(clients.Commands.Count == 0 && !clients.RosterHeld && !clients.GoodsHeld,
    "A goods revision conflict must prevent the notice and release the acquired roster hold.");

clients.ChangeGoodsBeforeHold = false;
clients.Confirm("FINANCE", clients.FinanceStamp);
await service.NotifyReady(default);
Check(clients.Commands.Single() == new LaunchReadyCommand("v1", clients.Submission, clients.OperationsStamp, clients.FinanceStamp),
    "A ready assessment must pass its exact campaign version, submission and confirmation stamps to CampaignService.");
Check(clients.HeldWhenQueued && !clients.RosterHeld && !clients.GoodsHeld,
    "A ready assessment must hold both observed revisions through queuing and release them afterwards.");
Console.WriteLine("PASS: nine readiness notification scenarios through the launch service HTTP contracts.");

var organization = Guid.NewGuid();
var program = Guid.NewGuid();
var registration = Guid.NewGuid();
var start = new CampaignAssignmentEvent(Guid.NewGuid(), organization, program, Guid.NewGuid(), "Demo", [],
    OperationalNotice: new("STARTED", "VOLUNTEER", RegistrationId: registration));
Check(OperationalNotifications.Create(start).Url == $"/account/participation/{registration}#my-schedule",
    "Volunteers should open their own registration schedule.");
var finance = start with { OperationalNotice = new("STARTED", "FINANCE_MANAGER") };
Check(OperationalNotifications.Create(finance).Url == $"/organizations/{organization}/manage/budget/{program}",
    "The finance role should open the assigned program budget.");
var field = start with { OperationalNotice = new("REMINDER", "FIELD", ScheduledDate: new DateOnly(2026, 11, 30)) };
Check(OperationalNotifications.Create(field).Url == $"/organizations/{organization}/manage/field-work",
    "A team member should open their field work instead of office execution.");
var activityLead = start with { OperationalNotice = new("STARTED", "ACTIVITY_OPERATOR") };
Check(OperationalNotifications.Create(activityLead).Url == $"/organizations/{organization}/manage/campaigns/{program}/execution",
    "A direct activity operator should open the assigned execution view.");
var summary = start with { OperationalNotice = new("COMPLETED", "OWNER", Summary: new(3, 2, 1)) };
Check(OperationalNotifications.Create(summary).Url.EndsWith("/execution/summary") &&
    OperationalNotifications.Create(summary).Message.Contains("2/3", StringComparison.Ordinal),
    "The office inbox should expose terminal counts and link to closeout overview.");
try
{
    OperationalNotifications.Create(summary with { OperationalNotice = new("COMPLETED", "VOLUNTEER",
        RegistrationId: registration, Summary: new(3, 2, 1)) });
    throw new InvalidOperationException("A volunteer must not receive office closeout data.");
}
catch (ApiException ex) when (ex.Status == 400) { }
Console.WriteLine("PASS: six operational notification routing and office data checks.");

using var services = new ServiceCollection().AddDistributedMemoryCache().BuildServiceProvider();
var cache = services.GetRequiredService<IDistributedCache>();
var ready = (IStatusCodeHttpResult)await DependencyReadiness.Check(cache, _ => Task.FromResult(true), default);
Check(ready.StatusCode == 200, "Ready requires a working dependency and session registry.");
var databaseDown = (IStatusCodeHttpResult)await DependencyReadiness.Check(cache, _ => Task.FromResult(false), default);
Check(databaseDown.StatusCode == 503, "A failed database probe should report 503.");
var downstreamDown = (IStatusCodeHttpResult)await DependencyReadiness.Check(cache,
    _ => Task.FromException<bool>(new HttpRequestException()), default);
Check(downstreamDown.StatusCode == 503, "An unreachable dependency should report 503.");
Console.WriteLine("PASS: three dependency readiness result checks.");

static void Check(bool passed, string message)
{
    if (!passed) throw new InvalidOperationException(message);
}

sealed class LaunchFixture : HttpMessageHandler, IHttpClientFactory
{
    private readonly Guid campaign = Guid.NewGuid();
    private readonly Guid org = Guid.NewGuid();
    private readonly Guid group = Guid.NewGuid();
    private readonly Guid budgetItem = Guid.NewGuid();
    private readonly List<LaunchConfirmation> confirmations = [];
    private decimal receivedGoods = 1;
    private Guid? rosterToken, goodsToken;
    public Guid Submission { get; } = Guid.NewGuid();
    public DateOnly Date { get; set; } = DateOnly.FromDateTime(DateTime.UtcNow);
    public string RosterRevision { get; set; } = "roster";
    public int ConfirmedVolunteers { get; set; } = 2;
    public bool VolunteerAvailable { get; set; } = true;
    public bool HasPendingChange { get; set; }
    public bool HasGoods { get; set; }
    public bool ChangeRosterBeforeHold { get; set; }
    public bool ChangeGoodsBeforeHold { get; set; }
    public bool HeldWhenQueued { get; private set; }
    public bool RosterHeld => rosterToken.HasValue;
    public bool GoodsHeld => goodsToken.HasValue;
    public List<LaunchReadyCommand> Commands { get; } = [];
    public string OperationsStamp => Hash(new { SubmissionId = (Guid?)Submission, RosterVersion = RosterRevision });
    public string FinanceStamp => Hash(new { SubmissionId = (Guid?)Submission, VerifiedFunds = 0m, HasGoodsReceiver = true,
        Goods = HasGoods ? new[] { new { BudgetItemId = budgetItem, ReceivedQuantity = receivedGoods } } : [] });

    public void Confirm(string section, string stamp)
    {
        confirmations.RemoveAll(item => item.Section == section);
        confirmations.Add(new(section, Guid.NewGuid(), stamp, DateTimeOffset.UtcNow));
    }

    public HttpClient CreateClient(string name) => new(this, disposeHandler: false) { BaseAddress = new Uri($"http://{name}/") };

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var uri = request.RequestUri!;
        if (uri.Host == "volunteer")
        {
            if (!VolunteerAvailable) return new HttpResponseMessage(HttpStatusCode.ServiceUnavailable);
            if (uri.AbsolutePath.EndsWith("/hold"))
            {
                var hold = (await request.Content!.ReadFromJsonAsync<HoldLaunchRoster>(ct))!;
                if (ChangeRosterBeforeHold) RosterRevision += "-new";
                if (hold.Revision != RosterRevision) return Conflict();
                rosterToken = hold.Token;
                return new HttpResponseMessage(HttpStatusCode.NoContent);
            }
            if (uri.AbsolutePath.EndsWith("/release"))
            {
                var hold = (await request.Content!.ReadFromJsonAsync<HoldLaunchRoster>(ct))!;
                if (hold.Token == rosterToken) rosterToken = null;
                return new HttpResponseMessage(HttpStatusCode.NoContent);
            }
            return Json(new LaunchRoster(RosterRevision, new() { [group] = ConfirmedVolunteers }));
        }
        if (uri.Host == "donation")
        {
            if (uri.AbsolutePath.EndsWith("/hold"))
            {
                var hold = (await request.Content!.ReadFromJsonAsync<HoldLaunchGoods>(ct))!;
                if (ChangeGoodsBeforeHold) receivedGoods++;
                if (hold.Revision != GoodsRevision) return Conflict();
                goodsToken = hold.Token;
                return new HttpResponseMessage(HttpStatusCode.NoContent);
            }
            if (uri.AbsolutePath.EndsWith("/release"))
            {
                var hold = (await request.Content!.ReadFromJsonAsync<HoldLaunchGoods>(ct))!;
                if (hold.Token == goodsToken) goodsToken = null;
                return new HttpResponseMessage(HttpStatusCode.NoContent);
            }
            return Json(new LaunchGoodsSnapshot(GoodsRevision, [new(budgetItem, receivedGoods, 10)]));
        }
        if (uri.AbsolutePath == "/internal/campaign-launch/ready-candidates")
            return Json(string.IsNullOrEmpty(uri.Query) ? new[] { campaign } : Array.Empty<Guid>());
        if (uri.AbsolutePath == $"/internal/campaign-launch/{campaign}/ready-context")
            return Json(new LaunchContext(campaign, org, "Demo", "PUBLISHED", "v1", Submission, Date, Date, "UTC", true,
                true, HasPendingChange, [new(group, "Demo group", 2)], 0, 0, HasGoods, true, [], false, confirmations.ToArray(), null));
        if (uri.AbsolutePath == $"/internal/campaign-launch/{campaign}/ready" && request.Method == HttpMethod.Post)
        {
            HeldWhenQueued = RosterHeld && GoodsHeld;
            Commands.Add((await request.Content!.ReadFromJsonAsync<LaunchReadyCommand>(ct))!);
            return new HttpResponseMessage(HttpStatusCode.NoContent);
        }
        throw new InvalidOperationException($"Unexpected launch dependency request {uri.AbsolutePath}.");
    }

    private static HttpResponseMessage Json<T>(T value) => new(HttpStatusCode.OK) { Content = JsonContent.Create(value) };
    private static HttpResponseMessage Conflict() => new(HttpStatusCode.Conflict) { Content = JsonContent.Create(new { title = "Snapshot changed." }) };
    private static string Hash<T>(T value) => Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(value)));
    private string GoodsRevision => Hash(receivedGoods);
}
