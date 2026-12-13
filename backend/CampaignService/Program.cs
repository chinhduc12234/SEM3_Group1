using Microsoft.Extensions.Caching.Distributed;
using Shared;
using CampaignService.Data;
using CampaignService.Services;
using CampaignService.Repositories;
using Microsoft.EntityFrameworkCore;
using Microsoft.AspNetCore.DataProtection;

// Campaign owns campaigns, beneficiaries and their review lifecycle.
var builder = WebApplication.CreateBuilder(args);
builder.Services.AddApi(builder.Configuration);
builder.Services.AddDbContext<CampaignDb>(o => o.UseSqlServer(builder.Configuration.GetConnectionString("Database")));
builder.Services.AddScoped<ICampaignRepository, CampaignRepository>();
builder.Services.AddScoped<ICampaignApplication, CampaignApplication>();
builder.Services.AddSingleton<CampaignMediaStorage>();
builder.Services.AddSingleton<UploadMalwareScanner>();
builder.Services.AddSingleton<StoredFileScreening>();
builder.Services.AddScoped<StoredFileScanRun>();
builder.Services.AddDataProtection().SetApplicationName("GiveAid.Campaign")
    .PersistKeysToFileSystem(new DirectoryInfo(builder.Configuration["Protection:KeyDirectory"] ??
        Path.Combine(builder.Environment.ContentRootPath, ".keys")));
builder.Services.AddScoped<IOrganizationAccess, OrganizationAccess>();
builder.Services.AddHttpClient("organization", client =>
{
    client.BaseAddress = new Uri(builder.Configuration["InternalApi:OrganizationUrl"] ?? "http://organization:8080/");
    client.Timeout = TimeSpan.FromSeconds(10);
    client.DefaultRequestHeaders.Add("X-Internal-Key", builder.Configuration["InternalApi:Key"] ?? "");
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddHttpClient("notifications", client =>
{
    client.BaseAddress = new Uri(builder.Configuration["InternalApi:NotificationUrl"] ?? "http://notification:8080/");
    client.Timeout = TimeSpan.FromSeconds(10);
    client.DefaultRequestHeaders.Add("X-Internal-Key", builder.Configuration["InternalApi:Key"] ?? "");
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddHostedService<AssignmentNotificationWorker>();
builder.Services.AddHostedService<CampaignOperationalReminderWorker>();
builder.Services.AddHostedService<SavedRecruitmentWorker>();
builder.Services.AddHttpClient("volunteer-availability", client =>
{
    client.BaseAddress = new Uri(builder.Configuration["InternalApi:VolunteerUrl"] ?? "http://volunteer:8080/");
    client.Timeout = TimeSpan.FromSeconds(6);
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });
builder.Services.AddHttpClient("launch-volunteer", client =>
{
    client.BaseAddress = new Uri(builder.Configuration["InternalApi:VolunteerUrl"] ?? "http://volunteer:8080/");
    client.Timeout = TimeSpan.FromSeconds(6);
    client.DefaultRequestHeaders.Add("X-Launch-Key", builder.Configuration["InternalApi:LaunchKey"] ?? "");
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });

// Keep cross-service calls out of this bootstrap; use explicit API contracts or events as features arrive.
builder.Services.AddHttpClient("launch-donation", client =>
{
    client.BaseAddress = new Uri(builder.Configuration["InternalApi:DonationUrl"] ?? "http://donation:8080/");
    client.Timeout = TimeSpan.FromSeconds(6);
    client.DefaultRequestHeaders.Add("X-Launch-Key", builder.Configuration["InternalApi:LaunchKey"] ?? "");
}).ConfigurePrimaryHttpMessageHandler(() => new HttpClientHandler { AllowAutoRedirect = false });

var app = builder.Build();
if (args.Contains("--scan-stored-files"))
{
    await using var scope = app.Services.CreateAsyncScope();
    var services = scope.ServiceProvider;
    Environment.ExitCode = await services.GetRequiredService<CampaignMediaStorage>().ScanExisting(
        services.GetRequiredService<CampaignDb>(), services.GetRequiredService<StoredFileScanRun>(), app.Lifetime.ApplicationStopping);
    return;
}
if (args.Contains("--protect-media"))
{
    await using var scope = app.Services.CreateAsyncScope();
    await scope.ServiceProvider.GetRequiredService<CampaignMediaStorage>()
        .ProtectExisting(scope.ServiceProvider.GetRequiredService<CampaignDb>(), app.Lifetime.ApplicationStopping);
    return;
}
if (args.Contains("--migrate"))
{
    await using var scope = app.Services.CreateAsyncScope();
    await scope.ServiceProvider.GetRequiredService<CampaignDb>().Database.MigrateAsync();
    return;
}
app.UseApi();

// The liveness endpoint reports process health independently of downstream dependencies.
app.MapGet("/health/live", () => Results.Ok(new { status = "healthy", service = "campaigns" }));
app.MapGet("/health/ready", (CampaignDb db, IDistributedCache cache, CancellationToken ct) =>
    DependencyReadiness.Check(cache, db.Database.CanConnectAsync, ct));
app.Run();
