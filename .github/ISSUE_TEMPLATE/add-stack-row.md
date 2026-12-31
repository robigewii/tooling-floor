---
name: Add stack row
about: Propose a new tech-stack row for the toolbelt matrix
title: "[stack] add row for <language>"
labels: ["matrix-addition", "good-first-issue"]
---

## Stack name

<!-- e.g. "Elixir", "Swift", "Terraform / OpenTofu", "Ruby" -->

## Why this row

<!-- 1-2 sentences. Why does this stack matter for OSS users running tooling-floor? Real-world demand > theoretical completeness. -->

## Proposed row content

| Concern | Canonical tool | Notes |
|---|---|---|
| Lint | **<tool>** | <calibration notes> |
| Format | **<tool>** | <notes> |
| Test | **<tool>** | <notes> |
| Security | **<tool>** | <notes> |
| Other | **<tool>** | <notes> |

## Tool homepage URLs

So reviewers can verify legitimacy + maintenance:

- Lint: <url>
- Format: <url>
- Test: <url>
- Security: <url>
- Other: <url>

## Per-site disable directive syntax

What's the linter's target form for an inline rule disable with rationale?

Example for ESLint:

```js
// eslint-disable-next-line no-console -- diagnostic only on STRICT path
```

Your linter's equivalent:

```text
<paste the canonical form>
```

## Autofix strip risk?

Does the linter's autofix (`--fix` or equivalent) strip rationale-bearing disable comments?

- [ ] Yes
- [ ] No
- [ ] Unknown / needs verification

## Volunteer to author the PR?

- [ ] Yes — I'll open the PR once this issue is approved
- [ ] No — flagging the gap; happy for someone else to take it
