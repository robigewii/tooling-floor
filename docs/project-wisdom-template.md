# &lt;Project Name&gt; — Tooling Wisdom

<!-- Copy this template into your project's docs/wisdom/ (or equivalent), rename
     to e.g. `project-tooling-survey.md`, and grow over time. The bullet-form
     placeholders are seed shape — replace with your project's reality. -->

## 1. Purpose

This doc captures **tooling-related learnings specific to this project** — the inventory of which canonical tools are wired, the calibration decisions per tool, the incidents that motivated custom rules, and the anti-patterns this team has hit. It is a living document; it grows when a tool is adopted, when a rule is calibrated, when an incident teaches a lesson.

The companion-skill methodology lives at `tooling-floor/SKILL.md` (the 4-tier framework + toolbelt matrix); this doc is the project-local manifestation.

---

## 2. Tech stack snapshot

<!-- Inventory the languages, frameworks, build systems, deployment surfaces.
     Update when the stack changes — and re-run the survey when you do. -->

- **Languages:** <!-- e.g. TypeScript, Rust, Python, T-SQL -->
- **Frameworks:** <!-- e.g. React 18, Tauri 2, FastAPI -->
- **Build systems:** <!-- e.g. pnpm + Vite, cargo + cargo-workspaces, uv -->
- **Test runners:** <!-- e.g. vitest, cargo-nextest, pytest -->
- **CI:** <!-- e.g. GitHub Actions, GitLab CI -->
- **Deployment surface:** <!-- e.g. desktop app via Tauri, container to ECS -->

Last surveyed: `<!-- YYYY-MM-DD -->` by `<!-- name / agent -->`.

---

## 3. Toolbelt status

<!-- For each canonical tool from the SKILL.md matrix that applies to this
     stack, mark WIRED / PARTIAL / MISSING. Update on each adoption. -->

| Concern | Tool | Status | Notes |
|---|---|---|---|
| <!-- Lint (TS) --> | <!-- ESLint v9 flat config --> | <!-- WIRED 2026-04-30 --> | <!-- 14 custom rules + calibrated rule profile --> |
| <!-- Type-check --> | <!-- tsc --noEmit --> | <!-- WIRED day 1 --> | <!-- strict: true --> |
| <!-- Format --> | <!-- (none) --> | <!-- MISSING --> | <!-- Decided no-Prettier; relying on ESLint stylistic --> |
| <!-- Vuln scan --> | <!-- pnpm audit --> | <!-- PARTIAL --> | <!-- runs in CI but currently continue-on-error --> |
| <!-- Secret scan --> | <!-- gitleaks --> | <!-- MISSING --> | <!-- Tier-1 CRITICAL gap; scheduled v0.6.x --> |
| <!-- ... --> | <!-- ... --> | <!-- ... --> | <!-- ... --> |

Reference back to the `SKILL.md` matrix for canonical-tool defaults per stack. Add rows for stack-specific concerns the matrix doesn't cover.

---

## 4. Adoption history

<!-- Chronological list. One bullet per tool adoption. Capture date, baseline
     finding count, calibrated final state. This is the audit trail for
     "when did we get this?" + "what did it cost?" -->

- `<!-- 2026-04-30 -->` — `<!-- ESLint v9 + 11 plugins --> adopted. Baseline: <!-- 1062 problems (904 errors, 158 warnings) -->. After Phase 1.5 autofix + Phase 1.6 manual cleanup: <!-- 0 errors, 2148 warnings calibrated to ongoing-debt baseline -->.`
- `<!-- 2026-05-15 -->` — `<!-- knip --> adopted. Baseline: <!-- 47 unused exports, 12 unused files -->. Drained over <!-- 2 sessions -->; final: <!-- 0 unused -->.`
- <!-- add a row each time a tool is adopted -->

---

## 5. Calibration decisions

<!-- Per-tool list of "rule X disabled because <reason>" / "rule Y warn-not-error
     because <reason>". Each calibration is a documented engineering decision.
     A future maintainer reading "rule disabled" should learn WHY without
     digging through commit history. -->

### `<!-- ESLint -->`

- `<!-- @typescript-eslint/no-non-null-assertion -->` — disabled. <!-- Codebase has widespread defensive type-flow assertions at IPC + parser + storage boundaries; a per-site drain is in scope but not gate-blocking. Re-enable trigger: when boundary types are fully narrowed (currently estimated v0.8.x). -->
- `<!-- security/detect-object-injection -->` — disabled. <!-- Dominant false-positive on validated bracket access; the rule cannot tell which keys are runtime-validated. Per-incident exception: re-enable in security-critical files via per-file override. -->
- `<!-- jsx-a11y/click-events-have-key-events -->` — warn-not-error. <!-- Real signal but invasive; drain is scheduled per-pane. -->

### `<!-- clippy -->`

- `<!-- clippy::module_name_repetitions -->` — disabled. <!-- Stylistic-only; collides with our module-per-feature naming. -->
- `<!-- clippy::missing_errors_doc -->` — warn-not-error. <!-- Aspirational; drain on file-touch. -->

<!-- Add a section per tool with calibration entries -->

---

## 6. Open deferrals inventory

<!-- The pick-list a future session reads to choose the next drain pass. Each
     row is an open work item across the chain. Mirror the case-study pattern:
     ID + scope + entry condition + spec source. Update on close. -->

| ID | Scope | Entry condition | Spec source | Status |
|---|---|---|---|---|
| `<!-- eslint.1.6.A -->` | <!-- Drain `no-floating-promises` (54 sites) via `void`-prefix or `.catch(...)` --> | <!-- Phase 1.5 autofix complete --> | <!-- docs/plans/<plan>.md §6 --> | <!-- OPEN --> |
| `<!-- eslint.2.5b -->` | <!-- 57 long-tail errors after Phase 2.5; mixed regex/type-utility/test-strictness rules --> | <!-- Phase 3 not blocked --> | <!-- 2026-04-30-eslint-adoption-followups.md row 2.5b --> | <!-- OPEN --> |
| `<!-- knip.1 -->` | <!-- Drain `unused exports` (47 sites) --> | <!-- knip wired and baseline measured --> | <!-- knip adoption plan --> | <!-- CLOSED 2026-05-17 commit abc1234 --> |

After closing a row, **do NOT delete it** — change status to `CLOSED <date> <commit-sha>`. The trail of closures is the chain's drain history.

---

## 7. Custom rules authored

<!-- Per-rule entry: name, motivating incident, AST shape, severity, when it
     was last modified. The "motivating incident" column is load-bearing — it's
     why the rule exists. Without it, future maintainers will disable the rule
     to hit a clean lint and lose the protection. -->

| Rule name | Linter | Motivating incident | Severity | Authored | Hits since |
|---|---|---|---|---|---|
| `<!-- no-gated-invoke-on-stamped-category -->` | <!-- ESLint --> | <!-- 2026-04-30: 111 silent-breakage gatedInvoke→stamped call sites across 40 files --> | <!-- error --> | <!-- 2026-04-30 --> | <!-- 0 (regressions caught at lint) --> |
| `<!-- no-window-keydown-listener -->` | <!-- ESLint --> | <!-- A30: Ctrl+Shift+G chord collision via side-channel keydown bypass --> | <!-- error --> | <!-- 2026-04-30 --> | <!-- 8 caught --> |
| <!-- ... --> | <!-- ... --> | <!-- ... --> | <!-- ... --> | <!-- ... --> | <!-- ... --> |

Each rule's source: `tools/<linter>-rules/<rule-name>.<ext>`. Each rule has a co-located test that asserts ≥2 fail cases + 2 pass cases drawn from the motivating incident.

---

## 8. Wisdom anchors

<!-- For each incident where tooling caught (or would-have-caught) a class of
     bug. The pattern is: "incident X happened on date Y; rule Z would have
     caught it; we authored rule Z' as a custom rule on date Y'." This is the
     narrative thread that explains the custom rules' existence. -->

### W-1 — `<!-- gatedInvoke→stamped silent breakage -->`

- **Incident:** <!-- 2026-04-30. ~111 call sites across 40 files used `gatedInvoke("<stamped>", ...)` instead of `gateInvokeWithStamp`. TypeScript could not catch it (identical signatures). The bug surface was the runtime `.catch(console.error)` swallow; config writes and layout persistence silently dead. -->
- **Class of bug:** <!-- Silent-breakage where two functions share a signature but require different runtime gating. -->
- **Rule that catches:** <!-- ESLint custom rule R-1 `no-gated-invoke-on-stamped-category`. AST: `CallExpression` where callee is `gatedInvoke` and first arg is a literal in the stamped-categories registry. -->
- **Authored:** <!-- 2026-04-30 (replaced a vitest convention test that used regex-scan). -->

<!-- Add an anchor each time a tooling-caught (or tooling-could-have-caught)
     incident happens. Anchors with no corresponding rule are candidates for
     custom-rule authoring (see §7). -->

---

## 9. Tooling-related anti-patterns we've hit

<!-- Project-specific anti-patterns the team has observed. Mirror the format
     of the SKILL.md anti-pattern tables. Each row is concrete: the anti-
     pattern, why it bit, the corrective behavior. -->

| Anti-pattern | Why it bit us | Right move |
|---|---|---|
| <!-- Running blanket full-tree `pnpm lint:fix` --> | <!-- Stripped rationale-bearing eslint-disable directives across 4 files; required a 1.6.review pass to restore --> | <!-- Per-subdir batched autofix only; verify protected-file list afterward --> |
| <!-- Authoring a custom rule and immediately calibrating to `warn` --> | <!-- Custom rules exist because of incidents; calibrating to warn means the next regression hides in the noise --> | <!-- Ship custom rules at error from day 1; per-site disable with rationale only --> |
| <!-- ... --> | <!-- ... --> | <!-- ... --> |

---

## 10. Codified links

<!-- Links to plans, ADRs, post-mortems, CI workflows, and any other artifacts
     that this doc references or cross-references. Keep this list current —
     stale links rot and cost the team trust. -->

- Adoption plans: `<!-- docs/plans/shipped/2026-04-30-eslint-adoption.md, ... -->`
- Followups + handoff docs: `<!-- docs/plans/shipped/2026-04-30-eslint-adoption-followups.md, ... -->`
- ADRs: `<!-- docs/adr/0007-eslint-flat-config.md, ... -->`
- CI workflow: `<!-- .github/workflows/lint.yml, .github/workflows/validate.yml -->`
- Linter configs: `<!-- eslint.config.js, Cargo.toml [lints.clippy], pyproject.toml [tool.ruff] -->`
- Custom rules: `<!-- tools/eslint-rules/, tools/dylint/, ... -->`
- Companion skill methodology: `tooling-floor/SKILL.md` + `tooling-floor/docs/linter-output-triage.md`
- Founding case study: `tooling-floor/docs/case-studies/2026-04-30-eslint-marathon.md`

---

<!-- End of template. To grow this doc:
     1. Update §3 toolbelt status when a tool is adopted/calibrated.
     2. Append §4 adoption history rows.
     3. Update §5 calibration decisions whenever a rule is disabled / warn'd / promoted.
     4. Update §6 open deferrals inventory on every drain session.
     5. Append §7 custom rules + §8 wisdom anchors when an incident → rule path closes.
     6. Append §9 anti-patterns when the team learns one the hard way.
     7. Keep §10 codified links current.
-->
