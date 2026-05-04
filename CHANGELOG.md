# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## SemVer commitment

- **MAJOR** — methodology changes (e.g. the 4-tier prioritization becomes 5-tier; the retroactive procedure is restructured; entry-paths are renamed)
- **MINOR** — new stack rows added to the toolbelt matrix (community PRs); additive doc sections
- **PATCH** — typo fixes, link updates, clarifications, non-load-bearing edits

## [1.1.0] — 2026-05-05

### Added

- **Per-task verification gauntlet** (the preflight pattern). New methodology section in `SKILL.md` and a deep-dive at `docs/per-task-verification.md`. Closes the gap between toolbelt adoption and toolbelt invocation discipline — tools that only fire at chain-drain CI accumulate baseline drift; the gauntlet invokes them at task close, fresh context, ~6× cheaper to fix.
- **`templates/` directory** with portable Node ESM scripts:
  - `templates/preflight.mjs` — the routing primitive (path-routing + parallel tool invocation + `--quiet` discipline + telemetry).
  - `templates/setup-preflight.mjs` — first-time setup helper (probes Node 18+, runs `pre-commit install`, inventories tool availability).
  - `templates/preflight-stats.mjs` — reads `.git/preflight-log` and surfaces pass rate, per-tool durations, P95, top failure shapes, slowest-tool calibration signals.
  - `templates/preflight.yml` — GitHub Action server-side gate (on `pull_request:` + `push: branches: [main]`) — the bypass-proof safety net for cloud agents (Copilot Workspace, Claude Web, GitHub web edits).
  - `templates/pre-commit-snippet.yaml` — `.pre-commit-config.yaml` block to wire commit-time backstop.
  - `templates/.vscode/settings.json` + `tasks.json` — IDE wiring for save-time ESLint + format-on-save + four "Preflight: ..." tasks bound to default build (Ctrl+Shift+B).
- **`--with-preflight` flag** for the install CLI: `npx tooling-floor install --with-preflight` copies all templates into the consuming repo (with `--upgrade` to overwrite existing files; `--repo-root <path>` to target a specific dir).
- Three-surfaces-one-primitive architecture documented: MVE Step 4a (auto-fire per task) + manual slash command (or direct invocation) + pre-commit hook (commit-time backstop) all wire to the same `scripts/preflight.mjs`. Add a tool once → all three surfaces benefit.
- Server-side gate documentation (cloud-agent posture) — bypass-proof PR/push gate that catches what local hooks miss.
- Calibration discipline section: `--scope=changed` (default, fast tools, ~0 findings on clean tree) vs `--scope=fast-tests` (opt-in, calibration tier for slower/noisier tools like vitest, prettier-check, knip, markdown-link-check). Ratchet to default after baseline drains.
- Telemetry: `.git/preflight-log` JSON-line append per run; `preflight-stats.mjs` rollup for chain-drain final reports.
- Cross-platform Windows handling: `runSync` uses single-string-form when `shell: true` (avoids Node 24 DEP0190 deprecation); `commandExists` uses `where` (Windows) / `command -v` (POSIX) for unambiguous tool detection.

### Changed

- `bin/install.mjs` version bumped to 1.1.0; new `--with-preflight` and `--repo-root` flags; updated `--help` output.
- `package.json` `files` array now includes `templates/` so the npm package ships the gauntlet templates.
- Description updated to mention the new gauntlet capability.

### SemVer rationale

MINOR bump per the SemVer commitment in this CHANGELOG: methodology section added (per-task verification is additive on top of the existing 4-tier framework), new doc sections, no breaking changes to v1.0 semantics. Existing `npx tooling-floor install` users get the same skill installation behavior; only adopters who explicitly opt into `--with-preflight` see the new templates.

### Founding incidents

The pattern emerged from the v0.1 → v0.2 → v0.3a desktop chain in `bridge_to_nowhere`, the typos baseline drift drain (which itself required two iterations to close because Hashi/Parm hid OSV-Scanner findings), and the 2026-05-04 ideation session that surfaced 13 gaps in chain-drain-only verification. v0.2 of the gauntlet closed 11 of those 13 gaps; this OSS port v1.1.0 makes the pattern reusable across projects.

## [1.0.0] — 2026-05-02

### Added

- `SKILL.md` — full skill content: two entry-paths (inception + retroactive), shared 4-tier prioritization, toolbelt matrix, day-1 CRITICAL checklist, retroactive sequencing by risk × retro-fit cost, and hand-off as multi-version chains.
- 13 stack rows in the toolbelt matrix:
  - TypeScript / JavaScript / Node
  - Rust
  - C# / .NET
  - Python
  - Java / Kotlin
  - Go
  - SQL — T-SQL specific
  - SQL — generic / PostgreSQL
  - CSS / SCSS
  - Docker / containers
  - Shell
  - Tauri / Electron / native-bridge frameworks
  - Cross-cutting (any project)
- `docs/linter-output-triage.md` — calibration playbook for adopting any new linter (autofix discipline, per-site disable syntax, rationale comments).
- `docs/project-wisdom-template.md` — template for capturing project-specific tooling wisdom.
- `docs/case-studies/2026-04-30-eslint-marathon.md` — the 38-commit retroactive ESLint adoption marathon that motivated this skill.
- npm package `tooling-floor` with `bin/install.mjs` CLI for one-command install into `~/.claude/skills/tooling-floor/`.

[1.0.0]: https://github.com/robigewii/tooling-floor/releases/tag/v1.0.0
