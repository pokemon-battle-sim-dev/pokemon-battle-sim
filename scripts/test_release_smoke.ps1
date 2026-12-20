<#
.SYNOPSIS
  Local preflight smoke validator for release scripts, workflows, and monolith artifacts.
#>
param(
  [string]$RepoPath = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = "Stop"

Write-Host "[test_release_smoke] 1/5 Checking required release files..."
$required = @(
  "deploy/monolith/Dockerfile",
  "deploy/monolith/build.sh",
  "deploy/monolith/pokemon_data.sha256",
  ".github/workflows/publish-monolith.yml",
  ".github/workflows/cd-deploy.yml",
  "scripts/release.ps1"
)
foreach ($rel in $required) {
  $full = Join-Path $RepoPath $rel
  if (-not (Test-Path $full)) {
    throw "[test_release_smoke] Missing required file: $rel"
  }
}

Write-Host "[test_release_smoke] 2/5 Validating PowerShell AST syntax for release.ps1..."
$errors = $null
$tokens = $null
[void][System.Management.Automation.Language.Parser]::ParseFile(
  (Join-Path $RepoPath "scripts/release.ps1"),
  [ref]$tokens,
  [ref]$errors
)
if ($errors.Count -gt 0) {
  throw "[test_release_smoke] Syntax error in scripts/release.ps1: $($errors[0].Message)"
}

Write-Host "[test_release_smoke] 3/5 Testing SemVer channel guard logic..."
$semverRegex = '^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?$'
$cases = @(
  @{ tag = "v1.0.0"; valid = $true; pre = $false },
  @{ tag = "v2.3.4-rc.1"; valid = $true; pre = $true },
  @{ tag = "v01.0.0"; valid = $false; pre = $false },
  @{ tag = "pokemon-data-v1"; valid = $false; pre = $false },
  @{ tag = "v1.0.0+build.1"; valid = $false; pre = $false }
)
foreach ($c in $cases) {
  $matched = ($c.tag -match $semverRegex)
  if ($matched -ne $c.valid) {
    throw "[test_release_smoke] SemVer case failed for $($c.tag): expected=$($c.valid) got=$matched"
  }
  if ($matched -and ($c.tag.Contains("-") -ne $c.pre)) {
    throw "[test_release_smoke] Prerelease detection failed for $($c.tag)"
  }
}

Write-Host "[test_release_smoke] 4/5 Checking SHA256 snapshot pin format..."
$sha = (Get-Content (Join-Path $RepoPath "deploy/monolith/pokemon_data.sha256") -Raw).Trim()
if ($sha -notmatch '^[a-fA-F0-9]{64}$') {
  throw "[test_release_smoke] Invalid SHA256 in deploy/monolith/pokemon_data.sha256: $sha"
}

Write-Host "[test_release_smoke] 5/5 Running release.ps1 dry-run checks (test + stable rejection)..."
& (Join-Path $RepoPath "scripts/release.ps1") -Version "v9.9.9-rc.1" -Channel "test" -DryRun -SkipChecks -RepoPath $RepoPath
if ($LASTEXITCODE -ne 0) {
  throw "[test_release_smoke] test-channel dry run failed"
}

$rejected = $false
try {
  & (Join-Path $RepoPath "scripts/release.ps1") -Version "v9.9.9-rc.1" -Channel "stable" -DryRun -SkipChecks -RepoPath $RepoPath
} catch {
  $rejected = $true
}
if (-not $rejected) {
  throw "[test_release_smoke] stable channel MUST reject prerelease tag v9.9.9-rc.1"
}

Write-Host "[test_release_smoke] ALL CHECKS PASSED!"
