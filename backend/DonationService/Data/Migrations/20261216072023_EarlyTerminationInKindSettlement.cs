using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace DonationService.Data.Migrations
{
    /// <inheritdoc />
    public partial class EarlyTerminationInKindSettlement : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "SettlementAt",
                table: "InKindPledges",
                type: "datetimeoffset",
                nullable: true);

            migrationBuilder.AddColumn<Guid>(
                name: "SettlementBy",
                table: "InKindPledges",
                type: "uniqueidentifier",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "SettlementReason",
                table: "InKindPledges",
                type: "nvarchar(1000)",
                maxLength: 1000,
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "SettlementAt",
                table: "InKindPledges");

            migrationBuilder.DropColumn(
                name: "SettlementBy",
                table: "InKindPledges");

            migrationBuilder.DropColumn(
                name: "SettlementReason",
                table: "InKindPledges");
        }
    }
}
