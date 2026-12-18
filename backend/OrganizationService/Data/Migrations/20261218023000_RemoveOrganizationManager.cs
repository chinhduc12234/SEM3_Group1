using Microsoft.EntityFrameworkCore.Migrations;

namespace OrganizationService.Data.Migrations;

public partial class RemoveOrganizationManager : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            SELECT m.Id, m.OrganizationId, m.UserId, m.Role
            INTO #RetiredMembers
            FROM Members m
            WHERE m.Role = 'ORGANIZATION_MANAGER'
               OR EXISTS (SELECT 1 FROM OrganizationMemberRole r
                          WHERE r.MemberId = m.Id AND r.Role = 'ORGANIZATION_MANAGER');

            -- Keep open feedback in the owner's queue and retain the previous assignment in the audit.
            SELECT f.Id, f.OrganizationId, f.AssignedTo AS Previous, owner.UserId AS NewOwner
            INTO #FeedbackHandover
            FROM Feedback f
            JOIN #RetiredMembers m ON f.OrganizationId = m.OrganizationId AND f.AssignedTo = m.UserId
            OUTER APPLY (
                SELECT TOP (1) o.UserId FROM Members o
                WHERE o.OrganizationId = f.OrganizationId AND o.Role = 'OWNER'
                  AND o.IsActive = 1 AND o.UserId IS NOT NULL
                ORDER BY o.JoinedAt, o.Id
            ) owner
            WHERE f.State <> 'RESOLVED' AND m.Role <> 'OWNER';

            UPDATE f SET AssignedTo = h.NewOwner, UpdatedAt = SYSDATETIMEOFFSET()
            FROM Feedback f JOIN #FeedbackHandover h ON h.Id = f.Id;

            INSERT INTO Activities (Id, OrganizationId, ActorUserId, Action, Detail, At)
            SELECT NEWID(), h.OrganizationId, COALESCE(h.NewOwner, h.Previous), 'FEEDBACK_ROLE_RETIRED',
                   (SELECT h.Id AS FeedbackId, h.Previous, h.NewOwner AS AssignedTo
                    FOR JSON PATH, INCLUDE_NULL_VALUES, WITHOUT_ARRAY_WRAPPER), SYSDATETIMEOFFSET()
            FROM #FeedbackHandover h;

            -- Non-owner memberships retain any other assigned role. Add STAFF only when none remains.
            INSERT INTO OrganizationMemberRole (MemberId, Role)
            SELECT m.Id, CASE WHEN m.Role = 'ORGANIZATION_MANAGER' THEN 'STAFF' ELSE m.Role END
            FROM #RetiredMembers m
            WHERE m.Role <> 'OWNER'
              AND NOT EXISTS (SELECT 1 FROM OrganizationMemberRole r
                              WHERE r.MemberId = m.Id AND r.Role <> 'ORGANIZATION_MANAGER');

            DELETE r FROM OrganizationMemberRole r
            JOIN #RetiredMembers m ON m.Id = r.MemberId
            WHERE r.Role = 'ORGANIZATION_MANAGER';

            UPDATE m SET Role = surviving.Role, UpdatedAt = SYSDATETIMEOFFSET()
            FROM Members m JOIN #RetiredMembers a ON a.Id = m.Id
            CROSS APPLY (SELECT TOP (1) r.Role FROM OrganizationMemberRole r
                         WHERE r.MemberId = m.Id ORDER BY r.Role) surviving
            WHERE m.Role = 'ORGANIZATION_MANAGER';

            UPDATE m SET UpdatedAt = SYSDATETIMEOFFSET()
            FROM Members m JOIN #RetiredMembers a ON a.Id = m.Id
            WHERE a.Role <> 'ORGANIZATION_MANAGER';

            INSERT INTO Activities (Id, OrganizationId, ActorUserId, Action, Detail, At)
            SELECT NEWID(), a.OrganizationId, COALESCE(owner.UserId, a.UserId, org.ApplicantUserId),
                   'MEMBER_ROLE_RETIRED',
                   (SELECT a.Id AS MemberId, 'ORGANIZATION_MANAGER' AS RetiredRole, m.Role AS PrimaryRole
                    FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), SYSDATETIMEOFFSET()
            FROM #RetiredMembers a
            JOIN Members m ON m.Id = a.Id
            JOIN Organizations org ON org.Id = a.OrganizationId
            OUTER APPLY (SELECT TOP (1) o.UserId FROM Members o WHERE o.OrganizationId = a.OrganizationId
                         AND o.Role = 'OWNER' AND o.IsActive = 1 AND o.UserId IS NOT NULL
                         ORDER BY o.JoinedAt, o.Id) owner;

            SELECT i.Id, i.OrganizationId, i.InvitedBy, i.RolesJson AS PreviousRoles,
                   kept.RoleCount, kept.RolesJson
            INTO #RetiredInvitations
            FROM Invitations i
            CROSS APPLY (
                SELECT COUNT(*) AS RoleCount,
                    COALESCE(N'[' + STRING_AGG(N'"' + STRING_ESCAPE(r.value, 'json') + N'"', N',')
                        WITHIN GROUP (ORDER BY r.value) + N']', N'[]') AS RolesJson
                FROM OPENJSON(i.RolesJson) r WHERE r.value <> 'ORGANIZATION_MANAGER'
            ) kept
            WHERE i.State = 'PENDING' AND i.ExpiresAt > SYSDATETIMEOFFSET()
              AND EXISTS (SELECT 1 FROM OPENJSON(i.RolesJson) r WHERE r.value = 'ORGANIZATION_MANAGER');

            UPDATE i SET State = CASE WHEN a.RoleCount = 0 THEN 'REVOKED' ELSE i.State END,
                RolesJson = CASE WHEN a.RoleCount = 0 THEN i.RolesJson ELSE a.RolesJson END
            FROM Invitations i JOIN #RetiredInvitations a ON a.Id = i.Id;

            INSERT INTO Activities (Id, OrganizationId, ActorUserId, Action, Detail, At)
            SELECT NEWID(), a.OrganizationId, a.InvitedBy, 'INVITATION_ROLE_RETIRED',
                   (SELECT a.Id AS InvitationId, JSON_QUERY(a.PreviousRoles) AS PreviousRoles,
                           JSON_QUERY(a.RolesJson) AS RemainingRoles
                    FOR JSON PATH, WITHOUT_ARRAY_WRAPPER), SYSDATETIMEOFFSET()
            FROM #RetiredInvitations a;

            IF EXISTS (SELECT 1 FROM Members WHERE Role = 'ORGANIZATION_MANAGER')
                OR EXISTS (SELECT 1 FROM OrganizationMemberRole WHERE Role = 'ORGANIZATION_MANAGER')
                THROW 51000, 'Retired membership role remains.', 1;
            IF EXISTS (SELECT 1 FROM Invitations i CROSS APPLY OPENJSON(i.RolesJson) r
                       WHERE i.State = 'PENDING' AND i.ExpiresAt > SYSDATETIMEOFFSET()
                         AND r.value = 'ORGANIZATION_MANAGER')
                THROW 51001, 'A pending invitation still grants the retired role.', 1;

            DROP TABLE #RetiredInvitations, #FeedbackHandover, #RetiredMembers;
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        throw new NotSupportedException("Restore the pre-migration backup to recover the original role assignments.");
    }
}
