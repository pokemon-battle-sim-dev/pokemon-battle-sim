## Summary

<!-- One sentence: what does this PR do and why. -->

## Changes

<!-- Bullet list of the main changes. -->

## Self-check

<!-- CI runs backend pytest, frontend lint/build/vitest, and the E2E smoke test
     automatically once the PR is ready. Run the relevant ones locally and
     confirm via `gh pr checks <N>` before marking ready. -->

- [ ] Backend: `python -m pytest tests/ -q`
- [ ] Frontend: `cd frontend && npm run lint && npm run build`
- [ ] Frontend tests: `cd frontend && npm run test:coverage`

## Visual / UX change?

<!-- If this PR changes ANY visible UI (layout, styling, components, themes,
     copy, animation), check the box AND add the `needs-visual-qa` label. The
     auto-merge workflow will HOLD the merge until a QA member verifies it in a
     real browser and removes the label. Logic / backend / docs / test-only
     changes leave this unchecked and merge automatically on green CI. -->

- [ ] This changes visible UI → add label `needs-visual-qa`

## Scope / impact

<!-- Which modules or pages are affected? Any docs to update? -->

## Related

<!-- Linked issue(s) or task id, e.g. closes #12 / t56 -->
