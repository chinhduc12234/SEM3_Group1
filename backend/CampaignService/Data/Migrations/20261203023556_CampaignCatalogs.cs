using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

#pragma warning disable CA1814 // Prefer jagged arrays over multidimensional

namespace CampaignService.Data.Migrations
{
    /// <inheritdoc />
    public partial class CampaignCatalogs : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "CatalogItems",
                columns: table => new
                {
                    Kind = table.Column<string>(type: "nvarchar(24)", maxLength: 24, nullable: false),
                    Code = table.Column<string>(type: "nvarchar(40)", maxLength: 40, nullable: false),
                    Name = table.Column<string>(type: "nvarchar(120)", maxLength: 120, nullable: false),
                    IsActive = table.Column<bool>(type: "bit", nullable: false),
                    Version = table.Column<byte[]>(type: "rowversion", rowVersion: true, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_CatalogItems", x => new { x.Kind, x.Code });
                });

            migrationBuilder.InsertData(
                table: "CatalogItems",
                columns: new[] { "Code", "Kind", "IsActive", "Name" },
                values: new object[,]
                {
                    { "COMMUNICATIONS", "budget-categories", true, "Truyền thông" },
                    { "CONTINGENCY", "budget-categories", true, "Dự phòng" },
                    { "EQUIPMENT", "budget-categories", true, "Thiết bị" },
                    { "LODGING", "budget-categories", true, "Lưu trú" },
                    { "MEALS", "budget-categories", true, "Ăn uống" },
                    { "OTHER", "budget-categories", true, "Khác" },
                    { "PERSONNEL", "budget-categories", true, "Nhân sự" },
                    { "SUPPLIES", "budget-categories", true, "Vật tư" },
                    { "TRANSPORT", "budget-categories", true, "Di chuyển" },
                    { "VENUE", "budget-categories", true, "Địa điểm" },
                    { "CHILDREN", "causes", true, "Trẻ em" },
                    { "COMMUNITY", "causes", true, "Cộng đồng" },
                    { "DISABLED", "causes", true, "Người khuyết tật" },
                    { "DISASTER_RELIEF", "causes", true, "Thiên tai" },
                    { "EDUCATION", "causes", true, "Giáo dục" },
                    { "ELDERLY", "causes", true, "Người cao tuổi" },
                    { "ENVIRONMENT", "causes", true, "Môi trường" },
                    { "HEALTH", "causes", true, "Sức khỏe" },
                    { "WOMEN", "causes", true, "Phụ nữ" },
                    { "YOUTH", "causes", true, "Thanh niên" },
                    { "COMMUNICATIONS", "volunteer-groups", true, "Truyền thông" },
                    { "COMMUNITY", "volunteer-groups", true, "Hỗ trợ người thụ hưởng" },
                    { "COORDINATION", "volunteer-groups", true, "Điều phối người tham gia" },
                    { "EVENT_SUPPORT", "volunteer-groups", true, "Hỗ trợ tổ chức hoạt động" },
                    { "GENERAL", "volunteer-groups", true, "Hỗ trợ chung" },
                    { "SAFETY", "volunteer-groups", true, "An toàn và sơ cứu" }
                });

            migrationBuilder.CreateIndex(
                name: "IX_CatalogItems_Kind_IsActive_Name",
                table: "CatalogItems",
                columns: new[] { "Kind", "IsActive", "Name" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "CatalogItems");
        }
    }
}
