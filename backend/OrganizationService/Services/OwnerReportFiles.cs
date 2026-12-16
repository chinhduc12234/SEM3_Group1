using System.Globalization;
using System.IO.Compression;
using System.Text;
using System.Xml.Linq;

namespace OrganizationService.Services;

internal static class OwnerReportFiles
{
    public static byte[] Csv(IEnumerable<object?[]> rows) => Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(
        string.Join("\r\n", rows.Select(row => string.Join(',', row.Select(CsvCell)))) + "\r\n")).ToArray();

    private static string CsvCell(object? value)
    {
        if (value is int or decimal) return Convert.ToString(value, CultureInfo.InvariantCulture)!;
        var text = value?.ToString() ?? "";
        if (text.TrimStart().FirstOrDefault() is '=' or '+' or '-' or '@' || text.StartsWith('\t') ||
            text.StartsWith('\r') || text.StartsWith('\n'))
            text = "'" + text;
        return "\"" + text.Replace("\"", "\"\"") + "\"";
    }

    public static byte[] Excel(IEnumerable<object?[]> rows)
    {
        using var buffer = new MemoryStream();
        using var archive = new ZipArchive(buffer, ZipArchiveMode.Create, leaveOpen: true);
        XNamespace sheet = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
        XNamespace links = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
        XNamespace packageLinks = "http://schemas.openxmlformats.org/package/2006/relationships";
        XNamespace content = "http://schemas.openxmlformats.org/package/2006/content-types";
        void Add(string path, XElement root)
        {
            using var stream = archive.CreateEntry(path, CompressionLevel.Fastest).Open();
            root.Save(stream);
        }
        XElement Relationship(string type, string target) => new(packageLinks + "Relationships",
            new XElement(packageLinks + "Relationship", new XAttribute("Id", "rId1"),
                new XAttribute("Type", links.NamespaceName + "/" + type), new XAttribute("Target", target)));
        XElement Content(string element, string key, string name, string type) =>
            new(content + element, new XAttribute(key, name), new XAttribute("ContentType", type));
        Add("[Content_Types].xml", new XElement(content + "Types",
            Content("Default", "Extension", "rels", "application/vnd.openxmlformats-package.relationships+xml"),
            Content("Override", "PartName", "/xl/workbook.xml", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"),
            Content("Override", "PartName", "/xl/worksheets/sheet1.xml", "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml")));
        Add("_rels/.rels", Relationship("officeDocument", "xl/workbook.xml"));
        Add("xl/workbook.xml", new XElement(sheet + "workbook", new XElement(sheet + "sheets",
            new XElement(sheet + "sheet", new XAttribute("name", "Give-AID"), new XAttribute("sheetId", 1), new XAttribute(links + "id", "rId1")))));
        Add("xl/_rels/workbook.xml.rels", Relationship("worksheet", "worksheets/sheet1.xml"));
        Add("xl/worksheets/sheet1.xml", new XElement(sheet + "worksheet", new XElement(sheet + "sheetData",
            rows.Select(row => new XElement(sheet + "row", row.Select(value => value is int or decimal
                ? new XElement(sheet + "c", new XElement(sheet + "v", value))
                : new XElement(sheet + "c", new XAttribute("t", "inlineStr"), new XElement(sheet + "is",
                    new XElement(sheet + "t", new XAttribute(XNamespace.Xml + "space", "preserve"), XmlText(value?.ToString() ?? ""))))))))));
        archive.Dispose();
        return buffer.ToArray();
    }

    private static string XmlText(string value) => string.Concat(value.EnumerateRunes()
        .Where(rune => rune.Value is 9 or 10 or 13 or >= 32 and <= 0xD7FF or >= 0xE000 and <= 0xFFFD or >= 0x10000)
        .Select(rune => rune.ToString()));
}
