param([switch]$StageOnly)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
& (Join-Path $PSScriptRoot 'init-dev.ps1')
# Docker BuildKit cannot read some OneDrive reparse-point files. Materialize
# a build context with normal bytes in TEMP; source and database volumes stay intact.
$env:CAMPAIGN_UPLOAD_DIR = Join-Path $projectRoot 'uploads/campaigns'
[IO.Directory]::CreateDirectory($env:CAMPAIGN_UPLOAD_DIR) | Out-Null
$contextRoot = Join-Path ([IO.Path]::GetTempPath()) 'sem3-group1-docker'
[IO.Directory]::CreateDirectory($contextRoot) | Out-Null
$resolvedContext = (Resolve-Path -LiteralPath $contextRoot).Path
$contextPrefix = $resolvedContext + [IO.Path]::DirectorySeparatorChar
foreach ($folder in @('backend', 'frontend')) {
    $stagedFolder = Join-Path $resolvedContext $folder
    if (Test-Path -LiteralPath $stagedFolder) {
        $resolvedFolder = (Resolve-Path -LiteralPath $stagedFolder).Path
        if (-not $resolvedFolder.StartsWith($contextPrefix, [StringComparison]::OrdinalIgnoreCase)) { throw 'Staging folder escaped the build context.' }
        [IO.Directory]::Delete($resolvedFolder, $true)
    }
}
$infraFolder = Join-Path $resolvedContext 'infra'
$gatewayPath = Join-Path $infraFolder 'gateway.conf'
if (Test-Path -LiteralPath $gatewayPath -PathType Container) {
    $resolvedGateway = (Resolve-Path -LiteralPath $gatewayPath).Path
    if (-not $resolvedGateway.StartsWith($contextPrefix, [StringComparison]::OrdinalIgnoreCase)) { throw 'Gateway staging path escaped the build context.' }
    [IO.Directory]::Delete($resolvedGateway, $true)
}
$files = @('.env', '.dockerignore', 'Give-AID.slnx', 'compose.yaml', '.secrets/jwt_public.pem', '.secrets/jwt_private.pem')
$firebaseDirectory = Join-Path $projectRoot '.secrets/firebase'
[IO.Directory]::CreateDirectory((Join-Path $contextRoot '.secrets/firebase')) | Out-Null
$stagedFirebaseCredential = Join-Path $contextRoot '.secrets/firebase/firebase-admin.json'
if (Test-Path -LiteralPath (Join-Path $firebaseDirectory 'firebase-admin.json')) { $files += '.secrets/firebase/firebase-admin.json' }
elseif (Test-Path -LiteralPath $stagedFirebaseCredential -PathType Leaf) { Remove-Item -LiteralPath $stagedFirebaseCredential }
foreach ($folder in @('backend', 'frontend', 'infra')) {
    $folderRoot = Join-Path $projectRoot $folder
    Get-ChildItem -LiteralPath $folderRoot -Recurse -File | Where-Object {
        $_.FullName -notmatch '[\\/](node_modules|bin|obj|dist|\.next)[\\/]'
    } | ForEach-Object { $files += $_.FullName.Substring($projectRoot.Length + 1) }
}
foreach ($relative in $files) {
    $source = Join-Path $projectRoot $relative
    $destination = Join-Path $contextRoot $relative
    [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($destination)) | Out-Null
    # A previous Compose run can create an empty directory for a missing
    # file bind mount (for example, a JWT key). Recover the staged file path.
    if (Test-Path -LiteralPath $destination -PathType Container) {
        $resolvedDestination = (Resolve-Path -LiteralPath $destination).Path
        if (-not $resolvedDestination.StartsWith($contextPrefix, [StringComparison]::OrdinalIgnoreCase)) { throw 'Staged file path escaped the build context.' }
        [IO.Directory]::Delete($resolvedDestination, $false)
    }
    [IO.File]::WriteAllBytes($destination, [IO.File]::ReadAllBytes($source))
}
# Keep the original upload path in the staged environment as well as this
# process, so a later Compose command in that context uses the same files.
$stagedUploadPath = $env:CAMPAIGN_UPLOAD_DIR.Replace('\', '/').Replace("'", "\'")
[IO.File]::AppendAllText((Join-Path $contextRoot '.env'), "`nCAMPAIGN_UPLOAD_DIR='$stagedUploadPath'`n", [Text.UTF8Encoding]::new($false))
Write-Host "Docker build context: $contextRoot"
if ($StageOnly) { exit 0 }
Push-Location $contextRoot
try {
    docker compose build
    if ($LASTEXITCODE -ne 0) { throw 'Docker build failed.' }
    docker compose up -d --no-build
    if ($LASTEXITCODE -ne 0) { throw 'Docker startup failed.' }
    docker compose exec -T gateway nginx -s reload
    if ($LASTEXITCODE -ne 0) { throw 'Gateway reload failed.' }
    Write-Host 'Open http://localhost:8080.'
} finally { Pop-Location }
