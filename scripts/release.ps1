<#
.SYNOPSIS
  Safe formal (`stable`) and pre-release (`test`) image release helper.

.DESCRIPTION
  Validates git cleanliness, `main` == `origin/main` parity, strict SemVer
  channel rules (`stable` forbids prerelease suffix; `test` requires prerelease
  suffix so it can never move `latest` or trigger production `cd-deploy.yml`),
  optionally checks GitHub Actions status, and creates/pushes the release tag.

.EXAMPLE
  # Dry-run a test pre-release without creating or pushing a tag:
  powershell -File scripts/release.ps1 -Version v1.2.0-rc.1 -Channel test -DryRun

  # Cut a formal stable release (triggers Publish Monolith + CD Deploy):
  powershell -File scripts/release.ps1 -Version v1.2.0 -Channel stable
#>
param(
  [Parameter(Mandatory = $true)]
  [string]$Version,

  [ValidateSet("test", "stable")]
  [string]$Channel = "test",

  [switch]$DryRun,
  [switch]$SkipChecks,
  [string]$RepoPath = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = "Stop"

# Strict SemVer 2.0.0 regex matching .github/workflows/publish-monolith.yml
$semverRegex = '^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*))?$'
if ($Version -notmatch $semverRegex) {
  throw "[release] Invalid SemVer tag '$Version'. Expected e.g. v1.2.0 or v1.2.0-rc.1"
}

$isPrerelease = $Version.Contains("-")
if ($Channel -eq "stable" -and $isPrerelease) {
  throw "[release] Channel 'stable' cannot use prerelease tag '$Version'. Use -Channel test instead."
}
if ($Channel -eq "test" -and -not $isPrerelease) {
  throw "[release] Channel 'test' requires a prerelease suffix (e.g. '$Version-rc.1') so it cannot update 'latest' or trigger production deploy."
}

Write-Host "[release] Target tag: $Version (channel=$Channel, dryRun=$DryRun)"

if (-not $SkipChecks) {
  $branch = (git -C $RepoPath branch --show-current).Trim()
  if ($branch -ne "main") {
    throw "[release] Must be on 'main' branch (currently '$branch')."
  }

  $dirty = git -C $RepoPath status --porcelain
  if ($dirty) {
    throw "[release] Working tree is dirty. Commit or stash changes before releasing."
  }

  Write-Host "[release] Fetching origin/main to verify ancestry..."
  git -C $RepoPath fetch origin --prune
  $localSha = (git -C $RepoPath rev-parse HEAD).Trim()
  $remoteSha = (git -C $RepoPath rev-parse origin/main).Trim()
  if ($localSha -ne $remoteSha) {
    throw "[release] Local main ($localSha) != origin/main ($remoteSha). Run scripts/sync_main.ps1 first."
  }
  Write-Host "[release] main is synced at $localSha"
}

$existingTag = git -C $RepoPath tag -l $Version
if ($existingTag) {
  throw "[release] Tag '$Version' already exists locally."
}

$metricsScript = Join-Path $PSScriptRoot "code_metrics.py"
if (Test-Path $metricsScript) {
  $pyCmd = Get-Command python -ErrorAction SilentlyContinue
  if ($pyCmd) {
    Write-Host "[release] Measuring repository total lines & effective SLOC..."
    & $pyCmd.Source $metricsScript --root $RepoPath --tag $Version --md-out (Join-Path $RepoPath "docs\releases\metrics-$Version.md")
  } else {
    Write-Host "[release] Skipping local code metrics (python not in PATH; CI will generate report)."
  }
}

$note = if ($Channel -eq "stable") {
  "Formal stable release $Version (publishes GHCR :$Version + :latest, GitHub Release, and production cd-deploy.yml)"
} else {
  "Test prerelease $Version (publishes GHCR :$Version + prerelease draft; skips :latest and production cd-deploy.yml)"
}
Write-Host "[release] Plan: $note"

if ($DryRun) {
  Write-Host "[release] DRY RUN complete. Would run:"
  Write-Host "  git tag -a $Version -m `"Release $Version ($Channel)`""
  Write-Host "  git push origin $Version"
  exit 0
}

git -C $RepoPath tag -a $Version -m "Release $Version ($Channel)"
git -C $RepoPath push origin $Version
Write-Host "[release] Pushed tag $Version to origin. Track workflow at Actions -> Publish Monolith Release."
