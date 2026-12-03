using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DonationService.Data.Migrations
{
    /// <inheritdoc />
    public partial class InKindHandoverLedger : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "InKindHandovers",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    CampaignId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ActivityId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    ActivityTitle = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: false),
                    BudgetItemId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    Quantity = table.Column<decimal>(type: "decimal(18,2)", precision: 18, scale: 2, nullable: false),
                    Note = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: false),
                    RecordedBy = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    RecordedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    RequestId = table.Column<Guid>(type: "uniqueidentifier", nullable: false),
                    RequestHash = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_InKindHandovers", x => x.Id);
                    table.CheckConstraint("CK_InKindHandovers_Quantity", "[Quantity] > 0");
                });

            migrationBuilder.CreateIndex(
                name: "IX_InKindHandovers_CampaignId_ActivityId_RecordedAt",
                table: "InKindHandovers",
                columns: new[] { "CampaignId", "ActivityId", "RecordedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_InKindHandovers_CampaignId_BudgetItemId",
                table: "InKindHandovers",
                columns: new[] { "CampaignId", "BudgetItemId" });

            migrationBuilder.CreateIndex(
                name: "IX_InKindHandovers_CampaignId_RequestId",
                table: "InKindHandovers",
                columns: new[] { "CampaignId", "RequestId" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "InKindHandovers");
        }
    }
}
