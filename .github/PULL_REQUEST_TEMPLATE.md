## Summary

<!-- One or two sentences: what does this PR do and why. -->

## Changes

<!-- Bullet list of the main changes and touched modules/pages. -->

## Self-check

<!-- CI runs backend pytest, frontend lint/build/vitest, E2E smoke and the Docker
     build + CD verify automatically. Run the relevant local checks first and
     confirm `gh pr checks <N>` before marking ready. -->

- [ ] Backend: `python -m pytest tests/ -q`
- [ ] Frontend: `cd frontend && npm run lint && npm run build`
- [ ] Frontend tests: `cd frontend && npm run test:coverage`

## Evidence (required before ready)

<!-- Paste exact commands and results, and link or list screenshot paths. Use
     real browser evidence (1440x900 + 390x844, dark/light where applicable),
     not only unit tests or code reading. State known limitations honestly. -->

- Commands run / results:
- Browser smoke + screenshots:
- Known limitations / unverified areas:

## Visual / UX change?

<!-- If this PR changes ANY visible UI (layout, styling, components, themes,
     copy, animation), check the box and add `needs-visual-qa` at PR open time.
     Auto-merge will hold the merge until a QA member verifies the exact head
     SHA and removes the label. Logic / backend / docs / test-only changes leave
     this unchecked. -->

- [ ] This changes visible UI → label `needs-visual-qa` added at PR open

## PR base and QA rules

- [ ] Base branch is `main` (do not stack PRs on feature branches).
- [ ] QA was requested only after the PR is ready, MERGEABLE with
      mergeStateStatus CLEAN, all 8 checks green, and no open conflicts.
- [ ] If QA failed and the branch changed, the old QA is stale: keep
      `needs-visual-qa` ON and request a fresh QA on the new head SHA.

## Related

<!-- Linked issue(s) or task id, e.g. closes #12 / t56 -->
