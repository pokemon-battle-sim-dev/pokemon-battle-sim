<#
.SYNOPSIS
  Safely synchronize local `main` with `origin/main` and prune merged stale branches.
#>
param(
  [string]$RepoPath = (Split-Path -Parent $PSScriptRoot)
)

$ErrorActionPreference = "Stop"

Write-Host "[sync_main] Fetching origin with --prune..."
git -C $RepoPath fetch origin --prune

$dirty = git -C $RepoPath status --porcelain
if ($dirty) {
  Write-Warning "[sync_main] Working tree is dirty; refusing to discard changes. Commit or stash first."
  git -C $RepoPath status --short
  exit 1
}

Write-Host "[sync_main] Checking out and fast-forwarding main..."
git -C $RepoPath checkout main
git -C $RepoPath pull --ff-only origin main

Write-Host "[sync_main] Pruning local branches whose remote tracking branch is gone..."
$branchLines = git -C $RepoPath branch -vv
foreach ($line in $branchLines) {
  if ($line -match '^\s*([^\*\s]+)\s+\S+\s+\[origin/[^:\]]+: gone\]') {
    $branch = $Matches[1]
    if ($branch -ne "main" -and $branch -notlike "archive/*") {
      Write-Host "  - Deleting merged stale branch: $branch"
      git -C $RepoPath branch -D $branch
    }
  }
}

Write-Host "[sync_main] Current branch topology:"
git -C $RepoPath branch -vv
git -C $RepoPath log -n 3 --oneline
