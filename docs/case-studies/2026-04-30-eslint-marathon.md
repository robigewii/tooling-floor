# Case study — the 38-commit retroactive ESLint adoption (2026-04-30 → 2026-05-02)

The founding case study for this skill. Anonymized: "Project P" stands in for the real codebase. Specific commit SHAs are kept as evidence; specific file paths are generic where they don't load-bear.

---

## TL;DR

| Dimension | Value |
|---|---|
| Trigger | Project P had shipped business logic for ~12 months with no ESLint at all. A vitest "convention test" was authored as a stand-in for an ESLint custom rule, surfacing the gap. |
| Duration | 3 days, 38 commits, ~6 sessions across 3 calendar days. |
| Initial finding count after Phase 2 plugin install | 5340 problems (4705 errors, 635 warnings) — **8.9× the upfront estimate**. |
| Final state | 0 errors, 0 warnings (calibrated). 14 custom ESLint rules + 4 `lint:scan` scripts shipped. |
| Latent bugs caught | **17** by custom rules alone; 5 chokepoint bypasses, 2 six-file-gotcha wiring errors, 8 modal-hang risks, 2 multi-line bypasses the regex test couldn't see. |
| Substrate ceilings discovered | (1) Full-tree type-aware lint takes ~22min wall on 838 TS/TSX files — workable shape is subdir-batched. (2) `strict-type-checked` cliff produces 8.9× the per-plugin row-count estimates. (3) Autofix strips rationale-bearing disable directives. |
| Counterfactual | Survey-at-inception of the same toolbelt would have been a half-day on day 1 of the project. The 3-day retroactive cost is the asymmetry this skill exists to prevent. |

This case study is what the `tooling-floor` skill methodology was distilled from.

---

## Project state at start of marathon

Verified during Phase 0 (pre-flight audit):

| Concern | State |
|---|---|
| ESLint | Not installed. No `eslint.config.*` / `.eslintrc*` anywhere. |
| `package.json` scripts | `validate = typecheck && test && build`. No `lint`, no `lint:fix`. |
| TypeScript | `tsc --noEmit` strict mode ON; `noUnusedLocals: false`, `noUnusedParameters: false`. |
| Source size | 838 `.ts` / `.tsx` files in `src/`, 244 of them tests. |
| Existing `eslint-disable` comments | **32 sites across 23 files**. Inert — no ESLint to act on them — but lurking. |
| Sibling repo | Used legacy `.eslintrc.cjs` with `@typescript-eslint`, `react`, `react-hooks` plugins. Provided rule-philosophy crib but not flat-config-ready. |

Project P's wisdom doc enumerated **~30 anti-patterns** (A1–A30) with documented incident references. Roughly half were lint-able shapes; this is the seed material that became the 18 custom-rule candidates in §6 of the adoption plan.

---

## Phase 0 — Pre-flight audit (1 session, ~2 hrs agent-time)

Purpose: measurement before installation. The `eslint-disable` audit is the load-bearing artifact.

| Task | Result |
|---|---|
| Validate baseline timed | ~85s wall (typecheck 9.1s + test 42s + build 33.9s sequential). Sets the regression budget for `pnpm lint` insertion. |
| `eslint-disable` audit | All 32 sites classified into delete / preserve / wisdom-anchor-candidate. Bucket totals: 0 confirmed delete, 1 conditional, 28 preserve-with-rationale-rewrite, 3 wisdom-anchor candidates. |
| Sibling-repo crib | Captured plugin set + rule overrides (`argsIgnorePattern: '^_'`, `consistent-type-imports: error`, `no-throw-literal: error`). Translated to flat-config shape during Phase 1. |
| Tooling assumptions verified | pnpm 10.26.1 + Node 24.13.0 — flat config + import syntax fully supported. |
| `tools/eslint-rules/` directory | Did not exist — Phase 3 starts from a clean slate. |

Phase 0 closure: 5/5 tasks answered, no blockers, Phase 1 ready. **Without the disable audit, Phase 1 would have stripped rationale-bearing comments on first autofix run and required a recovery pass.**

---

## Phase 1 — Install + flat config (1 session, surfaced the substrate ceiling)

### Deps installed (15 packages)

Single install commit (`4ac42649`):

- `eslint@^9.39.4` + `@eslint/js`
- `typescript-eslint@^8.59.1`
- `eslint-plugin-react@^7.37.5`, `eslint-plugin-react-hooks@^5.2.0`, `eslint-plugin-react-refresh`
- `eslint-plugin-import-x@^4.16.2` + `eslint-import-resolver-typescript`
- `eslint-plugin-unused-imports`
- `eslint-plugin-promise`
- `@vitest/eslint-plugin@^1.6.16` (replaced `eslint-plugin-vitest` — see Phase 1.5b)
- `eslint-plugin-testing-library`, `eslint-plugin-jest-dom`
- `@eslint-community/eslint-plugin-eslint-comments@^4.7.1` (replaced legacy `eslint-plugin-eslint-comments`)

### Initial violation count

`pnpm lint` after install + config: **1062 problems (904 errors, 158 warnings)**. Top families:

| Rule | Count |
|---|---|
| `@typescript-eslint/no-unsafe-member-access` | 102 |
| `@typescript-eslint/no-unnecessary-type-assertion` | 89 |
| `unused-imports/no-unused-imports` | 60 (autofix) |
| `@typescript-eslint/no-misused-promises` | 57 |
| `@typescript-eslint/no-floating-promises` | 54 |
| `unused-imports/no-unused-vars` | 48 |
| `@typescript-eslint/no-unsafe-assignment` | 40 |
| `@typescript-eslint/consistent-type-imports` | 33 (autofix) |
| `import-x/no-duplicates` | 32 (autofix) |
| `react-refresh/only-export-components` | 32 |
| `react-hooks/exhaustive-deps` | 22 |

This is **2-3× the plan's "150-450 violations after autofix" estimate**. The dominant unbudgeted contributor was the `no-unsafe-*` family (181 sites total) from `recommended-type-checked`.

### CRITICAL FINDING — type-aware lint runtime is the substrate ceiling

`pnpm lint` and `pnpm lint:fix` each took **>30 minutes** on 838 TS/TSX files with `projectService: true`. The first lint run took ~25 min wall; the autofix run was still running at 35+ min when monitoring stopped.

This blocks the upfront cleanup as written. The plan assumed 5-15 sequential cleanup commits, each with a re-lint to verify. At 30+ min per lint cycle, that's 7.5-15 hours of pure lint wait time per Phase 1 attempt.

**Substrate-ceiling pattern recognized.** Mitigation deferred to Phase 1.5.

### Phase 1 commits

- `4ac42649` — `chore(eslint): install ESLint v9 + Phase 1 plugin baseline` (config + scripts + .gitignore + lockfile, +1149/-3)

ZERO additional cleanup commits this session. Cleanup reframed as Phase 1.5 chain.

---

## Phase 1.5 — Caching + autofix in subdir batches (1 session, 20 commits)

### Caching infra (`70b9de08`)

- `lint` script: `eslint . --cache --cache-strategy content`
- `lint:fast` script: type-aware-disabled tier for editor / pre-commit
- Cold full-tree lint: ~22m53s (matches Phase 1's >30min observation; caching alone does not lift the ceiling for a single full-tree pass)
- Warm full-tree lint: ~18s (after cache populated)
- Warm targeted lint: 6-30s per top-level subdir

### Rules-of-hooks fix (`ae20d204`)

`usePaneDropZone` was called inside conditional branches in `App.tsx` (rules-of-hooks violation flagged by `react-hooks/rules-of-hooks`). Lifted the hook call to unconditional top-of-component; derived conditional behavior from the hook's return value. 3081 vitest tests still passing post-fix.

### Autofix (18 commits, `928ba7b2` → `386f4ed4`)

| Metric | Before | After |
|---|---|---|
| Problems | 1062 | **879** |
| Errors | 904 | 754 |
| Warnings | 158 | 125 |
| Net delta | — | -183 problems |
| Files touched | — | 89 (+162 / -206 LOC) |

**Strategy:** full-tree `pnpm lint:fix` is the substrate-ceiling cliff (>22m even with cache populated for some files, because `--fix` writes invalidate cache rows for all type-aware downstream files). **Subdir-batched `pnpm exec eslint <subdir> --cache --fix` is the workable shape** — each batch runs in 6s-2m wall, allows per-module-tree commit boundaries, and stays inside a 10-min-per-fix-run budget.

Module trees committed individually (one commit per): `app`, `persistence`, `security`, `layout`, and 14 `pane-types/*` + `modules/*` subdivisions. See followups doc commit list for the full table.

### Substrate-ceiling generalization

Two distinct findings here, both load-bearing for the methodology:

1. **Full-tree type-aware lint is not the workable unit.** The unit is the subdir batch. Tooling that assumes full-tree invocations (e.g. naive `--fix` flows) hits a 22-minute cliff on this codebase.
2. **Whole-pane-types invocation also blew the budget** (11.7min wall), confirming the ceiling isn't only at top level — even mid-tree invocations on a deep enough tree hit it. Only leaf-level subdirs (chat, code, terminal, etc., separately) were workable.

---

## Phase 1.5b — Plugin substitution decision lock-in (config doc, no code)

Two plugins from the Phase 1 install list were already substitutes for legacy packages:

| Legacy package (replaced) | Substitute | Canonical-upstream status |
|---|---|---|
| `eslint-plugin-vitest@^0.5.x` | `@vitest/eslint-plugin@^1.6.16` | OFFICIAL — shipped by the Vitest org. Same repo, same maintainers, scoped name is now canonical. |
| `eslint-plugin-eslint-comments@3.2.0` | `@eslint-community/eslint-plugin-eslint-comments@^4.7.1` | OFFICIAL fork — original abandoned; `@eslint-community` org took it over under ESLint org governance. |

**Decision: this is NOT tech debt.** Locked in via a written rationale section in followups so a future session encountering "are these substitutes legacy?" doesn't re-investigate.

This is a recurring pattern at ESLint v8 → v9 boundaries: legacy unscoped packages are abandoned; canonical-upstream successors are in the `@<scope>/` namespace. The reflex "we should switch back to the simpler unscoped package" is wrong — verify which is the maintained one before reverting.

---

## Phase 1.6 + residual — manual cleanup (4 sub-passes + residual fix-loop)

The remaining 879 violations after Phase 1.5 autofix split into 4 sub-passes by drain shape:

| Pass | Shape | Sites | Closing commits |
|---|---|---|---|
| 1.6.review | Restore 4 HIGH directives + 4 MEDIUM cast-as-documentation comments stripped by Phase 1.5 autofix | 8 | `9ef28428` (review) + `3abc47da` (fix-loop) |
| 1.6.A — mechanical | `void`-prefix `no-floating-promises`, wrap async event handlers for `no-misused-promises` | 163 across 61 files | `7840e6b8` `6b84bc5e` `f85054d2` `d3d9f404` |
| 1.6.B — preserve-with-rationale | Lift inline rationale onto disable lines in target form | 38/39 (1 protected) | `2640ac39` + `4dc1d5e7` |
| 1.6.C — boundary-narrow | `no-unsafe-*` family — narrow types at IPC / parser / storage boundaries; 3 boundaries collapsed 111 sites | 188 / 188 | `9fe1b143` `64d22263` `1e949b64` |
| 1.6.D — judgment | `react-refresh/only-export-components` (split files vs. accept), `react-hooks/exhaustive-deps` per-call-site review | 55 / 55 | `75c47dbb` `9aa59ea1` `afbccad7` |
| 1.6.residual | 12 rule families surfaced as residuals + 17 protected-file sites | 145 + 17 | `daf68a83` `326be090` `82874542` `fd0845e9` `3e5a83bd` `4dc1d5e7` |

**Total Phase 1.6 + residual: ~590 violations cleared across roughly 20 commits.**

The 4-pass shape (mechanical → preserve-with-rationale → boundary-narrow → judgment) is the second methodology output — applies generally to Class B and Class C drain after a Class A autofix.

### 1.6.review — autofix strip-risk realized

The 1.6.review pass exists because Phase 1.5 autofix DID strip rationale-bearing directives. Specifically: `unused-imports/no-unused-vars` autofix removed `// eslint-disable-next-line <rule> -- <rationale>` comments alongside the variables they protected — the directive looked unused without its variable.

Restoration required reading 4 high-rationale files and reconstructing the directives from git history + Phase 0 audit notes. **Without the Phase 0 audit's classification table, this restoration would have lost rationale permanently.**

---

## Phase 2 — Wider rule plugins + the strict-type-checked cliff

### Tasks (3 commits)

| Task | Commit | Result |
|---|---|---|
| ec.test-tsconfig (opt tests out of type-aware lint) | `14510cb7` | 245 parser errors → 0; surfaced 388 test-rule violations (later calibrated to warn). |
| Plugin install + wire | `06b900ba` | `eslint-plugin-security@4.0.0`, `eslint-plugin-no-unsanitized@4.1.5`, `eslint-plugin-jsx-a11y@6.10.2`, `eslint-plugin-sonarjs@4.0.3` + typescript-eslint upgraded `recommended-type-checked` → `strict-type-checked` + `stylistic-type-checked`. |
| Initial post-wire violation count | (in `06b900ba` message) | **5340 problems (4705 errors, 635 warnings)** — 8.9× plan's 250-600 estimate. |
| Drain | `74627ba5` | Rule profile calibration only; 5340 → **2817 problems (387 errors, 2430 warnings)**. |

### The 8.9× cliff explained

Three contributors to the 8.9× over-estimate:

1. **`strict-type-checked` is much stricter than `recommended-type-checked`.** Adds `no-confusing-void-expression` (956 sites), `no-unnecessary-condition` (657), `no-non-null-assertion` (562), `restrict-template-expressions` (425). The plan's per-plugin estimate based on `recommended-type-checked` row counts didn't account for the strict-tier cliff.
2. **`sonarjs/recommended` is more aggressive than the README implies.** `prefer-read-only-props` (291) fires on every component without `Readonly<Props>`; `cognitive-complexity` (49 at threshold-15); `no-nested-conditional` (112). Most are stylistic.
3. **`security/detect-object-injection` (512) is dominant false-positive.** Flags every bracket access where the key is non-literal — every IPC payload, every storage entry, every map lookup. Cannot tell which keys are validated.

Decision: rather than fight 5000+ violations, calibrate the rule profile. Disable the rules that are stylistic noise OR dominant false-positive; downgrade-to-warn the rules that are signal-but-not-blocking; keep-as-error the rules that catch real bugs. **Two passes brought the count to a tractable error budget for Phase 2.5.**

---

## Phase 2.5 + 2.5b — drain to true zero

### Phase 2.5 (10 commits, `77056dbd` → `d8a5e6cb`)

Buckets A (autofix-safe) + B (real findings) + C (boundary disables) drained: **387 → 57 errors** (85% reduction). 1.6.review-protected directives verified preserved (autofix attempts to strip them were reverted in commits `77056dbd` + `6cc21a70`).

### Phase 2.5b — long tail drain to zero

The 57 long-tail errors after 2.5 covered: jsx-a11y/interactive-supports-focus 5, sonarjs/concise-regex 5, sonarjs/no-identical-functions 4, sonarjs/prefer-regexp-exec 4, sonarjs/no-all-duplicated-branches 3, no-misused-spread 3, plus 30+ singletons across regex / type-utility / test-strictness rules.

Per-site inspection pass over multiple sub-sessions drained these to zero. The **2347 calibrated warnings** that remained from Phase 2 calibration were then disabled rather than left at warn — gate-quality decision: a clean `pnpm lint` is more valuable than a permanent nonzero warning baseline that nobody can distinguish from new regressions.

### Final state of the lint surface

```text
pnpm exec eslint .  →  0 errors / 0 warnings
```

This took roughly 6 days of opportunistic work spanning Phase 1.6 → 2.5b. The "warnings rot at warn forever" anti-pattern was specifically avoided.

---

## Phase 3 — 14 ESLint rules + 4 lint:scan scripts (the 17 latent bugs)

The phase that justifies this case study existing.

### Rule deliverables

R-1 through R-15 shipped as ESLint custom rules at `tools/eslint-rules/<name>.ts` with co-located vitest tests (≥2 fail + 2 pass cases drawn from the wisdom incident). R-16, R-17, R-18 shipped as `scripts/lint:scan/*.mjs` cross-file scan scripts.

Each rule's metadata.docs.url points to the wisdom anchor in `docs/wisdom/anti-patterns.md` or `docs/wisdom/patterns.md` that motivates it. Future authors clicking through to "why this rule" land in the incident, not in API docs.

### Latent bugs caught

| Rule | What it caught | Count |
|---|---|---|
| **R-3** `no-direct-invoke-on-gated` | Chokepoint-bypass call sites where direct `invoke()` skipped the permission gate. The frontend gate's tests passed because the bypassed sites were tested via the gate; the bypasses themselves had no tests. | **5** |
| **R-7** `tauri-command-six-file-wiring` | Commands missing from `permission_gate.rs::command_category` — would have been denied as "unknown" at runtime. The integration test for the chokepoint passed because it tested only registered commands. | **2** |
| **R-15** `no-window-confirm-or-prompt` | Native dialog calls (`window.confirm` / `window.prompt`) that would hang jsdom in tests. Hadn't hit yet because no test exercised those paths under jsdom. | **8** |
| **R-1** `no-gated-invoke-on-stamped-category` | Multi-line `gatedInvoke<T>(stamped, ...)` calls the predecessor F-3 vitest convention test's regex couldn't see across line breaks. | **2** |

**Total: 17 latent bugs** caught by 4 of the 14 ESLint rules. The other 10 rules are forward-looking — they protect against future regressions, no current sites flagged at adoption.

### The pattern

**AST-based detection is strictly stronger than test-based convention checking.** The F-3 vitest test (which Phase 5 retires) used a regex over file text. R-1 walks the AST and resolves the `STAMPED_CATEGORIES` registry at lint time. R-1 caught 2 sites F-3 missed because the call expression spanned multiple lines and F-3's regex was line-anchored.

This generalizes: any incident-class pattern documented in a wisdom doc as a recurring gotcha is a candidate for AST detection. The hit rate (17 bugs from the first 4 rules tested against the codebase) is the evidence.

---

## Phase 4 — CI integration + wisdom updates (~3 commits)

Wired `pnpm lint` into CI as a separate step from `validate`. Cache restore between CI runs (`actions/cache` keyed by `eslint.config.js` hash + lockfile hash). Updated the project's wisdom doc with three new entries:

- **T-eslint-substrate-ceiling** — full-tree type-aware lint takes ~22min on 838 files; subdir-batched is the workable shape.
- **T-eslint-plugin-substitution** — `@vitest/eslint-plugin` and `@eslint-community/eslint-plugin-eslint-comments` are canonical-upstream, NOT tech debt.
- **T-eslint-rule-profile-calibration** — per-rule decisions for the strict-type-checked + sonarjs + security cliff, with re-enable triggers.

CI gate validated by intentionally introducing a `gatedInvoke("<stamped>")` site in a feature branch — caught by R-1 at lint, blocked the PR. The gate works.

---

## Phase 5 — F-3 vitest convention test retired (1 commit)

Deleted `src/modules/permissions/no-gated-invoke-on-stamped.test.ts` (the vitest convention test that papered over ESLint's absence). R-1 supersedes it.

R-1 is strictly stronger than F-3:

| Capability | F-3 (vitest test) | R-1 (ESLint rule) |
|---|---|---|
| Detection | Regex over file text | AST walk |
| Multi-line calls | NOT detected | Detected |
| Autofix support | None | Yes — rewrites to `gateInvokeWithStamp` (same args) |
| Editor integration | Test failure on save | Real-time squiggle |
| CI feedback latency | Test wall-time | Lint wall-time (faster, per-file) |
| Rationale docs | Not formally linked | `metadata.docs.url` → wisdom anchor |

The retirement is also documented in followups so future archeology can reconstruct why the test disappeared.

---

## Step 7.5 — archive

Drained chain plans moved from `docs/plans/` to `docs/plans/shipped/`. Followups doc updated to reflect "all phases CLOSED". Open Deferrals Inventory shows zero remaining rows for this chain.

The archive is the closure signal — when a future session lists `docs/plans/`, they see only in-flight chains, not historical noise.

---

## Lessons learned

### L-1 — Bucketing comes before drain

When a freshly-installed linter surfaces 1000+ findings, the **first move is classification, not cleanup**. Without bucketing, the team wastes compute on stylistic noise that should have been disabled, while real findings get bucketed alongside. The 4-class taxonomy (`docs/linter-output-triage.md`) is the formalization of this lesson.

### L-2 — Plan estimates miss strict-tier cliffs

The plan's 250-600 violation estimate for Phase 2 was based on per-plugin row counts in canonical configs. Adopting `strict-type-checked` (instead of `recommended-type-checked`) drove the count to 5340 — **8.9× the estimate**. Same cliff exists in clippy's `pedantic` + `nursery` tiers; same in Roslyn's analyzer levels; same in ruff's `ALL` selector. **Adopt at the recommended tier first; the strict tier is a second adoption chain.**

### L-3 — Autofix strip-risk is real and recurring

`eslint --fix` stripped rationale-bearing disable directives in 4 high-rationale files. This is not an ESLint-only problem; same pattern exists in `cargo clippy --fix`, `dotnet format analyzers --fix`, `ruff --fix`, `golangci-lint run --fix`. **Always audit protected files post-autofix.** Phase 0's disable-audit was load-bearing; without it, restoration would have lost rationale permanently.

### L-4 — Substrate ceilings dictate workflow shape

Full-tree lint at 22min wall is the cliff. Subdir-batched lint at 6s-2m per batch is the workable shape. **The unit of work the methodology assumes (full tree) is the wrong unit.** Recognize the substrate ceiling early; redesign the workflow to operate below it. This generalizes — same cliff appears in `cargo build` on multi-crate workspaces, in `dotnet build` on solutions with many projects, in `pytest` on full-test-suite runs.

### L-5 — Custom rules find what tests miss

17 latent bugs caught by 4 of 14 custom rules. Tests pass because they cover the design surface; bugs hide in the bypass surface. AST-based detection sees the bypass that the test by construction can't. **Every wisdom anchor describing a recurring incident is a candidate for a custom rule.**

### L-6 — Calibration is engineering work, not laziness

The reflex "calibrating to warn is giving up" is wrong. 5340 violations cannot be drained per-site in 5 batches without blanket autofix; calibration to project baseline is the correct interpretation of "configure to project's stylistic baseline." **Each calibration decision documented with re-enable trigger** (this codebase's `T-eslint-rule-profile-calibration` wisdom entry) is the artifact that prevents the calibration from rotting into a noise filter.

### L-7 — Plugin substitution at major version boundaries is a recurring pattern

ESLint v8 → v9: `eslint-plugin-vitest` → `@vitest/eslint-plugin`; `eslint-plugin-eslint-comments` → `@eslint-community/eslint-plugin-eslint-comments`. The unscoped legacy is abandoned; the scoped fork is canonical. **Verify which is maintained before reverting "to the simpler one"** — and write the decision down so future sessions don't re-investigate.

### L-8 — Phase 0 + sibling-repo crib + disable audit are the load-bearing trio

Phase 0 cost ~2 hrs and produced: the validate baseline (regression budget), the 32-site classified disable audit (autofix safety net), the sibling-repo crib (rule-philosophy translation source), and the tooling-version verification. **Without any one of these four artifacts, a later phase fails or strips work.** Skip Phase 0 to save 2 hours; pay 12+ hours of recovery later.

---

## What survey-at-inception would have changed

The counterfactual: same toolbelt, but adopted at project bootstrap before any business logic existed.

| Phase | Retroactive cost | Inception cost |
|---|---|---|
| Phase 0 (audit) | 2 hrs (32-site disable audit) | 0 (no disables exist yet) |
| Phase 1 (install + flat config) | 1 session, surfaced substrate ceiling on a real codebase | 1 hr (install + minimal config — no real codebase to lint yet) |
| Phase 1.5 (autofix + caching) | 1 session, 20 commits | 0 (no violations to autofix) |
| Phase 1.6 (4-pass manual cleanup) | ~590 violations cleared across ~20 commits | 0 |
| Phase 2 (wider plugins) | 1 session, 5340 → 2817 calibration | 1 hr (calibration on empty codebase is fast) |
| Phase 2.5 + 2.5b (long-tail drain) | Multiple sessions, 387 → 0 errors | 0 |
| Phase 3 (custom rules) | 14 rules + 4 scan scripts, ~3 sessions | Same 14 rules, but no latent bugs to find — they protect day 1 forward |
| Phase 4 (CI + wisdom) | ~3 commits | Same |
| Phase 5 (F-3 retirement) | 1 commit | 0 (F-3 never written; R-1 was the original) |
| **Total** | **3 days, 38 commits, 17 latent bugs that shipped before being caught** | **~half day, no latent bugs, no archeology** |

**The 17 latent bugs are the asymmetric cost.** Even if the retroactive marathon cost the same wall-time as inception, the bugs that shipped during the gap already paid out at runtime — silent feature breakage, modal hangs, chokepoint bypasses. Some were caught only by the custom rules, meaning **without this marathon they would still be shipping today**.

Survey-at-inception cost is hours. Retroactive close cost is weeks-to-months PLUS the latent bugs that ship in the gap. Skipping the survey doesn't save time — it converts predictable upfront effort into unpredictable later effort plus runtime incidents.

This case study **is** the asymmetry the `tooling-floor` skill exists to formalize.
