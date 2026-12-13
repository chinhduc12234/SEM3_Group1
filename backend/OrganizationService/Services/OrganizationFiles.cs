using Shared;
using OrganizationService.Contracts;

namespace OrganizationService.Services;

public sealed class OrganizationFiles(UploadMalwareScanner scanner)
{
    public async Task<(byte[] Bytes, string ContentType, string Extension)> Read(OrganizationUpload file, bool imageOnly, int maxBytes, CancellationToken cancellationToken)
    {
        if (file.Length <= 0 || file.Length > maxBytes) throw new ApiException(400, $"Tệp vượt dung lượng cho phép ({maxBytes / 1024 / 1024} MB) hoặc rỗng.");
        using var stream = new MemoryStream();
        using var content = file.OpenReadStream();
        await content.CopyToAsync(stream, cancellationToken);
        var bytes = stream.ToArray();
        await scanner.EnsureClean(bytes, cancellationToken);
        var extension = Path.GetExtension(file.FileName).ToLowerInvariant();
        var type = extension switch
        {
            ".png" when bytes.AsSpan().StartsWith(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 }) => "image/png",
            ".jpg" or ".jpeg" when bytes.AsSpan().StartsWith(new byte[] { 0xff, 0xd8, 0xff }) => "image/jpeg",
            ".pdf" when !imageOnly && bytes.AsSpan().StartsWith("%PDF-"u8) => "application/pdf",
            _ => throw new ApiException(400, imageOnly ? "Chỉ nhận ảnh PNG/JPG hợp lệ." : "Chỉ nhận PDF, PNG, JPG hợp lệ.")
        };
        return (bytes, type, extension);
    }
}
