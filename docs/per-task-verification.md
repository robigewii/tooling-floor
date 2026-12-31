# Per-task verification — the gauntlet pattern

← Index: [`SKILL.md`](../SKILL.md)

A methodology for invoking your toolbelt at the smallest reasonable boundary, not just at chain-drain CI. Adopting the toolbelt is half the work; this is the other half.

---

## The problem

Tools that only fire at chain-drain CI accumulate baseline drift. Each chain ships with "known pre-existing" failures left over from prior chains. The pile grows. Eventually the gate is so red that future chains stop checking the gate's signal — they classify everything as "known pre-existing" without verifying. New issues hide inside the pile.

This failure mode has a name: **typos baseline drift**. (Other tool-specific names exist; the shape is universal.) It surfaces 1-3 chains after the tool is added to CI, depending on chain frequency and the tool's signal-to-noise ratio.

The fix is to invoke the tools at task close, not at chain end.

---

## The math

Defect-cost-vs-detection-latency curve:

| Detection point | Cost multiplier |
|---|---|
| During coding (fresh context) | 1× |
| At code review (1-2 hours later) | 5× |
| At integration / chain-drain CI | 10× |
| In production | 100× |

A 10-task chain with one bug introduced at task 4:

| Strategy | Overhead | Bug detection | Bug fix | Total |
|---|---|---|---|---|
| Per-task verify (~30s/task, 90% green) | 5 min (10 × 30s) | task 4 close | ~5 min (fresh context) | **~10 min** |
| Chain-drain only | 0 | end of chain | ~30 min bisect + ~30 min fix (cold context) | **~60+ min** |

Per-task verification beats chain-drain-only by ~6× even at small scales. The gap widens as chain length grows.

**Break-even:** per-task verify wins whenever `tool_runtime × N_tasks` < `bisection_time + cold_context_fix_time`. For mechanical tools (typos, eslint, tsc, cargo check) at seconds-runtime, the math always favors per-task.

---

## The bloat anxiety (and its dissolution)

Initial reaction to "run tools after every task": the agent's context fills with "no errors found" messages, drowning real signal.

The solution is universal across these tools: `--quiet` flags. Every linter / typechecker / static analyzer worth using has one. With `--quiet`:

- 1 line per tool on success: `✓ tsc:web (1.2s)`
- Full output only on failure
- Summary line: `preflight: 4/5 passed in 5.3s`

A 10-task chain × 4 tools × 1 line each = ~40 lines of "passed" output. In a 200K-token context, that's 0.02%. The bloat anxiety dissolves once you measure it.

---

## The architecture: three surfaces, one primitive

The pattern works because the same primitive (a single Node ESM script) is invoked from three places:

```text
                  ┌─ scripts/preflight.mjs ─┐
                  │  (path-routing primitive)│
                  └──────────┬───────────────┘
                             │
        ┌────────────────────┼────────────────────┐
        ▼                    ▼                    ▼
  MVE Step 4a          /preflight slash       pre-commit hook
  (auto-fire           command                 (commit-time
   per-task            (manual mid-work        backstop, all
   inside chains)       check)                  contributors)
```

### Surface 1: MVE Step 4a (auto-fire per task)

Inside a `multi-version-execution` chain, Step 4a fires the gauntlet between implementation (Step 3) and reviewer subagents (Step 4). Mechanical issues get caught at task close — fresh context, ~5 min fix — instead of at chain-drain CI ~30+ min later.

The MVE skill documents this as a load-bearing step. Bypassing it is an anti-pattern; the typos baseline drift is the cited evidence.

### Surface 2: Manual slash command / direct invocation

For work outside an MVE chain (one-off fixes, exploratory branches, mid-task sanity checks before letting Step 4a auto-fire):

```bash
node scripts/preflight.mjs --scope=changed
```

Or via Claude Code: `/preflight`. Other agent platforms invoke the script directly.

### Surface 3: Pre-commit hook (commit-time backstop)

For non-MVE work that doesn't go through any chain (routine commits, hot-fixes, work-in-progress saves), the pre-commit hook catches at the smallest possible boundary downstream of the work:

```yaml
- repo: local
  hooks:
    - id: preflight
      entry: node scripts/preflight.mjs --scope=staged
      language: system
      pass_filenames: false
      always_run: true
```

Hook fires on every `git commit`. Bypassable via `--no-verify`, but per safe-agent-workflow rules in MVE-driven projects, the bypass is a deliberate escape valve only for known-clean cases (Step 4a already ran in the MVE chain).

### Server-side gate (the bypass-proof safety net)

`.github/workflows/preflight.yml` runs the gauntlet on every PR + every push to main. This is the layer cloud agents land on (Copilot Workspace, Claude Web, GitHub web edits) — they can't run local preflight, so the PR gate IS their safety net.

Every layer is bypassable EXCEPT the server-side gate (and that one's bypass requires repository admin override). The PR check turning red is the load-bearing signal that closes the loop.

---

## Calibration discipline

When adding a new tool to the gauntlet, apply the ESLint-adoption baseline lesson:

1. **Don't gate on noisy tools day-1.** Run the tool, count findings, make a calibration decision.
2. **Two tiers:**
   - `--scope=changed` (default): fast tools, ~0 findings on clean tree. Examples: tsc strict, eslint with `--quiet`, cargo check, actionlint, typos with allowlist.
   - `--scope=fast-tests` (opt-in): slower or noisier tools that you're calibrating. Examples: vitest, prettier-check, knip, markdown-link-check.
3. **Ratchet over time.** As a tool's baseline drains via dedicated chains, promote it from fast-tests to default. Chain-drain CI surfaces what local fast-tests doesn't catch.

Don't ship a tool to default `--scope=changed` until its calibration count on a clean tree is 0. Otherwise every developer's first preflight run is red, training them to ignore it.

---

## Fix-loop discipline

When preflight fails:

1. Implementer (same agent / same context) addresses each finding.
2. Re-run preflight.
3. Loop until green OR cap hits.

**Cap: 3 iterations per task.** Beyond that, surface to user as "task T<N> needs triage."

The cap exists to prevent infinite-loop risk: a fix that re-introduces a different finding can chain indefinitely. Three iterations is empirically enough for true fixes; if you're past that, the issue is either bigger than the task scope or the tool config has a real problem.

This mirrors MVE Step 8's auto-fix-loop cap (2 iterations for chain-drain CI). Same rationale; same risk.

---

## Telemetry

Every preflight invocation appends one JSON line to `.git/preflight-log`:

```json
{"timestamp":"2026-05-04T22:30:00Z","scope":"changed","summary":{"passed":4,"failed":0,"skipped":1,"wallMs":5300},"tools":[{"name":"tsc:web","status":"pass","durationMs":1200},{"name":"typos","status":"skip","durationMs":3}]}
```

`.git/` is implicitly gitignored, so no commit pollution.

The companion `scripts/preflight-stats.mjs` reads this log and surfaces:

- Run count + window
- Pass / fail / skip distribution
- Per-tool stats (invocations, mean duration, P95)
- Top failure shapes (which tool fails most)
- Slowest tools (calibration signal)

Run it after a few sessions to see whether the gauntlet is actually firing and what it's catching. Without telemetry, the workflow's effectiveness is unverifiable; with it, you can answer "is this paying back what it costs?" with data.

---

## Adoption recipe

For a new project:

```bash
npx tooling-floor install --with-preflight
```

This copies all the templates into your repo. Then:

1. Edit `scripts/preflight.mjs`'s `ROUTING` + `PNPM_TS_PACKAGES` + `CARGO_MANIFESTS` for your workspaces.
2. Run `node scripts/preflight.mjs --diagnose` to verify routing coverage. The output should show every workspace mapped to at least one tool.
3. Append the snippet from `templates/pre-commit-snippet.yaml` to your `.pre-commit-config.yaml`. Run `pre-commit install` once.
4. Document the gauntlet in your `AGENTS.md` (or `CLAUDE.md` / equivalent) — a "Per-Task Tool Gauntlet" section.
5. Optionally run `pnpm setup:preflight` once per new contributor (probes tool availability + offers install hints).

The first preflight run on a fresh tree might surface findings that were hidden by chain-drain-only verification. Treat them like a typos baseline drain: classify, calibrate, drain via dedicated chain.

---

## When NOT to adopt

- **Pre-existing CI is sufficient and your team is small.** If you're solo, push to main, and CI catches everything in <2 min, the per-task gauntlet adds friction without proportional benefit.
- **You don't have any of the underlying tools.** Adopt the toolbelt first (per the main `SKILL.md`); the gauntlet pattern is the invocation layer on top.
- **The chain-drain CI failure rate is already low.** If you ship a clean release every time, the gauntlet's value is preventing what isn't happening. Reassess if drift starts surfacing.

The pattern is opt-in for a reason: it's load-bearing for projects where mechanical-issue accumulation has historically caused pain (the founding case study), but premature for projects without that pain signal.

---

## Codified

- Reference impl: [`templates/preflight.mjs`](../templates/preflight.mjs) — copy + customize routing tables.
- Setup helper: [`templates/setup-preflight.mjs`](../templates/setup-preflight.mjs) — first-time tool inventory + pre-commit install.
- Stats reporter: [`templates/preflight-stats.mjs`](../templates/preflight-stats.mjs) — reads `.git/preflight-log`.
- Server-side gate: [`templates/preflight.yml`](../templates/preflight.yml) — GitHub Action on PR + push.
- Pre-commit snippet: [`templates/pre-commit-snippet.yaml`](../templates/pre-commit-snippet.yaml).
- VS Code wiring: [`templates/.vscode/settings.json`](../templates/.vscode/settings.json) + [`tasks.json`](../templates/.vscode/tasks.json).

Companion methodology:

- [`linter-output-triage.md`](linter-output-triage.md) — 4-class taxonomy for handling tool findings (stylistic / signal-invasive / real / custom-rule).
- [`project-wisdom-template.md`](project-wisdom-template.md) — capture project-specific gauntlet learnings as they emerge.
