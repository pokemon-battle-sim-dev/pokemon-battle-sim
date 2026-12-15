# Security Policy

## Supported versions

| Version | Supported |
|---|---|
| `v1.0` (latest stable) | Yes |
| pre-release / `main` | Best effort |

## Reporting a vulnerability

Please **do not** open a public issue for security vulnerabilities.

This repository has **private vulnerability reporting** enabled. To report a
vulnerability:

1. Open the **Security** tab on the repository.
2. Click **Report a vulnerability**.
3. Describe the issue, including steps to reproduce and affected versions.

The report is private and only visible to the maintainers. We will acknowledge
receipt, investigate, and coordinate a fix and disclosure with you.

## What to expect

- We aim to acknowledge reports within a few days.
- We will keep you informed of progress and credit you in the release notes
  (unless you prefer to remain anonymous).
- Once a fix is available, we will publish an advisory and a patched release.

## Scope

Relevant reports include, but are not limited to: remote code execution, path
traversal in the image/asset handling, injection in the API layer, and
sensitive-data exposure. The application is a single-player game with an
in-memory, single-worker backend; please note that multi-user isolation is
limited to per-battle locks and not intended as a hardened multi-tenant service.
