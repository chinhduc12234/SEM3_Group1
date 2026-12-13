using ImageMagick;
using Shared;

namespace CampaignService.Services;

internal static class PublicCampaignImage
{
    private static readonly SemaphoreSlim Slots = new(2);

    internal static bool IsPublicKind(string kind) => kind is "COVER" or "GALLERY" or "FUNDRAISING_QR";

    internal static async Task<byte[]> Strip(byte[] content, string contentType, int invalidStatus, CancellationToken ct)
    {
        var format = contentType switch
        {
            "image/jpeg" => MagickFormat.Jpeg,
            "image/png" => MagickFormat.Png,
            _ => throw Invalid(invalidStatus)
        };
        await Slots.WaitAsync(ct);
        try
        {
            var settings = new MagickReadSettings { Format = format, FrameCount = 1 };
            using var image = new MagickImage();
            image.Ping(content, settings);
            if (image.Width is 0 or > 6000 || image.Height is 0 or > 6000 ||
                (ulong)image.Width * image.Height > 16_000_000)
                throw Invalid(invalidStatus);

            image.Read(content, settings);
            image.AutoOrient();
            image.Orientation = Orientation.Undefined;
            image.Strip();
            if (format == MagickFormat.Png)
                image.Settings.SetDefine(MagickFormat.Png, "include-chunk", "none,tRNS");
            return image.ToByteArray(format);
        }
        catch (MagickException)
        {
            throw Invalid(invalidStatus);
        }
        finally { Slots.Release(); }
    }

    private static ApiException Invalid(int status) =>
        new(status, "Ảnh công khai phải là JPG hoặc PNG hợp lệ, tối đa 6.000 pixel mỗi cạnh và 16 megapixel.");
}
