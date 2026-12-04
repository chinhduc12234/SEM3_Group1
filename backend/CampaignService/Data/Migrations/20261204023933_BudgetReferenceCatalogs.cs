using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace CampaignService.Data.Migrations
{
    /// <inheritdoc />
    public partial class BudgetReferenceCatalogs : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.InsertData(
                table: "CatalogItems",
                columns: new[] { "Code", "Kind", "IsActive", "Name" },
                values: new object[,]
                {
                    { "GRANT", "funding-types", true, "Khoản tài trợ theo chương trình" },
                    { "ORGANIZATION", "funding-types", true, "Ngân sách tổ chức" },
                    { "OTHER", "funding-types", true, "Nguồn vốn khác" },
                    { "PARENT", "funding-types", true, "Phân bổ từ chiến dịch cha" },
                    { "PARTNER", "funding-types", true, "Đơn vị đồng hành" },
                    { "SPONSOR", "funding-types", true, "Nhà tài trợ" },
                    { "BAG", "measurement-units", true, "túi" },
                    { "BOX", "measurement-units", true, "hộp" },
                    { "DAY", "measurement-units", true, "ngày" },
                    { "HOUR", "measurement-units", true, "giờ" },
                    { "KILOGRAM", "measurement-units", true, "kg" },
                    { "LITRE", "measurement-units", true, "lít" },
                    { "PACK", "measurement-units", true, "gói" },
                    { "PERSON", "measurement-units", true, "người" },
                    { "PIECE", "measurement-units", true, "cái" },
                    { "PORTION", "measurement-units", true, "suất" },
                    { "SET", "measurement-units", true, "bộ" },
                    { "TRIP", "measurement-units", true, "chuyến" }
                });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "GRANT", "funding-types" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "ORGANIZATION", "funding-types" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "OTHER", "funding-types" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "PARENT", "funding-types" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "PARTNER", "funding-types" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "SPONSOR", "funding-types" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "BAG", "measurement-units" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "BOX", "measurement-units" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "DAY", "measurement-units" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "HOUR", "measurement-units" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "KILOGRAM", "measurement-units" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "LITRE", "measurement-units" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "PACK", "measurement-units" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "PERSON", "measurement-units" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "PIECE", "measurement-units" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "PORTION", "measurement-units" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "SET", "measurement-units" });

            migrationBuilder.DeleteData(
                table: "CatalogItems",
                keyColumns: new[] { "Code", "Kind" },
                keyValues: new object[] { "TRIP", "measurement-units" });
        }
    }
}
