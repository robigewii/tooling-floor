# Contributing to tooling-floor

Welcome and thanks for considering a contribution. `tooling-floor` is a **content-heavy** skill, not a codebase. Most contributions are doc edits, not code.

## Ways to contribute

| Type | Frequency | Bump |
|---|---|---|
| **Stack-row PRs** - add a new language/tech row to the toolbelt matrix | Most common | MINOR |
| **Methodology refinements** - change to the 4-tier framework, entry-paths, or sequencing rules | Rare | MAJOR or MINOR |
| **Case studies** - real-world retroactive marathons or inception successes | As they happen | MINOR |
| **Fixes** - typos, broken links, dead URLs, factual corrections | Anytime | PATCH |

## Adding a stack row (the most common contribution)

This is the canonical contribution path. Stack rows extend the matrix's coverage; new ones are how the skill grows over time.

### Step-by-step

1. **Open an issue first** using the [`add-stack-row`](./.github/ISSUE_TEMPLATE/add-stack-row.md) template. Discuss before opening a PR. The row's shape needs to match the existing rows, and the reviewer can flag missing concerns or suspect tool choices early.
2. Once the issue is approved, fork + branch (`feat/matrix-<language>`).
3. **Add the row to `SKILL.md`** in the toolbelt matrix at the right position. Group by language family (e.g. JVM languages adjacent; SQL dialects adjacent; container/IaC adjacent). Check 3-5 existing rows for tone + table structure before authoring.
4. **Each row needs entries for all canonical concerns:** Lint, Format, Test, Security, Other (matching the column shape of the existing rows). Use ✅ canonical-tool-name format with brief notes column.
5. **Update `docs/linter-output-triage.md`:**
   - Add the linter to the autofix-discipline table (does its `--fix` strip rationale-bearing disable comments?)
   - Add the per-site-disable-syntax table (the comment form the linter recognizes)
6. **Update `CHANGELOG.md`**: add an entry under the `## [Unreleased]` section (create it if it doesn't exist) noting the new row. This will become a MINOR bump.
7. **Open the PR** with title `feat(matrix): add <language> row`.

### Authoring quality bar

- **Cite official sources**: every tool listed needs an authoritative homepage URL in the PR description (so reviewers can verify the tool exists, is maintained, and is the canonical choice for its niche).
- **Match existing tone**: terse, scannable, no marketing fluff.
- **Calibration notes**: if the tool has known noisy default rules, mention how to start (e.g. `clippy: recommended -D warnings; calibrate pedantic per-rule`).

## Methodology refinements

These are much rarer and load-bearing. The 4-tier prioritization, the two entry-paths, and the day-1 CRITICAL checklist are the spine of the skill. Changing them ripples through every existing user's workflow.

Procedure:

1. Open an issue describing the refinement and the case for it (real-world evidence > theoretical preference).
2. Wait for discussion + maintainer approval before any PR work.
3. Bump scope: MAJOR if it changes the skill's interface (rename a tier, restructure a path); MINOR if it adds without breaking (new optional step, new sequencing heuristic).

## Code of Conduct

This project follows the [Contributor Covenant 2.1](./CODE_OF_CONDUCT.md). By participating you agree to abide by it.

## Development setup

The skill itself is pure markdown `SKILL.md` and the `docs/` files. There's no runtime CLI or compiled output. Claude Code reads the markdown directly when a user invokes `/tooling-floor`.

What `bin/install.mjs` does is **distribute** the skill: it's a small Node script (the install helper) that runs when someone does `npx tooling-floor install`. Its only job is to copy `SKILL.md` + `docs/` into `~/.claude/skills/tooling-floor/` on the user's machine. End users never interact with it after install. The only contributors who need to test it are those changing the install helper itself.

**For doc-only contributions** (stack rows, methodology refinements, case studies, fixes i.e. the vast majority):

```bash
git clone <your-fork> tooling-floor
cd tooling-floor
# Edit SKILL.md or docs/*.md directly. No build step. No tests to run.
```

**For changes to the install helper (`bin/install.mjs`):**

```bash
git clone <your-fork> tooling-floor
cd tooling-floor
npm install                                          # pulls dev parity (no production deps; the helper uses only Node built-ins)
node bin/install.mjs --help                          # check usage output
node bin/install.mjs --dry-run --target /tmp/dry     # plan-only, no writes
node bin/install.mjs --target /tmp/tf-scratch        # real copy into a scratch dir
ls /tmp/tf-scratch                                   # verify SKILL.md + docs/ landed
npm test                                             # equivalent to the --dry-run line above
```

If you're not modifying `bin/install.mjs`, skip this section since your PR doesn't touch the install path.

## Markdown style

- **Match existing tables**: same columns, same alignment, same tone.
- **Use scannable lists**: readers scan; they don't read prose paragraphs.
- **Keep each section under ~300 lines**: if a section is growing past that, it's a sign it should be its own doc.
- **Inline code for tool names**: \`ESLint\`, \`clippy\`, \`gitleaks\`. Never bare names.
- **No emoji decoration**: the matrix uses ✅ / 🟡 / ❌ as load-bearing status markers; don't add others.

## What reviewers check

When reviewing a stack-row PR, the maintainer checks:

1. **Factual correctness**: every tool listed actually exists, is maintained, and is the canonical choice for its niche (not a niche fork or abandoned project).
2. **Target syntax for disable directives**: the per-site disable comment syntax in `linter-output-triage.md` matches the tool's actual documentation.
3. **Official source URLs**: every tool homepage URL in the PR description resolves and points to the legitimate project page.
4. **Tone match**: terse, evidence-focused, no marketing copy.

## License

By submitting a contribution, you agree that your work will be released under the project's MIT license.
