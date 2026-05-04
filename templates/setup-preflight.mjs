#!/usr/bin/env node
// setup-preflight.mjs — first-time setup helper for the bridge_to_nowhere
// preflight tool gauntlet.
//
// Usage:
//   node scripts/setup-preflight.mjs
//   pnpm setup:preflight              (when wired in package.json)
//
// Idempotent: safe to re-run. Does NOT install missing tools — it
// reports what's missing and prints one-line install hints. Installing
// is the user's choice (cargo install typos-cli costs disk space; pip
// install pre-commit needs pip; etc.).
//
// What it does:
//   1. Checks Node version (must be 18+ for the preflight script).
//   2. Runs `pre-commit install` if pre-commit is on PATH.
//   3. Probes each tool the gauntlet routes to; reports installed/missing.
//   4. Exits 0 unless the Node version is too old (hard requirement).
//
// Plan: paracortex-terminal/docs/plans/shipped/2026-05-04-preflight-v0.2-gap-closure.md (T3)

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');

function runSync(cmd, args, opts = {}) {
  // Same Windows-shell pattern as preflight.mjs's runSync (Node 24
  // DEP0190 — single-string form when shell:true + args). See
  // scripts/preflight.mjs for the full rationale.
  let spawnCmd = cmd;
  let spawnArgs = args;
  let useShell = false;
  if (process.platform === 'win32' && !opts.shell) {
    useShell = true;
    const quote = (a) => /[\s=;<>|&^]/.test(String(a)) ? `"${String(a).replace(/"/g, '\\"')}"` : String(a);
    spawnCmd = [cmd, ...args.map(quote)].join(' ');
    spawnArgs = [];
  }
  return new Promise((resolveFn) => {
    const child = spawn(spawnCmd, spawnArgs, {
      cwd: REPO_ROOT,
      ...opts,
      shell: useShell || opts.shell || false,
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => (stdout += d.toString()));
    child.stderr?.on('data', (d) => (stderr += d.toString()));
    child.on('close', (exitCode) => {
      resolveFn({ exitCode: exitCode ?? 1, stdout, stderr });
    });
    child.on('error', (err) => {
      resolveFn({ exitCode: 127, stdout: '', stderr: err.message });
    });
  });
}

async function commandExists(cmd) {
  const probe = process.platform === 'win32'
    ? await runSync('where', [cmd])
    : await runSync('command', ['-v', cmd]);
  return probe.exitCode === 0;
}

// Tool inventory: each entry has { name, installHint, optional }.
// The hint is a one-line copy-pasteable command that installs the tool
// on the most common platforms. If a hint differs across OSes, the
// note is plain text rather than a shell command.
const TOOLS = [
  { name: 'node',      installHint: 'install Node 18+ from nodejs.org', optional: false },
  { name: 'pnpm',      installHint: 'npm install -g pnpm@10.26.1', optional: false },
  { name: 'cargo',     installHint: 'install Rust via rustup.rs', optional: false },
  { name: 'gh',        installHint: 'install GitHub CLI from cli.github.com (winget install GitHub.cli on Windows; brew install gh on macOS)', optional: false },
  { name: 'typos',     installHint: 'cargo install typos-cli', optional: true },
  { name: 'actionlint',installHint: 'install actionlint from github.com/rhysd/actionlint (or `go install github.com/rhysd/actionlint/cmd/actionlint@latest`)', optional: true },
  { name: 'pre-commit',installHint: 'pip install pre-commit (or pipx install pre-commit)', optional: true },
];

function checkNodeVersion() {
  const m = /^v(\d+)\./.exec(process.version);
  const major = m ? Number(m[1]) : 0;
  if (major < 18) {
    console.error(`✗ Node ${process.version} is too old. Need 18+.`);
    console.error('  install Node 18+ from nodejs.org');
    return false;
  }
  console.log(`✓ Node ${process.version}`);
  return true;
}

async function maybeInstallPreCommitHook() {
  const hasPreCommit = await commandExists('pre-commit');
  if (!hasPreCommit) {
    console.log('⊘ pre-commit not on PATH — skipping `pre-commit install`. Hook integration via .pre-commit-config.yaml requires it.');
    console.log('  pip install pre-commit (or pipx install pre-commit)');
    return;
  }
  // Idempotent: pre-commit install creates .git/hooks/pre-commit; running
  // twice doesn't hurt and exits 0.
  const result = await runSync('pre-commit', ['install']);
  if (result.exitCode === 0) {
    console.log('✓ pre-commit hook installed');
  } else {
    console.log('✗ pre-commit install failed:');
    console.log(result.stderr.trim() || result.stdout.trim());
  }
}

async function inventoryTools() {
  console.log('\nTool inventory:');
  let missingRequired = 0;
  for (const tool of TOOLS) {
    if (tool.name === 'node') continue; // already checked
    const installed = await commandExists(tool.name);
    const sym = installed ? '✓' : (tool.optional ? '⊘' : '✗');
    const tag = tool.optional && !installed ? ' (optional, gauntlet will skip)' : '';
    console.log(`${sym} ${tool.name}${tag}`);
    if (!installed && !tool.optional) {
      missingRequired += 1;
      console.log(`    install: ${tool.installHint}`);
    } else if (!installed && tool.optional) {
      console.log(`    install (optional): ${tool.installHint}`);
    }
  }
  return missingRequired;
}

async function main() {
  console.log('preflight setup — bridge_to_nowhere monorepo\n');

  if (!existsSync(resolve(REPO_ROOT, '.git'))) {
    console.error('✗ Not in a git repo (no .git/ at expected root).');
    return 2;
  }
  if (!existsSync(resolve(REPO_ROOT, 'scripts', 'preflight.mjs'))) {
    console.error('✗ scripts/preflight.mjs not found at repo root.');
    return 2;
  }
  console.log('✓ git repo + preflight primitive found');

  if (!checkNodeVersion()) {
    return 1;
  }

  await maybeInstallPreCommitHook();
  const missing = await inventoryTools();

  console.log('\nNext steps:');
  console.log('  - Run `node scripts/preflight.mjs --scope=changed` to verify routing.');
  console.log('  - Optionally invoke `/preflight` from Claude Code for a manual mid-task check.');
  console.log('  - The gauntlet auto-fires per task inside multi-version-execution chains (Step 4a).');
  if (missing > 0) {
    console.log(`\n⚠ ${missing} required tool(s) missing. Install them above before relying on the local gauntlet; the CI gate (.github/workflows/preflight.yml) catches issues regardless.`);
  }

  // We don't fail on missing optional tools — the gauntlet handles their
  // absence via the ⊘ skip marker. Hard fail only on Node version.
  return 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error('setup-preflight: unexpected error');
    console.error(err);
    process.exit(2);
  },
);
