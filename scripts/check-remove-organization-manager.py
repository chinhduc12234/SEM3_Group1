"""Run the generated EF migration and verify fixtures in a temporary SQL Server database."""
import os
from pathlib import Path
import subprocess
import tempfile
import uuid

ROOT = Path(__file__).resolve().parents[1]
MIGRATION = "20261218023000_RemoveOrganizationManager"
BEFORE = "20261216071933_FeedbackSubmittedCategory"


def main():
    settings = dict(line.split("=", 1) for line in (ROOT / ".env").read_text(encoding="utf-8-sig").splitlines()
                    if "=" in line and not line.startswith("#"))
    env = dict(os.environ, SQLCMDPASSWORD=settings["SQL_SA_PASSWORD"])
    database = "GiveAid_RoleRemovalTest_" + uuid.uuid4().hex
    container = os.environ.get("COMPOSE_PROJECT_NAME", "give-aid") + "-sqlserver-1"

    def execute(sql, target="master"):
        process = subprocess.run(
            ["docker", "exec", "-i", "-e", "SQLCMDPASSWORD", container,
             "/opt/mssql-tools18/bin/sqlcmd", "-S", "localhost", "-U", "sa", "-C", "-b", "-d", target],
            input=sql, text=True, capture_output=True, env=env)
        if process.returncode:
            raise RuntimeError(process.stdout + process.stderr)
        return process.stdout

    with tempfile.TemporaryDirectory() as temp:
        migration = Path(temp) / "migration.sql"
        subprocess.run(["dotnet", "ef", "migrations", "script", BEFORE, MIGRATION,
                        "--project", "backend/OrganizationService", "--no-build", "--output", str(migration)],
                       cwd=ROOT, check=True)
        execute(f"CREATE DATABASE [{database}];")
        try:
            execute("""
                CREATE TABLE Organizations (Id uniqueidentifier PRIMARY KEY, ApplicantUserId uniqueidentifier NOT NULL);
                CREATE TABLE Members (Id uniqueidentifier PRIMARY KEY, OrganizationId uniqueidentifier NOT NULL,
                    UserId uniqueidentifier NULL, Role nvarchar(40) NOT NULL, IsActive bit NOT NULL,
                    JoinedAt datetimeoffset NOT NULL DEFAULT SYSDATETIMEOFFSET(),
                    UpdatedAt datetimeoffset NOT NULL DEFAULT SYSDATETIMEOFFSET(), Version rowversion);
                CREATE TABLE OrganizationMemberRole (MemberId uniqueidentifier REFERENCES Members(Id),
                    Role nvarchar(40), PRIMARY KEY(MemberId, Role));
                CREATE TABLE Feedback (Id uniqueidentifier PRIMARY KEY, OrganizationId uniqueidentifier,
                    AssignedTo uniqueidentifier NULL, State nvarchar(16), Resolution nvarchar(2000),
                    UpdatedAt datetimeoffset DEFAULT SYSDATETIMEOFFSET(), Version rowversion);
                CREATE TABLE Invitations (Id uniqueidentifier PRIMARY KEY, OrganizationId uniqueidentifier,
                    InvitedBy uniqueidentifier, RolesJson nvarchar(max), State nvarchar(20),
                    ExpiresAt datetimeoffset, Version rowversion);
                CREATE TABLE Activities (Id uniqueidentifier PRIMARY KEY, OrganizationId uniqueidentifier,
                    ActorUserId uniqueidentifier, Action nvarchar(60), Detail nvarchar(2000), At datetimeoffset);
                CREATE TABLE __EFMigrationsHistory (MigrationId nvarchar(150) PRIMARY KEY,
                    ProductVersion nvarchar(32) NOT NULL);
                DECLARE @org uniqueidentifier = '00000000-0000-0000-0000-000000000001';
                INSERT Organizations VALUES (@org,'00000000-0000-0000-0000-000000000010');
                INSERT Members (Id, OrganizationId, UserId, Role, IsActive) VALUES
                    ('00000000-0000-0000-0000-000000000010', @org,'00000000-0000-0000-0000-000000000010','OWNER',1),
                    ('00000000-0000-0000-0000-000000000011', @org,'00000000-0000-0000-0000-000000000011','ORGANIZATION_MANAGER',1),
                    ('00000000-0000-0000-0000-000000000012', @org,'00000000-0000-0000-0000-000000000012','ORGANIZATION_MANAGER',1),
                    ('00000000-0000-0000-0000-000000000013', @org,'00000000-0000-0000-0000-000000000013','ORGANIZATION_MANAGER',0),
                    ('00000000-0000-0000-0000-000000000014', @org,'00000000-0000-0000-0000-000000000014','STAFF',1);
                INSERT OrganizationMemberRole SELECT Id, Role FROM Members;
                INSERT OrganizationMemberRole VALUES ('00000000-0000-0000-0000-000000000012','FINANCE_MANAGER');
                INSERT Feedback (Id, OrganizationId, AssignedTo, State, Resolution) VALUES
                    (NEWID(), @org,'00000000-0000-0000-0000-000000000011','IN_PROGRESS',NULL),
                    (NEWID(), @org,'00000000-0000-0000-0000-000000000012','RESOLVED','Historical result');
                INSERT Invitations (Id, OrganizationId, InvitedBy, RolesJson, State, ExpiresAt)
                VALUES (NEWID(), @org,'00000000-0000-0000-0000-000000000010','["ORGANIZATION_MANAGER"]','PENDING',DATEADD(day,1,SYSDATETIMEOFFSET())),
                       (NEWID(), @org,'00000000-0000-0000-0000-000000000010','["ORGANIZATION_MANAGER","CAMPAIGN_MANAGER"]','PENDING',DATEADD(day,1,SYSDATETIMEOFFSET())),
                       (NEWID(), @org,'00000000-0000-0000-0000-000000000010','["ORGANIZATION_MANAGER"]','ACCEPTED',DATEADD(day,1,SYSDATETIMEOFFSET()));
                SELECT Id, Version INTO MemberVersions FROM Members;
                SELECT Id, Version, State INTO InvitationVersions FROM Invitations;
                GO
                """, database)
            execute(migration.read_text(encoding="utf-8-sig"), database)
            execute("""
                IF (SELECT COUNT(*) FROM Members) <> 5 THROW 51010, 'Membership lost', 1;
                IF (SELECT COUNT(*) FROM Members WHERE Role='STAFF') <> 3 THROW 51011, 'Incorrect STAFF fallback', 1;
                IF NOT EXISTS (SELECT 1 FROM Members WHERE Role='FINANCE_MANAGER') THROW 51012, 'Multi-role lost', 1;
                IF NOT EXISTS (SELECT 1 FROM Members WHERE Role='STAFF' AND IsActive=0) THROW 51013, 'Inactive status lost', 1;
                IF EXISTS (SELECT 1 FROM Members m JOIN MemberVersions v ON v.Id=m.Id
                    WHERE m.Id IN ('00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000014')
                      AND m.Version <> v.Version) THROW 51014, 'Unrelated membership modified', 1;
                IF (SELECT COUNT(*) FROM Invitations) <> 3 THROW 51015, 'Invitation lost', 1;
                IF NOT EXISTS (SELECT 1 FROM Invitations WHERE State='REVOKED' AND RolesJson='["ORGANIZATION_MANAGER"]')
                    THROW 51016, 'Single-role invitation not revoked', 1;
                IF NOT EXISTS (SELECT 1 FROM Invitations WHERE State='PENDING' AND RolesJson='["CAMPAIGN_MANAGER"]')
                    THROW 51017, 'Mixed invitation not migrated', 1;
                IF EXISTS (SELECT 1 FROM Invitations i JOIN InvitationVersions v ON i.Id=v.Id
                    WHERE v.State='PENDING' AND i.Version=v.Version) THROW 51018, 'Invitation version reused', 1;
                IF EXISTS (SELECT 1 FROM Invitations i JOIN InvitationVersions v ON i.Id=v.Id
                    WHERE v.State='ACCEPTED' AND (i.Version<>v.Version OR i.RolesJson<>'["ORGANIZATION_MANAGER"]'))
                    THROW 51019, 'Closed invitation changed', 1;
                IF NOT EXISTS (SELECT 1 FROM Feedback WHERE State='IN_PROGRESS'
                    AND AssignedTo='00000000-0000-0000-0000-000000000010') THROW 51020, 'Feedback not transferred', 1;
                IF NOT EXISTS (SELECT 1 FROM Feedback WHERE State='RESOLVED' AND Resolution='Historical result'
                    AND AssignedTo='00000000-0000-0000-0000-000000000012') THROW 51021, 'Closed feedback changed', 1;
                IF (SELECT COUNT(*) FROM Activities) <> 6 THROW 51022, 'Missing migration audit', 1;
                IF NOT EXISTS (SELECT 1 FROM __EFMigrationsHistory WHERE MigrationId='20261218023000_RemoveOrganizationManager')
                    THROW 51023, 'Migration history missing', 1;
                GO
                """, database)
            print("PASS: EF migration, member roles and versions, pending invitations, feedback and audit.")
        finally:
            execute(f"ALTER DATABASE [{database}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [{database}];")


if __name__ == "__main__":
    main()
