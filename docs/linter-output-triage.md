# Linter output triage — how to read findings and route them into work

Companion doc to `SKILL.md`. Applies to **any** linter, not just ESLint — clippy (Rust), Roslyn analyzers (C#), ruff (Python), golangci-lint (Go), SonarLint (multi-lang), tsqllint (T-SQL), SQLFluff (SQL generic), stylelint (CSS), hadolint (Dockerfile), shellcheck (shell), detekt + ktlint (Kotlin), SwiftLint (Swift), RuboCop (Ruby), PHPStan / Psalm (PHP).

The mechanics differ; the triage logic is universal. **Bucketing comes before drain.**

---

## TL;DR

When a freshly-adopted linter surfaces 500+ findings, the first move is **classification**, not cleanup. Every rule was added for a reason. High firing rate ≠ low signal value per fire. Bucket findings into 4 classes, route each to the right kind of work.

```text
finding count > 100?
   ↓
   read 5 sample sites per rule
   ↓
   classify into A / B / C / D (table below)
   ↓
   route per class:
     A (stylistic) → drain via autofix where SAFE; off only if confirmed zero signal
     B (signal-but-invasive) → ongoing-debt baseline; fix when touching the file
     C (real findings)        → dedicated refactor task; CI-gate when residue cleared
     D (custom rule)          → fix-now-or-disable-with-rationale; the rule exists for a reason
```

---

## Provenance-aware rule splitting

**Lint output is a classifier, not an instruction stream.** A rule finding means "ask this question here", not "apply the rule's most obvious edit here."

This matters most for rules whose mechanical fix deletes runtime behavior or changes fallback semantics:

- TS/JS: `@typescript-eslint/no-unnecessary-condition`, `no-non-null-assertion`, `prefer-nullish-coalescing`
- Rust: `clippy::needless_return`, `clippy::redundant_pattern_matching` on results, parser/IPC unwraps
- C#: Roslyn `CA1062` (null-check args), `IDE0019` (use pattern matching) on boundary code
- Python: ruff `B008` (mutable default arg), `B904` (raise-from in except)
- Cross-cutting: regex/security heuristic rules, a11y interaction rules, conditional-test rules, custom architectural rules

Before draining one of these buckets, classify each site by **data provenance**:

| Provenance bucket | Typical rule outcome |
|---|---|
| Type-system-owned local values, pure utilities, local test helpers | Usually safe to re-enable and drain. The type system has the whole contract. |
| UI state / derived values | Review locally. Some checks are dead; some preserve user-visible fallback semantics. |
| Test fixtures and mock-call arrays | Often arranged by the test itself. Prefer targeted assertions or local rationale, not broad production-style rewrites. |
| localStorage / persisted schema / migration readers | Treat incoming data as `unknown` (or equivalent — `dynamic` in C#, `Any` in Python at boundaries); validate/narrow at ingress. Keep defensive guards until the runtime shape is proven. |
| IPC / native bridge / RPC / plugin / parser boundaries | Type declarations are often optimistic. Guards are runtime drift protection; deleting them is usually wrong. |
| Security / provenance / LLM-boundary / network-input code | Bias toward preserving checks. Improve boundary typing and validation before making lint stricter. |

### Example: `no-unnecessary-condition` (ESLint) — same pattern applies in clippy / Roslyn / ruff

This rule surfaced 652 sites during the founding case study's drain. The mechanically obvious "fix" was deleting checks the type system thought were impossible. That would have removed runtime drift protection across IPC, parser, storage, and security boundaries.

The right plan was:

1. Turn the rule off globally to keep the active lint gate honest and non-noisy.
2. Re-enable it later in narrow scopes where the type system owns the data end-to-end.
3. For boundary code, change ingress types to `unknown` (or language equivalent), validate/narrow them, then let the type system enforce the inside.
4. Drain by category: pure/local sites first, storage migrations next, IPC/security last.

**Turning a rule off at the global gate is therefore not "the issue is gone."** It is a documented pause until the rule is split into contexts where it can be trusted.

### Workflow rule

For any high-count rule where the fix deletes code or changes runtime semantics:

1. Sample at least 5 sites.
2. Name the data provenance for each sample.
3. Decide whether the rule should be:
   - enabled in a narrow scope,
   - fixed per site,
   - locally disabled with rationale,
   - globally disabled with a documented re-enable plan.
4. Never accept a blanket "fix all" pass until the provenance buckets agree that the fix is semantics-preserving.

---

## The 4-class taxonomy

| Class | What it is | Drain strategy | Severity |
|---|---|---|---|
| **A — Stylistic preference** | Rule encodes a project-style choice. No behavioral, correctness, security, or accessibility difference. Rule exists to enforce one canonical style. | Autofix where it's mechanically safe; per-site lift the rationale onto a target-form disable where the codebase deliberately chose the other branch. **Disable outright only after confirming zero signal** — that's a high bar. | warn |
| **B — Signal but invasive** | Real signal per site, but draining requires **provenance-aware judgment** that doesn't scale. Each fire asks a real question (is this guard dead or a boundary check? is this nullable assertion safe? is this `\|\|` masking a 0-default bug?). | Split by provenance first (see "Provenance-aware rule splitting" above). Re-enable in type-system-owned scopes; preserve or validate/narrow boundary code; only accept a baseline with a documented re-enable/drain plan. Don't try to drain in one batch. | warn / off with plan |
| **C — Real findings** | Rule flags real correctness, security, accessibility, or memory-safety regressions. Each is either a bug or a future bug. | Dedicated refactor task. Treat the count as a tracked engineering effort with a target ship date. Promote to `error` once the residue clears. | warn → error after drain |
| **D — Custom rule findings** | A rule the team authored that flags a project-specific pattern that previously caused real incidents. | Fix immediately OR add target-form disable with rationale citing the incident. Custom rules surface latent bugs that existing tests miss. | error |

### Class examples across linters

| Linter | Class A example | Class B example | Class C example |
|---|---|---|---|
| **ESLint** (TS/JS) | `@typescript-eslint/array-type` (`T[]` vs `Array<T>`) | `@typescript-eslint/no-non-null-assertion`, `no-unnecessary-condition` | `jsx-a11y/click-events-have-key-events`, `security/detect-non-literal-fs-filename`, `sonarjs/no-all-duplicated-branches` |
| **clippy** (Rust) | `clippy::needless_return`, `clippy::redundant_field_names` | `clippy::missing_errors_doc`, `clippy::cast_possible_truncation` | `clippy::mem_forget`, `clippy::await_holding_lock`, `clippy::unsound_collection_transmute` |
| **Roslyn analyzers** (C#) | `IDE0008` (use `var`), `SA1101` (prefix calls with `this`) | `CA1062` (validate args), `CA2007` (`ConfigureAwait`) | `CA2100` (SQL injection), `CA5350` (weak crypto), `CA2213` (disposable not disposed) |
| **ruff** (Python) | `Q000` (quote style), `D200` (one-line docstring) | `B008` (mutable default arg in func sig — context-dependent) | `S301` (insecure pickle), `S608` (SQL injection), `B904` (raise-from in except) |
| **golangci-lint** (Go) | `gofumpt` (stricter gofmt), `whitespace` | `errcheck` on best-effort cleanup, `gocritic::ifElseChain` | `gosec::G401` (weak crypto), `errorlint`, `bodyclose` (HTTP body leak) |
| **SonarLint** (multi-lang) | `csharpsquid:S1118` (utility class ctor), `python:S116` (field naming) | `S1854` (unused assignment), `S107` (too many params) | `S2068` (hardcoded credentials), `S5547` (deprecated cipher) |
| **tsqllint** (T-SQL) | `select-star`, `keyword-capitalization` | `prefix-length-name` (warns on conventional `tbl`/`vw` prefixes) | `set-quoted-identifier`, `set-ansi-nulls` (correctness flags) |
| **SQLFluff** (SQL) | `L010` (capitalisation), `L030` (function name capitalisation) | `L016` (line length on real-world joins) | `AM04` (`SELECT *` in DDL — unsafe schema lock-in) |
| **stylelint** (CSS) | `color-hex-length`, `string-quotes` | `selector-max-specificity` | `no-duplicate-selectors`, `declaration-block-no-shorthand-property-overrides` |
| **hadolint** (Dockerfile) | `DL3015` (no `--no-install-recommends`) | `DL3008` (pin apt version) | `DL3002` (last user `root`), `DL3025` (`JSON` form for CMD/ENTRYPOINT) |
| **shellcheck** (shell) | `SC2086` style (use double quotes — actually C, see below) | `SC2155` (declare-and-assign masks return) | `SC2086` (unquoted expansion → word splitting), `SC2068` (`$@` unquoted) |
| **detekt** / **ktlint** (Kotlin) | `MagicNumber` style preferences, `NoWildcardImports` | `LongParameterList`, `ComplexCondition` | `UnsafeCallOnNullableType`, `NotImplementedDeclaration` (in production) |
| **SwiftLint** | `trailing_whitespace`, `vertical_whitespace` | `cyclomatic_complexity`, `function_body_length` | `force_unwrapping`, `force_try`, `weak_delegate` |
| **RuboCop** (Ruby) | `Style/StringLiterals`, `Layout/LineLength` | `Metrics/MethodLength`, `Metrics/AbcSize` | `Security/Eval`, `Lint/UnreachableCode` |
| **PHPStan / Psalm** (PHP) | `MissingClosureReturnType` (low strictness levels) | `MixedAssignment` at higher levels | `NullableReturnStatement`, `UndefinedMethod`, `TaintedSql` |

### Bucketing fast — the 5-sample method

For each rule with ≥10 firings:

1. Pick 5 sample sites — your linter's filter syntax varies:
   - ESLint: `pnpm exec eslint . --cache --format json | jq -r '.[].messages[]|select(.ruleId=="<rule>")' | head -5`
   - clippy: `cargo clippy 2>&1 | grep -A 3 '<rule>' | head -20`
   - Roslyn: filter by code via `dotnet build /warnaserror /clp:NoSummary | grep CS<NNN>`
   - ruff: `ruff check --select <code> --output-format json | jq -r '.[]' | head -5`
2. Read each site's surrounding code.
3. Ask: *If I delete the code's behavior, does anything change at runtime?*
   - Behavior change → Class B / C / D.
   - Pure aesthetic → Class A.
4. Ask: *Does this protect against an incident-class bug we've seen?*
   - Yes → Class C / D.
   - No → Class A / B.

Two minutes per rule. Worth doing before any drain batch.

---

## Routing findings into work

| Class | How it enters the work queue |
|---|---|
| **A — Stylistic** | Backlog ticket: "<linter> stylistic drain — `<rule>`". Estimate from firing count × ~30s/site. Fits a single focused agent run if mechanical. |
| **B — Signal-invasive** | NOT a separate ticket. Each touch of the affected file fixes the warnings on lines you're already editing. The CI lint cache means new sites still surface. |
| **C — Real findings** | Engineering task with explicit owner + target ship date. Group by file or feature. Plan refactor batches in sub-passes (mechanical → preserve-with-rationale → boundary-narrow → judgment). |
| **D — Custom rule** | Blocker for the related work area. The rule was authored because the pattern caused incidents. Either fix the site or write the rationale. |

### When a Class B rule keeps growing

If a Class B count climbs session-over-session, you have a regression. Two options:

1. **Promote to error for new code only.** Run a "tightened" config in CI over `git diff` against main — current sites stay at warn, new sites fail CI. Most linters can do this via two configs + a CI matrix.
2. **Schedule a focused drain.** Pick a module-tree, drain its B-class, ship as a single refactor commit. Repeat per module-tree.

Don't let warnings rot at warn forever — that's how the calibration becomes a noise filter for the team.

---

## Calibration vs drain — the decision matrix

| Situation | Right move |
|---|---|
| Rule fires <10 times, all real signal | **Drain.** Per-site fix or target-form disable. |
| Rule fires 10-100 times, mostly autofixable, no rationale-strip risk | **Autofix in subdir batches**, then commit per batch. NEVER blanket `--fix` on the full tree (see autofix discipline below). |
| Rule fires 100+ times, Class B (signal-invasive) | **Calibrate to warn**. Accept as baseline. Drain on file touch. |
| Rule fires 100+ times, Class A but with confirmed-zero signal | **Disable** with explicit comment in the linter config naming the rule + the reason it has zero signal in this codebase. |
| Rule fires 100+ times, Class C (real findings) | **Dedicated refactor task** with target ship. Calibrate to warn until residue clears, THEN promote to error. |
| Rule fires few times but each is judgment-heavy | **Per-site target-form disable** with rationale. Each disable is documentation. |
| Rule has dominant-FP shape (e.g. `security/detect-object-injection` on validated bracket access) | **Disable + document the FP shape** in the linter config. The rule is wrong for this codebase. |

---

## Autofix discipline (load-bearing)

**Many linters' autofix mechanisms strip rationale-bearing disable directives.** This is not a one-linter problem; it recurs across the ecosystem.

| Linter | Autofix command | Strip-risk |
|---|---|---|
| ESLint | `eslint --fix` | `unused-imports/no-unused-vars` autofix removes `// eslint-disable-next-line <rule> -- <rationale>` comments alongside the variable they protect. |
| clippy | `cargo clippy --fix` (or `cargo fix --clippy`) | `#[allow(clippy::<rule>)]` attributes can be removed when the underlying code is rewritten. |
| Roslyn analyzers | `dotnet format analyzers --fix` (also `dotnet format style`) | `#pragma warning disable` blocks can be silently dropped on broad refactors; `[SuppressMessage]` attributes can be relocated incorrectly. |
| ruff | `ruff check --fix` | Aggressive `--fix` can rewrite expressions whose `# noqa: <code>` comment was attached by line position. |
| golangci-lint | `golangci-lint run --fix` | Same shape — `//nolint:<rule>` comments can be stripped when the linter rewrites the line. |
| stylelint | `stylelint --fix` | `/* stylelint-disable-next-line */` directives can drop when the next line is removed. |
| RuboCop | `rubocop -a` / `rubocop -A` (unsafe) | `-A` (unsafe autocorrect) is documented to potentially break code; safe autocorrect (`-a`) still touches `# rubocop:disable` lines on layout cops. |

Universal rules:

- **Never** run a blanket full-tree autofix on a repository with rationale-bearing disable directives without first auditing what the autofix will touch.
- **Use** per-rule autofix scoping where the linter supports it (`ruff check --select <code> --fix`, ESLint `--rule` flag rarely works with flat config — safer is to disable the directive-stripping rules in config for the duration of the autofix run, then revert).
- **Verify** post-autofix that protected directives survived — `git diff <protected-files>` should show zero changes to disable comments.

If a rule's autofix carries strip-risk and you can't isolate it, run the rule's fix manually per-site instead.

---

## Per-site disable directives — as documentation, not silencing

The target form: **`<rule-name> -- <rationale>`** — rule name, separator, plain-language explanation of why the disable is correct *in this site*.

Per-linter syntax:

| Linter | Target form |
|---|---|
| ESLint | `// eslint-disable-next-line <rule> -- <rationale>` (require-description rule enforces the `--`) |
| clippy | `#[allow(clippy::<rule>)] // <rationale>` or module-scope `#![allow(clippy::<rule>, reason = "<rationale>")]` (`reason` field stable on nightly, `expect_used` workaround stable) |
| Roslyn | `#pragma warning disable <code> // <rationale>` ... `#pragma warning restore <code>` OR `[SuppressMessage("<category>", "<id>", Justification = "<rationale>")]` |
| ruff | `# noqa: <code>  # <rationale>` (combined; `--add-noqa` only writes the code, not the rationale — write the rationale by hand) |
| golangci-lint | `//nolint:<rule> // <rationale>` |
| stylelint | `/* stylelint-disable-next-line <rule> -- <rationale> */` |
| hadolint | `# hadolint ignore=<code>  # <rationale>` |
| shellcheck | `# shellcheck disable=<code>  # <rationale>` |
| detekt | `@Suppress("<rule>") // <rationale>` |
| SwiftLint | `// swiftlint:disable:next <rule> -- <rationale>` |
| RuboCop | `# rubocop:disable <Cop>` ... `# rubocop:enable <Cop>` (rationale on a preceding comment line) |
| PHPStan / Psalm | `/** @phpstan-ignore-line <rationale> */` / `/** @psalm-suppress <issue> <rationale> */` |
| tsqllint / SQLFluff | `-- noqa: <code>  -- <rationale>` (SQLFluff) / per-rule SQL comment for tsqllint |

### Rationale anti-patterns (linter-agnostic)

- **Bare disable** (no `--` / `//` rationale at all) — defeats the purpose; future readers can't tell what was intended. Many linters can be configured to fail on bare disables (ESLint's `eslint-comments/require-description`, clippy's `expect_used`, etc.).
- **Vague rationale** (`-- intentional`, `-- see comment above`, `-- ok`) — passes the gate but provides zero information to a maintainer reading the line cold.

Good rationales name **what** is intentional and **why**:

- `-- IPC payload boundary; runtime-validated by the zod parse three lines below`
- `-- localStorage parse: JSON.parse output narrowed by validateLayoutSchema()`
- `-- exhaustiveness sentinel: type errors if a payload variant is missed`
- `-- mount-only: lifecycle owned by this effect, not by props`
- `-- defensive default after exhaustive switch: TS narrowing can't see runtime fall-through`

The rationale should be readable cold by a maintainer who doesn't know the surrounding code.

---

## Anti-patterns

| Anti-pattern | Why wrong | Right move |
|---|---|---|
| Disable a rule to hit a vanity zero count | Trades real signal for a metric. The rule was added for a reason. | Drain or accept as baseline. Disable only after confirming zero signal per the table above. |
| Conflate firing rate with signal density | A rule firing 600 times isn't 600× less signal than one firing once. Each fire is a real question. | Read 5 sample sites; classify; route. |
| Run blanket full-tree `--fix` to clear errors | Strips rationale directives + can introduce subtle regressions (removed side-effect imports, lost type narrowing, dropped meaningful comments) | Per-rule, per-subdir autofix; verify protected-file list afterward. |
| Accept "warn" as permanent state without a drain plan | Warn that doesn't trend down becomes noise; team learns to ignore it; new errors hide in the noise. | Either drain on a schedule or disable with explicit reason. Don't park rules at warn indefinitely. |
| Skip the bucketing step and dispatch a "drain everything" agent | Wastes compute on stylistic noise that should have been disabled, while real findings get bucketed alongside. | 5-minute classification first; route per class. |
| Treat a Class C rule's drain as optional because it's at warn | The rule surfaces real bugs. Eventually one ships. | Schedule a dedicated refactor task. Promote to error after drain. |
| Author a custom rule, get findings, calibrate to warn | Custom rules exist because of incidents. Their findings are by definition real. | Fix-now or disable per-site with rationale citing the incident reference. |
| "We'll re-enable the disabled rules later" | Rules disabled without an enable-trigger are forever-disabled. | Each disable in config gets a re-enable trigger written in the same comment ("re-enable when N sites < 10"). |

---

## Lesson: custom rules find what tests miss

The case study at `docs/case-studies/2026-04-30-eslint-marathon.md` documents one team's Phase 3, where 14 custom rules surfaced **17 latent bugs** that the existing test suite had missed:

- **R-3** (`no-direct-invoke-on-gated`) caught **5 chokepoint-bypass call sites** where direct `invoke()` calls skipped the permission gate. The frontend gate's tests passed because the bypassed sites were tested via the gate; the bypasses themselves had no tests.
- **R-7** (`tauri-command-six-file-wiring`) caught **2 commands missing wiring** that would have been denied as "unknown" at runtime. The integration test for the chokepoint passed because it tested only registered commands.
- **R-15** (`no-window-confirm-or-prompt`) caught **8 native dialog calls** that would hang the test harness under jsdom. They hadn't hit yet because no test exercised those paths under jsdom.
- **R-1** (`no-gated-invoke-on-stamped-category`) replaced a vitest convention test and caught **2 multi-line call sites** the regex-based test couldn't see across line breaks.

**AST-based detection is strictly stronger than test-based convention checking** for incident-class patterns. When a wisdom anchor names a recurring incident, consider whether a custom rule would catch it earlier than tests do.

This generalizes beyond ESLint:

- Roslyn analyzers are AST-based and ship in the same shape (project-local `Roslyn` analyzer assembly).
- clippy supports custom lints via `dylint`.
- Python projects can author custom ruff rules via `ruff`'s plugin shape (preview), or use `semgrep` for pattern-based custom checks.
- semgrep / CodeQL provide cross-language custom-rule shapes for projects spanning multiple linters.

If your project has a wisdom doc with N anchors describing incident classes, **at least 30% of those anchors are reasonable custom-rule candidates**. The case study's hit rate (17 latent bugs caught from 18 candidate rules; 14 shipped as rules + 4 as supplemental scan scripts) is evidence.

---

## Codified

- Toolbelt matrix, 4-tier prioritization, inception + retroactive paths: [`SKILL.md`](../SKILL.md).
- Project-wisdom template (copy into your repo's `docs/wisdom/`): [`docs/project-wisdom-template.md`](project-wisdom-template.md).
- Founding case study (38-commit retroactive ESLint adoption that birthed this skill): [`docs/case-studies/2026-04-30-eslint-marathon.md`](case-studies/2026-04-30-eslint-marathon.md).
