## What changed

Describe the behaviour change, the failure it addresses, and the live or offline
evidence that motivated it.

## Type

- [ ] Survival / collision avoidance
- [ ] Hunting / tail bait / peer bailout
- [ ] Feeding / corpse feast / map exploration
- [ ] Boosted-snake prediction
- [ ] Takeover, input shielding or panel UI
- [ ] Tooling / tests / docs
- [ ] Refactor with no behaviour change

## Validation

- Browser/channel:
- Duration / whether the run was released or died:
- Trainer length / displayed length-score / rank / kills:
- Offline suites (Chrome and Edge):
- A/B comparison (if tuning):

## Checklist

- [ ] Source edited under `src/trainer/`; generated `dist/trainer.js` rebuilt and left untracked.
- [ ] `python scripts/build.py --check` passes.
- [ ] `node --check dist/trainer.js` passes.
- [ ] Full Chrome suite passes (`31/31`, `35/35`, `41/41`, `14/14`, `73/73` plus benchmark).
- [ ] Full Edge suite passes (`31/31`, `35/35`, `41/41`, `14/14`, `73/73` plus benchmark).
- [ ] New behaviour has a focused failing-before/passing-after test.
- [ ] Live result, if any, is recorded in `docs/performance.md`.
- [ ] `CHANGELOG.md` updated for user-visible behaviour.
- [ ] Launcher opens the page but never clicks **Play**, starts/reconnects a run, or sends socket actions; trainer starts only from the explicit panel press and adds no launch/navigation or automatic restart.
- [ ] No leftover debug logging, local paths, generated JSON or credentials.
- [ ] Results are described as measured, with the run's state and stats.

## Survival invariants

If this touches steering, hunting or boost, explain how it preserves wall
clearance, enemy-body clearance, input shielding and release/death handling.
New behaviours should be behind a `TUNE` constant or gated default until
measured, unless the change is a strict safety fix; the panel exposes only the
Radar on/off toggle.
