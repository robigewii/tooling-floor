# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## SemVer commitment

- **MAJOR** — methodology changes (e.g. the 4-tier prioritization becomes 5-tier; the retroactive procedure is restructured; entry-paths are renamed)
- **MINOR** — new stack rows added to the toolbelt matrix (community PRs); additive doc sections
- **PATCH** — typo fixes, link updates, clarifications, non-load-bearing edits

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
