---
name: Good first issue
about: Propose a small, well-scoped starter task
title: "[good first issue] "
labels: good first issue
assignees: ""
---

## Task

Describe the small, self-contained change. It should be doable without a full
planner rewrite.

## Files likely involved

- [ ] `src/trainer/` or `src/launcher/` module plus rebuilt, gitignored
      `dist/trainer.js` when trainer source changed
- [ ] `tests/trainer/fixtures/sim_modes.html`, `guard.html`, or a suite assertion
- [ ] `docs/trainer/guide.md`
- [ ] `docs/architecture.md` / `docs/trainer/modules.md`
- [ ] `docs/trainer/testing.md` / `docs/performance.md`
- [ ] `src/probe/state_probe.js` documentation

## Acceptance criteria

- [ ] The change is behind a `TUNE` constant or safe default if it affects steering.
- [ ] `python scripts/build.py --check` and `node --check dist/trainer.js` pass.
- [ ] A deterministic scenario or assertion fails before and passes after.
- [ ] Chrome and Edge suites pass (`31/31`, `35/35`, `41/41`, `14/14`, `73/73`).
- [ ] A live result is recorded when the issue needs live evidence.
- [ ] The launcher never starts a run; the trainer starts/restarts only from the explicit panel **Start run** / **Play again** button.

## Mentorship notes

Add hints, links to relevant constants, or a suggested first PR shape here.
