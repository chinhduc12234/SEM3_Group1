using System.Globalization;
using System.Net.Http.Json;
using System.Text.Json;
using DonationService.Data;

namespace DonationService.Services;

public sealed class DonationEmail(DonationDb db, IConfiguration config, DonationAccountDirectory accounts, IHttpClientFactory clients)
{
    public const string Route = "emailjs/donation";
    private sealed record Message(Guid UserId, string Template, Dictionary<string, string> Parameters);
    private static readonly CultureInfo Vietnamese = CultureInfo.GetCultureInfo("vi-VN");

    public void Money(DonationRecord donation)
    {
        Queue(donation.DonorUserId, "MoneyTemplateId", new()
        {
            ["email_title"] = "Your Give-AID donation record is confirmed",
            ["status_label"] = "GIVE-AID RECORD CONFIRMED",
            ["intro"] = "Give-AID has recorded your donation confirmation.",
            ["value_label"] = "AMOUNT RECORDED",
            ["value"] = donation.Amount.ToString("N0", Vietnamese) + " VND",
            ["campaign_title"] = donation.CampaignTitle,
            ["target_name"] = donation.TargetName,
            ["reference"] = donation.Reference,
            ["details"] = "Recorded at (UTC): " + donation.ConfirmedAt?.ToString("u"),
            ["notice"] = "Give-AID has recorded this confirmation. You can review the details in your account.",
            ["action_path"] = "/account/payments?payment=" + donation.Id
        });
    }

    public void Goods(InKindPledge pledge, string eventType, decimal receivedNow = 0)
    {
        var received = eventType == "RECEIVED";
        Queue(pledge.DonorUserId, "GoodsTemplateId", new()
        {
            ["email_title"] = received ? "Your donated goods have been received" : "Your delivery appointment is confirmed",
            ["status_label"] = received ? "GOODS RECEIVED" : "DELIVERY SCHEDULED",
            ["intro"] = received ? "The campaign has confirmed receipt of your donated goods." : "Your goods delivery appointment has been confirmed.",
            ["value_label"] = received ? "QUANTITY RECEIVED" : "SCHEDULED QUANTITY",
            ["value"] = (received ? receivedNow : pledge.Quantity).ToString("0.##", Vietnamese) + " " + pledge.Unit,
            ["target_name"] = pledge.TargetName,
            ["campaign_title"] = pledge.CampaignTitle,
            ["reference"] = pledge.Id.ToString(),
            ["details"] = received ? $"Total received: {pledge.ReceivedQuantity:0.##}/{pledge.Quantity:0.##} {pledge.Unit}" : "Appointment time (UTC): " + pledge.ScheduledAt?.ToString("u"),
            ["notice"] = received ? "You can track this receipt in your Give-AID account." : "Please bring your goods and delivery QR code to the selected collection point. This appointment confirms the scheduled delivery time.",
            ["action_path"] = "/account/payments?pledge=" + pledge.Id
        });
    }

    private void Queue(Guid userId, string template, Dictionary<string, string> parameters)
    {
        if (!config.GetValue<bool>("DonationEmail:Enabled")) return;
        var id = Guid.NewGuid();
        parameters["event_id"] = id.ToString();
        db.NotificationOutbox.Add(new DonationNotificationOutbox { Id = id, Route = Route,
            Payload = JsonSerializer.Serialize(new Message(userId, template, parameters)) });
    }

    public async Task Send(string payload, CancellationToken ct)
    {
        if (!config.GetValue<bool>("DonationEmail:Enabled")) throw new InvalidOperationException("EMAIL_DISABLED");
        var message = JsonSerializer.Deserialize<Message>(payload) ?? throw new InvalidOperationException("INVALID_EMAIL");
        // Resolve the recipient from the Identity account at delivery time; never trust an address from the client.
        var recipient = await accounts.Get(message.UserId, ct);
        if (!System.Net.Mail.MailAddress.TryCreate(recipient.Email, out _)) throw new InvalidOperationException("INVALID_RECIPIENT");
        message.Parameters["to_email"] = recipient.Email;
        message.Parameters["to_name"] = recipient.FullName;
        var root = config["DonationEmail:WebsiteUrl"]?.TrimEnd('/') ?? "http://localhost:8081";
        message.Parameters["action_url"] = root + message.Parameters["action_path"];
        using var response = await clients.CreateClient("donation-emailjs").PostAsJsonAsync("api/v1.0/email/send", new
        {
            service_id = config["DonationEmail:ServiceId"], template_id = config["DonationEmail:" + message.Template],
            user_id = config["DonationEmail:PublicKey"], accessToken = config["DonationEmail:PrivateKey"],
            template_params = message.Parameters
        }, ct);
        response.EnsureSuccessStatusCode();
    }
}
