# Tooling Floor

A skill for **Claude Code** that surfaces the tooling gaps in your project — before they become 38-commit cleanup chains.

> Survey-at-inception cost is hours. Retroactive close cost is weeks-to-months. Skipping the survey doesn't save time — it converts predictable upfront effort into unpredictable later effort plus the latent bugs that ship in the gap.

This skill formalizes that asymmetry into a procedure. Two entry-paths (inception + retroactive) sharing a common toolbelt matrix and a 4-tier prioritization framework.

---

## Quick install

**Via npm (recommended):**

```bash
npx tooling-floor install
# → copies skill into ~/.claude/skills/tooling-floor/
```

**Manual:**

```bash
git clone https://github.com/robigewii/tooling-floor ~/.claude/skills/tooling-floor
```

**Invoke:**

```text
/tooling-floor
```

Or via the Skill tool in Claude Code.

---

## What this skill does

When you invoke it, the skill walks the project through:

1. **Tech stack inventory** — every language, runtime, framework, build system
2. **Toolbelt mapping** — for each tech, mark canonical tools as ✅ WIRED / 🟡 PARTIAL / ❌ MISSING
3. **4-tier prioritization** — CRITICAL (security) / HIGH (incident-class) / MEDIUM (QoL) / LOWER (heavy)
4. **Sequencing** — for retroactive: by risk × retro-fit cost; for inception: CRITICAL day 1
5. **Concrete deliverables** — CI workflow steps, calibrated configs, sequenced backlog
6. **Hand-off** — each adopted tool becomes its own multi-version drain chain

**The output is a single survey document** capturing state + sequenced plan + measurement counts. From that document, the user authorizes the first adoption chain.

---

## When to use

```dot
digraph when {
    "Project state?" [shape=diamond];
    "Acute pain signal?" [shape=diamond];
    "Run inception path" [shape=box];
    "Run retroactive path" [shape=box];
    "No survey needed" [shape=box];
    "Re-survey (limited scope)" [shape=box];

    "Project state?" -> "Run inception path" [label="brand new (no business logic yet)"];
    "Project state?" -> "Run inception path" [label="adding new tech to existing stack"];
    "Project state?" -> "Run retroactive path" [label="inheriting a codebase"];
    "Project state?" -> "Run retroactive path" [label="existing project, never surveyed"];
    "Project state?" -> "Acute pain signal?" [label="existing project, partially surveyed"];

    "Acute pain signal?" -> "Run retroactive path" [label="3+ 'should-have-had-X' moments"];
    "Acute pain signal?" -> "Re-survey (limited scope)" [label="stack changed OR tooling-ecosystem shift"];
    "Acute pain signal?" -> "Re-survey (limited scope)" [label="12+ months since last survey"];
    "Acute pain signal?" -> "No survey needed" [label="none of the above"];
}
```

**Auto-fire triggers** (worth saving as a Claude Code memory entry):

- User says "starting a new project" or similar
- User mentions adding a new language/tech to an existing stack
- User mentions inheriting a codebase
- User says "we should have had X earlier" for the third time in a session
- 12+ months since last survey and routine hygiene window opens

---

## Two paths — shared bones, different procedures

### Shared bones

#### 4-tier prioritization (load-bearing)

Every MISSING tool gets classified:

| Tier | Definition | Gating action |
|---|---|---|
| **CRITICAL** | Security supply chain + secret leakage + license compliance + workflow lint | Wire BEFORE first business-logic commit (inception) OR adopt FIRST regardless of cost (retroactive). CI gate, not informational. |
| **HIGH** | Existing-incident-class shapers; calibrated lint adoption; orphan-export detection | Plan as next 1-2 versions. Each is its own multi-version chain. |
| **MEDIUM** | Quality-of-life — faster CI, cleaner diffs, surfaced complexity | Backlog with explicit triggers. |
| **LOWER** | Heavy investment — E2E, fuzzing, runtime a11y, mutation testing | Roadmap; trigger when value-vs-investment crosses. |

**Anti-pattern: collapsing tiers.** CRITICAL is non-negotiable; HIGH is scheduled. Don't conflate them — that's how CRITICAL slips when HIGH does.

#### Tech-stack toolbelt matrix

For each language/tech in scope, the canonical tools by concern. This matrix grows over time as community PRs add stack rows.

##### TypeScript / JavaScript / Node

| Concern | Canonical tool | Notes |
|---|---|---|
| Lint | **ESLint v9** flat config | Plan rule profile via `linter-output-triage.md`. Calibrate from day 1; don't ship at strictest tier. |
| Type-check | **`tsc --noEmit`** with `strict: true` | Non-negotiable. Separate CI step from lint. |
| Format | **Prettier** (optional) | If used, lock config + ESLint integration up front. |
| Test | **vitest** (Vite) / **jest** (CRA-era) | Vitest handles ESM cleanly. |
| DOM testing | **@testing-library/react** + **jest-dom** | Pair the lint plugins. |
| Unused exports/files/deps | **knip** | Cross-file analysis ESLint can't do. |
| Bundle analysis | **rollup-plugin-visualizer** / **webpack-bundle-analyzer** | Wire when build emits chunk-size warnings. |
| Property tests | **fast-check** | For parsers, canonicalizers, security boundaries. |
| Vuln scan | **npm/pnpm audit** | Wire as gating, not `continue-on-error`. |

##### Rust

| Concern | Canonical tool | Notes |
|---|---|---|
| Format | **rustfmt** (`cargo fmt --check`) | Non-negotiable. CI gate. |
| Lint | **clippy** with `[lints.clippy]` in `Cargo.toml` | Start `recommended -D warnings`; calibrate `pedantic` + `nursery` per-rule. |
| Test runner | **cargo-nextest** | Faster than `cargo test`, better failure output. |
| Coverage | **cargo-llvm-cov** / **tarpaulin** | Per-module budget. |
| Security advisories | **cargo-audit** | RustSec database. CI gate. |
| License + supply-chain | **cargo-deny** | License allowlist + duplicate-crate blocking + RustSec. |
| Unused deps | **cargo-machete** | One run cleans 5-10 unused deps in most repos. |
| Property tests | **proptest** / **arbtest** | For canonicalization + parser invariants. |
| Mutation testing | **cargo-mutants** | When coverage alone isn't enough. |
| Fuzzing | **cargo-fuzz** | Coverage-guided fuzzing for security boundaries. |

##### C# / .NET

| Concern | Canonical tool | Notes |
|---|---|---|
| Lint | **Roslyn analyzers** (built-in via `<AnalysisLevel>` + `.editorconfig`) + **StyleCop.Analyzers** + **SonarAnalyzer.CSharp** | Calibrate `<TreatWarningsAsErrors>` carefully — start permissive, tighten over time. |
| Format | **`dotnet format`** | Wire as `--verify-no-changes` in CI. |
| Test | **xUnit** / **NUnit** / **MSTest** + **FluentAssertions** | Coverlet for coverage. |
| Mutation testing | **Stryker.NET** | When coverage misses mutated branches. |
| Vuln scan | **`dotnet list package --vulnerable --include-transitive`** | Built-in; wire in CI fail-on-high. |
| Other | **Roslynator**, **dotnet-outdated**, **NuGet Audit** (NU1903 etc.) | Roslynator adds ~500 high-quality refactorings; dotnet-outdated for dep updates. |

##### Python

| Concern | Canonical tool | Notes |
|---|---|---|
| Lint | **ruff** | Replaces flake8 + isort + pylint subset. Fast. |
| Format | **`ruff format`** | Replaces black; same opinionated style. |
| Type-check | **mypy** strict / **pyright** | Pyright is faster + has language server; mypy has more aggressive strict mode. |
| Test | **pytest** + **pytest-cov** | `--cov-fail-under=80` for budget. |
| Property tests | **hypothesis** | For parser, serialization, invariant checks. |
| Mutation testing | **mutmut** | When coverage isn't enough. |
| Security | **bandit** + **pip-audit** | Bandit catches insecure patterns; pip-audit catches CVEs. |
| Deps | **uv** / **poetry** | Modern Python deps; uv is fastest. |
| Test matrix | **nox** / **tox** | Across Python versions / extras. |

##### Java / Kotlin

| Concern | Canonical tool | Notes |
|---|---|---|
| Lint | **SpotBugs** + **SonarLint** + **Checkstyle** (Java) / **Detekt** (Kotlin) | Detekt is Kotlin-native and faster. |
| Format | **google-java-format** / **ktlint** | Pre-commit hook recommended. |
| Test | **JUnit 5** + **AssertJ** + **Mockito** | JaCoCo for coverage. |
| Mutation testing | **pitest** | Industry standard for Java mutation. |
| Security | **OWASP dependency-check** + **Snyk** + **Dependabot** | Multiple layers. |
| Architecture | **ArchUnit** | Architectural rules as tests. |

##### Go

| Concern | Canonical tool | Notes |
|---|---|---|
| Lint | **golangci-lint** | Umbrella that wraps 50+ linters; configure rule profile per `linter-output-triage.md`. |
| Format | **`gofmt`** / **`goimports`** | `goimports` adds import grouping on top of gofmt. |
| Test | **`go test`** + **gotestsum** | gotestsum for nicer output. |
| Security | **govulncheck** | Built-in by Go team. |
| Other | **dep-tree**, **golang.org/x/exp/cmd/depscheck** | For dep-graph analysis. |

##### SQL — T-SQL specific

| Concern | Canonical tool | Notes |
|---|---|---|
| Lint | **tsqllint** + **SQLFluff** (tsql dialect) | tsqllint is T-SQL-native; SQLFluff broader but handles T-SQL well. |
| Format | **sql-formatter** / **Prettier plugin** | Style consistency. |
| Test | **tSQLt** (in-DB unit tests) | The standard for stored-proc unit testing. |
| Schema validation | **SqlPackage** / **SSDT** | Microsoft-native schema diff + deployment. |
| Migration | **Flyway** / **Liquibase** | Cross-vendor; works for T-SQL. |
| Security | **CodeQL SQL injection rules** | When repo is on GitHub. |

##### SQL — generic / PostgreSQL

| Concern | Canonical tool | Notes |
|---|---|---|
| Lint | **SQLFluff** (most universal) | Handles 10+ dialects. |
| Format | **sql-formatter** / **pg_format** (PG-specific) | — |
| Test | **pgTAP** (PostgreSQL) / **dbt** test harness | dbt is broader than just PG. |
| Migration | **Atlas** / **Sqitch** / **Flyway** / **Liquibase** | Atlas is modern + has schema-as-code; Sqitch is procedural. |
| Security | **pgaudit** (PG runtime audit) | Catches real-time data access. |

##### CSS / SCSS

| Concern | Canonical tool | Notes |
|---|---|---|
| Lint | **stylelint** | The standard. |
| Format | **Prettier** | Has CSS support built-in. |
| Other | **postcss-preset-env** | For modern-CSS feature detection. |
| Tailwind-specific | Class-name validators (Tailwind LSP) | If Tailwind in use. |

##### Docker / containers

| Concern | Canonical tool | Notes |
|---|---|---|
| Lint | **hadolint** | The Dockerfile linter. |
| Test | **container-structure-test** (Google) | Validates image contents post-build. |
| Image scan | **trivy** + **dockle** + **docker scout** | Trivy is multi-target (also covers IaC, OS packages). |
| Other | **dive** (image analysis), **buildkit** with secrets-mode | dive shows layer-by-layer growth. |

##### Shell

| Concern | Canonical tool | Notes |
|---|---|---|
| Lint | **shellcheck** | The standard. |
| Format | **shfmt** | Pairs with shellcheck. |
| Test | **bats-core** | Bash-native testing framework. |
| Style | **bashate** | OpenStack-flavored bash style. |

##### Tauri / Electron / native-bridge frameworks

| Concern | Canonical tool | Notes |
|---|---|---|
| Capability schema | Auto-generated by framework | Verify schemas check in CI. |
| E2E under real WebView2 | **Playwright** + **tauri-driver** (Tauri) / **Spectron** (Electron) | The bridge has its own bug surface — unit tests don't catch it. |
| Permission gate verification | Custom ESLint rule (cross-file) + integration test | Verifies frontend command list matches backend handlers. |

##### Cross-cutting (any project)

| Concern | Canonical tool | Notes |
|---|---|---|
| Cross-ecosystem vuln scan | **OSV-Scanner** (Google) | One tool: npm + cargo + go + maven + pip + nuget + ... |
| Secret scanning | **gitleaks** | Pre-commit hook + CI. Even one accidental key commit is a re-rotate event. |
| Semantic security | **CodeQL** (free for public/OSS via GitHub) / **semgrep** | Pattern-based rules across languages. Custom rules cross-language. |
| GitHub Actions lint | **actionlint** | Workflow files drift; bugs there break CI. ~15 min to add. |
| Spelling | **typos** (Rust, fast) / **codespell** | Catches `recieve`/`lentgh` in identifiers, comments, docs. Low cost, real bugs. |
| Markdown structure | **markdownlint-cli2** | Especially valuable when docs are load-bearing. |
| Dep updates | **Renovate** / **Dependabot** | Without it, drift accumulates. |
| LOC + complexity | **lizard** (language-agnostic) / **scc** | Cross-stack complexity surfacing. |
| Pre-commit framework | **pre-commit** (Python, ubiquitous) / **lefthook** (Go, faster) | Orchestrates per-language hooks consistently. |

##### When the matrix doesn't list your stack

Add a row via PR (see `CONTRIBUTING.md`). The matrix grows with the community. Use the existing rows as templates.

---

## Inception path

For fresh projects or new-tech-being-added-to-existing-stack, where you can wire CRITICAL gates BEFORE any business logic exists.

### Procedure

1. **Inventory tech stack** — every language, framework, build system, deployment surface
2. **Map to toolbelt matrix** — mark each row WIRED ✅ / PARTIAL 🟡 / MISSING ❌
3. **Classify MISSING** by 4-tier prioritization
4. **Wire CRITICAL day 1** — no exceptions; CI gate from first commit
5. **Plan HIGH as v0.x phases** — each is its own multi-version chain
6. **Backlog MEDIUM + LOWER with explicit triggers** ("when team size > 5", "when CI test wall-time > 10 min", "when first regression in module X")
7. **Re-run on stack changes**

### Day-1 CRITICAL checklist (apply to ANY tech stack)

- [ ] CI wired (every push + every PR)
- [ ] Format check in CI (rustfmt / prettier / ruff format / gofmt / dotnet format)
- [ ] Lint in CI with calibrated rule profile
- [ ] Type-check in CI (tsc strict / mypy strict / pyright)
- [ ] Test runner wired with at least one unit test (proves the harness)
- [ ] Cross-ecosystem vulnerability scan (OSV-Scanner) in CI
- [ ] Secret scanning (gitleaks) as pre-commit + CI
- [ ] Per-language audit tool (cargo-audit / npm audit / pip-audit / govulncheck / dotnet list --vulnerable) in CI fail-on-high
- [ ] Per-language license-policy enforcement (cargo-deny / license-checker)
- [ ] Dependency-update bot (Renovate or Dependabot)
- [ ] Workflow lint (actionlint) in CI
- [ ] Spelling check (typos) in CI
- [ ] README + LICENSE + .gitignore + .editorconfig + CONTRIBUTING

For native-bridge frameworks (Tauri, Electron, etc.) ALSO:

- [ ] Capability/permission schema validation in CI
- [ ] At least one integration test covering the bridge boundary
- [ ] E2E harness scaffolded (even if no tests yet — the harness existing means tests get written when bugs surface)

### Inception output deliverables

- CI workflow file with all CRITICAL steps wired
- `docs/wisdom/project-tooling-survey.md` — copy `docs/project-wisdom-template.md` from this skill repo + adapt to the project's stack
- README section: "Tooling tier — CRITICAL items here gate merge; HIGH items shipping in v0.x"
- Backlog tickets for each HIGH/MEDIUM/LOWER item with explicit trigger conditions

---

## Retroactive path

For existing codebases where business logic has been shipping for months/years without the survey being run. **Procedure differs from inception in three load-bearing ways:**

1. You already have a baseline of violations — measurement comes before action.
2. Tool adoption itself becomes a multi-version chain (calibration matters).
3. Sequencing across tools matters — adopting all at once produces compounding calibration debt.

### Procedure

1. **Inventory tech stack** (same as inception).

2. **Map to toolbelt matrix** (same as inception).

3. **Measure first, no commits.** For each MISSING row, run the candidate tool against the existing codebase to count baseline findings:

   ```bash
   # Examples — adapt per tool
   eslint . --no-eslintrc --config <candidate>
   cargo audit
   gitleaks detect --no-git --report-format json
   actionlint
   typos
   ```

   Goal: **data, not action.**

4. **Bucket findings by tier with COUNTS.** A CRITICAL tool finding 3 issues is different from one finding 3000.

5. **Sequence by risk × retro-fit cost** — the retroactive sequencing matrix:

   | Slot | Tier × cost | Examples |
   |---|---|---|
   | 1st | CRITICAL × LOW retro-fit | gitleaks, actionlint, typos, OSV-Scanner |
   | 2nd | CRITICAL × MEDIUM | cargo-audit, cargo-deny, npm-audit-as-gate, dotnet-list-vulnerable-as-gate |
   | 3rd | CRITICAL × HIGH | CodeQL/semgrep custom rules, license-policy editing |
   | 4th | HIGH × HIGH (multi-version chain) | calibrated ESLint, calibrated `clippy::pedantic`, calibrated Roslyn analyzers, knip |
   | 5th | HIGH × MEDIUM | cargo-machete, prettier integration |
   | 6th | MEDIUM | cargo-nextest, markdownlint, bundle visualizer |
   | Roadmap | LOWER | Playwright E2E, fast-check + proptest, cargo-fuzz, mutation testing |

6. **Adopt one tool at a time.** Adopting in parallel produces compounding calibration debt.

7. **Per-tool adoption is a multi-version chain.** For each:
   - **Calibrate aggressively day 1** — install, measure, set noisy stylistic to off (with rationale), set signal-bearing to warn, set real findings to error. Goal: 0 errors before drain begins.
   - **Then drain over multiple sessions** using the per-tool drain methodology in `docs/linter-output-triage.md` — 4-class taxonomy: stylistic / signal-invasive / real findings / custom-rule.

8. **Don't try to drain to zero across the board.** Calibrated baselines are the steady state.

9. **Document everything in an open-deferrals inventory** — each adopted tool spawns its own row.

### Effort estimation (retroactive)

For each tool: count current findings × estimated minutes-per-fix (or per-disable).

- 5000 findings × 1 min = 80 hours of drain
- Therefore: calibrate first; don't drain everything

Honest sizing:

- CRITICAL × LOW (4 tools): 4-8 hours total
- Single HIGH-tier chain (e.g. ESLint adoption): 20-40 hours over 1-2 weeks
- Full retroactive close on a mid-size codebase: 1-3 months opportunistic OR 2-3 weeks focused

### Retroactive output deliverables

- Per-tool baseline count snapshot (commit OR doc — no fix yet)
- Sequencing plan: tools in order, with explicit triggers
- For each adopted tool: its own multi-version-execution chain ledger + calibrated config + open-deferrals row in inventory
- After each tool's drain settles: archive its plan

---

## Anti-patterns

### Universal (apply to both paths)

| Anti-pattern | Why wrong | Right move |
|---|---|---|
| "We'll add the security tooling once we ship v1." | "Once we ship" = "after the first incident." The CVE doesn't wait. | CRITICAL day 1. |
| Skipping the survey because "internal-only app" | Internal apps still have credentials, dependencies with CVEs, secrets in commits. | Run regardless of distribution shape. |
| Adopting tools piecemeal without the prioritization framework | Without the framework, MEDIUM gets done before CRITICAL. | Tier first, then add. |
| Wiring tools as `continue-on-error: true` without a plan to flip to gating | Informational gates that nobody acts on become permanently ignored. | Wire as gating from day 1, OR write the explicit "flip to gating by date X" plan. |
| Treating "we have a linter" as "we have lint hygiene" | Linter installed ≠ findings actionable. | Calibration + drain methodology. See `docs/linter-output-triage.md`. |
| Skipping survey on stack additions | One file becomes a service becomes critical. | Re-run for each added tech. |

### Retroactive-specific

| Anti-pattern | Right move |
|---|---|
| "Fix all warnings before adopting the tool" | Calibrate to actionable; drain over time. |
| "Adopt all 5 missing tools in parallel" | One at a time. Sequence per the matrix. |
| "Skip CRITICAL because retro-fit cost is high" | Adopt despite cost — security cost is asymmetric. Chunk if needed. |
| "Pretend the unsurveyed surface doesn't exist" | Survey early — even if you don't adopt yet, you know the gap shape. |
| "Survey once, never re-run" | Re-survey on stack change, ecosystem shift, or 12-month routine hygiene. |

---

## Integration with other skills

This skill produces inputs that other skills consume:

- **`multi-version-execution`** (or equivalent in your skill collection) — each adopted tool's drain is its own chain. The survey produces the chain inputs; MVE drives them to drain.
- **`writing-plans`** — for each HIGH-tier tool adoption, write the adoption plan first.
- **`inhuman-spec`** — for high-stakes adoptions (e.g. clippy::pedantic on a 100k-LOC Rust crate), run the full 17-dim pass on the plan.
- **`linter-output-triage`** (companion doc, ships with this skill at `docs/linter-output-triage.md`) — once a tool is adopted and surfaces N findings, this is the per-tool drain methodology. 4-class taxonomy: stylistic / signal-invasive / real findings / custom-rule.

If you don't have those companion skills, the methodology still works — substitute "your team's planning + execution discipline" anywhere they're referenced.

---

## Quick reference

```text
NEW PROJECT or NEW TECH:
  → inception path
  → toolbelt matrix → 4-tier classify
  → wire CRITICAL day 1 (CI gate)
  → plan HIGH as v0.x phases
  → backlog MEDIUM + LOWER with triggers

EXISTING PROJECT (never surveyed / inherited):
  → retroactive path
  → measure first, no commits
  → bucket findings with COUNTS
  → sequence by risk × retro-fit cost (see matrix)
  → adopt one tool at a time as multi-version chain
    → calibrate aggressively day 1
    → drain over sessions per linter-output-triage 4-class taxonomy
  → don't drain to zero — calibrated baseline is steady state
  → archive each closed chain
```

---

## Per-task verification (the gauntlet pattern)

Adopting the toolbelt is half the work; **invoking it at the smallest reasonable boundary** is the other half. Tools that only fire at chain-drain CI accumulate baseline drift — the project's "known pre-existing" pile grows until it requires its own dedicated drain chain.

This skill ships a portable reference implementation under [`templates/`](templates/). It's a Node ESM script (no build step, no deps beyond Node 18+) that:

- resolves changed files via `git diff` (working tree vs HEAD; `--scope=staged` for pre-commit; `--scope=all` for full-tree verify)
- routes them to relevant tools via a declarative routing table (TS workspaces → tsc + eslint; Rust workspaces → cargo check; workflow YAML → actionlint; all text → typos)
- runs in parallel with `--quiet` flags + per-tool timeouts (default 180s)
- skips not-installed tools with `⊘ tool (not installed)` (NOT a failure)
- emits one-line summaries per tool; full output only on failures
- writes structured JSON output via `--json` (schemaVersion=1)
- appends one JSON line per run to `.git/preflight-log` for telemetry

**Three surfaces, one primitive (build once, wire thrice):**

1. **multi-version-execution skill Step 4a** — auto-fires per task inside MVE chains. Closes the gap between "task feels done" and "task is actually mechanically clean."
2. **`/preflight` slash command (Claude Code) / manual `node scripts/preflight.mjs` invocation (other agents)** — manual mid-task check.
3. **`.pre-commit-config.yaml` `preflight` hook** — commit-time backstop. `--scope=staged` only.

**Server-side gate** (the bypass-proof safety net): `.github/workflows/preflight.yml` runs the gauntlet on every PR + every push to main. Cloud agents (Copilot Workspace, Claude Web, GitHub web edits) can't run local preflight; the PR gate catches their commits.

**The math:** defect-cost-vs-detection-latency curve — 1× during coding, 5× at review, 10× at integration, 100× in prod. Per-task verification beats chain-drain-only verification by ~6× even at small scales. Bloat anxiety is solved by `--quiet`: 10-task chain × 4 tools × 1 line each = ~40 lines, ~0.02% of context.

**Fix-loop discipline:** if preflight fails, address each finding in the same task (fresh context). Re-run. Cap: 3 iterations per task — after that, surface to user as "task T<N> needs triage." Same posture as MVE Step 8's auto-fix-loop cap; same infinite-loop risk.

**Adoption (one command):**

```bash
npx tooling-floor install --with-preflight
```

This copies `scripts/preflight.mjs`, `scripts/setup-preflight.mjs`, `scripts/preflight-stats.mjs`, `.github/workflows/preflight.yml`, the `.pre-commit-config.yaml` snippet, and `.vscode/settings.json` + `tasks.json` into your repo. Then customize the routing table at the top of `scripts/preflight.mjs` for your project's workspaces (the script's defaults match the most-common monorepo shape; you'll likely need 3-5 lines of edits).

Manual adoption (if you prefer):

1. Copy [`templates/preflight.mjs`](templates/preflight.mjs) to your repo's `scripts/preflight.mjs`; customize the routing table at the top.
2. Copy [`templates/setup-preflight.mjs`](templates/setup-preflight.mjs) to `scripts/setup-preflight.mjs`. Wire as `pnpm setup:preflight` (or equivalent).
3. Copy [`templates/preflight.yml`](templates/preflight.yml) to `.github/workflows/preflight.yml` for the PR gate.
4. Append the snippet from [`templates/pre-commit-snippet.yaml`](templates/pre-commit-snippet.yaml) to your `.pre-commit-config.yaml`.
5. Document in your `AGENTS.md` (or equivalent) a "Per-Task Tool Gauntlet" section pointing at the script.

Deep dive: [`docs/per-task-verification.md`](docs/per-task-verification.md).

---

## Codified

- Per-tool drain methodology: [`docs/linter-output-triage.md`](docs/linter-output-triage.md) — 4-class taxonomy, applies to ESLint / clippy / Roslyn analyzers / tsqllint / stylelint / hadolint / etc.
- Per-task verification methodology: [`docs/per-task-verification.md`](docs/per-task-verification.md) — math, three-surfaces architecture, calibration discipline, fix-loop cap rationale.
- Project wisdom template: [`docs/project-wisdom-template.md`](docs/project-wisdom-template.md) — copy into your project's `docs/wisdom/` and grow over time
- Founding case study: [`docs/case-studies/2026-04-30-eslint-marathon.md`](docs/case-studies/2026-04-30-eslint-marathon.md) — the 38-commit retroactive ESLint adoption that birthed this skill
- Per-task verification reference impls: [`templates/preflight.mjs`](templates/preflight.mjs) + [`templates/setup-preflight.mjs`](templates/setup-preflight.mjs) + [`templates/preflight-stats.mjs`](templates/preflight-stats.mjs) — portable Node ESM scripts; copy into your repo's `scripts/` (or use `npx tooling-floor install --with-preflight`).

## Contributing

Add a stack row, fix a typo, refine the methodology — see [`CONTRIBUTING.md`](CONTRIBUTING.md). Stack-row PRs use the issue template at [`.github/ISSUE_TEMPLATE/add-stack-row.md`](.github/ISSUE_TEMPLATE/add-stack-row.md).

## License

MIT — see [`LICENSE`](LICENSE).
