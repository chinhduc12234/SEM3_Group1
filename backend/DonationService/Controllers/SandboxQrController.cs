using System.Security.Cryptography;
using DonationService.Contracts;
using DonationService.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace DonationService.Controllers;

[ApiController, Route("api/donations")]
[ResponseCache(NoStore = true, Location = ResponseCacheLocation.None)]
public sealed class SandboxQrController(DonationSandboxPaymentService payments, IConfiguration configuration) : ControllerBase
{
    [Authorize, HttpPost("{id:guid}/sandbox/qr"), EnableRateLimiting("sandbox-create")]
    public async Task<SandboxQrCheckout> Issue(Guid id, CancellationToken ct)
    {
        var checkout = await payments.IssueQr(id, DonationActor.From(User).UserId, ct);
        if (Uri.TryCreate(checkout.CheckoutPath, UriKind.Absolute, out var existing) &&
            (existing.Scheme == Uri.UriSchemeHttp || existing.Scheme == Uri.UriSchemeHttps)) return checkout;
        var configuredOrigin = configuration["PaymentSandbox:CheckoutBaseUrl"]?.TrimEnd('/');
        var origin = string.IsNullOrWhiteSpace(configuredOrigin)
            ? $"{Request.Scheme}://{Request.Host}"
            : configuredOrigin;
        var url = $"{origin}{checkout.CheckoutPath}";
        return checkout with { CheckoutPath = url, PaymentCode = url };
    }

    [AllowAnonymous, HttpPost("sandbox/qr/details"), EnableRateLimiting("sandbox-confirm")]
    public Task<SandboxQrDetails> Details(SandboxQrRequest request, CancellationToken ct) =>
        payments.QrDetails(request.Token, ct);

    [AllowAnonymous, HttpPost("sandbox/qr/pay"), EnableRateLimiting("sandbox-confirm")]
    public async Task<IActionResult> Pay(SandboxQrRequest request, CancellationToken ct)
    {
        await payments.CompleteQr(request.Token, ct);
        return NoContent();
    }

    [AllowAnonymous, HttpPost("sandbox/qr/scan"), EnableRateLimiting("sandbox-confirm")]
    public Task<SandboxQrDetails> Scan(SandboxQrRequest request, CancellationToken ct) =>
        payments.CompleteQr(request.Token, ct);

    [AllowAnonymous, HttpGet("sandbox/qr/checkout")]
    public IActionResult Checkout()
    {
        if (!payments.SandboxEnabled) return NotFound();
        var nonce = Convert.ToBase64String(RandomNumberGenerator.GetBytes(18));
        Response.Headers["Content-Security-Policy"] =
            $"default-src 'none'; script-src 'nonce-{nonce}'; style-src 'nonce-{nonce}'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
        Response.Headers["Referrer-Policy"] = "no-referrer";
        return Content($$"""
            <!doctype html>
            <html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
            <title>Thanh Toán · Give-AID</title>
            <style nonce="{{nonce}}">
              body{margin:0;background:#faf7f1;color:#18352d;font:1rem/1.5 system-ui,sans-serif}
              main{box-sizing:border-box;width:min(calc(100% - 2rem),28rem);margin:clamp(2rem,12vh,8rem) auto;padding:1.5rem;background:white;border:1px solid #d5e3da;border-radius:1rem}
              h1{font-size:1.65rem;margin:0 0 .5rem} strong{display:block;font-size:1.8rem;margin-top:1rem}
              button{width:100%;min-height:48px;border:0;border-radius:.6rem;background:#24664e;color:white;font:inherit;font-weight:700;cursor:pointer}
              button:disabled{opacity:.55;cursor:default} button[hidden]{display:none} #reference{overflow-wrap:anywhere}
            </style></head>
            <body><main>
              <h1>Thanh Toán</h1><p>Thanh toán cho khoản ủng hộ Give-AID.</p>
              <strong id="amount"></strong><p id="reference"></p>
              <button id="pay" hidden>Thử xác nhận lại</button>
              <p id="status" role="status">Đang kiểm tra giao dịch…</p>
            </main><script nonce="{{nonce}}">
              const token = location.hash.slice(1);
              const pay = document.querySelector('#pay');
              const status = document.querySelector('#status');
              const completed = () => {
                pay.hidden = true;
                status.textContent = 'Đã thanh toán mô phỏng. Bạn có thể quay lại app Give-AID.';
              };
              async function request(action) {
                const response = await fetch('./' + action, {
                  method: 'POST',
                  credentials: 'omit',
                  headers: {'Content-Type': 'application/json', 'X-Requested-With': 'GiveAid'},
                  body: JSON.stringify({token})
                });
                if (!response.ok) {
                  const error = await response.json().catch(() => ({}));
                  throw new Error(error.title || 'Không xử lý được giao dịch Sandbox.');
                }
                return response;
              }
              if (!token) status.textContent = 'Liên kết QR không có mã giao dịch.';
              else request('details').then(response => response.json()).then(async details => {
                document.querySelector('#amount').textContent = new Intl.NumberFormat('vi-VN', {
                  style: 'currency', currency: 'VND'
                }).format(details.amount);
                document.querySelector('#reference').textContent = details.reference;
                if (details.confirmed) completed();
                else {
                  status.textContent = 'Đang xác nhận thanh toán thử…';
                  try { await request('pay'); completed(); }
                  catch (error) { status.textContent = error.message; pay.hidden = false; }
                }
              }).catch(error => { status.textContent = error.message; });
              pay.addEventListener('click', async () => {
                pay.disabled = true;
                status.textContent = 'Đang xác nhận giao dịch…';
                try { await request('pay'); completed(); }
                catch (error) { status.textContent = error.message; pay.disabled = false; }
              });
            </script></body></html>
            """, "text/html; charset=utf-8");
    }
}
