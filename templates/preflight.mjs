#!/usr/bin/env node
// preflight.mjs — per-task tool gauntlet (tooling-floor reference impl).
//
// Usage:
//   node scripts/preflight.mjs                      (default: --scope=changed)
//   node scripts/preflight.mjs --scope=staged       (pre-commit context)
//   node scripts/preflight.mjs --scope=all          (full-tree verify)
//   node scripts/preflight.mjs --scope=fast-tests   (opt-in: vitest, prettier-check, etc.)
//   node scripts/preflight.mjs --verbose            (full output even on success)
//   node scripts/preflight.mjs --diagnose           (print resolved routing; don't run)
//   node scripts/preflight.mjs --json               (structured output, schemaVersion=1)
//
// Three callers wire to this primitive (build once, wire thrice):
//   1. multi-version-execution skill Step 4a — auto-fires per task during MVE chains
//   2. /preflight slash command — manual mid-work check (any context)
//   3. .pre-commit-config.yaml — commit-time backstop
//
// Server-side gate: .github/workflows/preflight.yml runs this on every PR
// + push to main (the bypass-proof safety net for cloud agents).
//
// Adoption: customize the ROUTING and FAST_TESTS_ROUTING tables below
// (clearly marked in a CUSTOMIZE section). Add/remove tool definitions
// in toolDef() to match. The rest of the script is generic.
//
// Methodology + math: see https://github.com/robigewii/tooling-floor —
// docs/per-task-verification.md.
//
// Output discipline:
//   ✓ tool-name (1.2s)              one line on success
//   ✗ tool-name (3.4s)              one line on failure, full output above
//   ⊘ tool-name (not installed)     one line on missing tool, NOT a failure
//   preflight: 4/5 passed in 12.3s  final summary
//
// Exit semantics: 0 if all pass (or all skipped), 1 if any fail.

import { spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, appendFileSync, mkdirSync } from 'node:fs';
import { resolve, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// Resolve monorepo root from this script's location (scripts/preflight.mjs).
const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');

// ─── arg parsing ───────────────────────────────────────────────────

function parseArgs(argv) {
  const args = {
    scope: 'changed',
    verbose: false,
    help: false,
    json: false,
    diagnose: false,
    // 180s default per-tool timeout. Empirical from a Tauri+Rust
    // monorepo: cold `cargo check` on a ~376-crate workspace can
    // exceed 60s; warm is well under 30s. 180s gives ~3× warm-run
    // headroom while still killing truly-stuck tools before they eat
    // the per-task budget. Per-call overrides via --timeout=<sec>.
    // Tune for your project's slowest tool's cold-run cost.
    timeout: 180,
    totalTimeout: 600,
  };
  for (const a of argv.slice(2)) {
    if (a === '--help' || a === '-h') args.help = true;
    else if (a === '--verbose' || a === '-v') args.verbose = true;
    else if (a === '--json') args.json = true;
    else if (a === '--diagnose') args.diagnose = true;
    else if (a.startsWith('--scope=')) args.scope = a.slice('--scope='.length);
    else if (a.startsWith('--timeout=')) args.timeout = Number(a.slice('--timeout='.length));
    else if (a.startsWith('--total-timeout=')) args.totalTimeout = Number(a.slice('--total-timeout='.length));
    else if (a === '--scope') {
      console.error('preflight: --scope requires =VALUE form (e.g. --scope=staged)');
      process.exit(2);
    }
  }
  // v0.2 adds 'fast-tests' as an opt-in scope superset of 'changed'.
  if (!['changed', 'staged', 'all', 'fast-tests'].includes(args.scope)) {
    console.error(`preflight: unknown scope "${args.scope}" — expected changed|staged|all|fast-tests`);
    process.exit(2);
  }
  if (!Number.isFinite(args.timeout) || args.timeout <= 0) {
    console.error(`preflight: --timeout must be a positive number (got "${args.timeout}")`);
    process.exit(2);
  }
  if (!Number.isFinite(args.totalTimeout) || args.totalTimeout <= 0) {
    console.error(`preflight: --total-timeout must be a positive number (got "${args.totalTimeout}")`);
    process.exit(2);
  }
  return args;
}

function printHelp() {
  console.log(`preflight — per-task tool gauntlet

Usage:
  node scripts/preflight.mjs [--scope=changed|staged|all|fast-tests] [flags]

Flags:
  --scope=<value>          changed|staged|all|fast-tests (default: changed)
  --verbose, -v            full output even on success
  --json                   structured JSON output to stdout (schemaVersion=1)
  --diagnose               print resolved routing table; do not run tools
  --timeout=<sec>          per-tool timeout (default: 180)
  --total-timeout=<sec>    overall wall-clock cap (default: 600)
  --help, -h               this help

Routes changed files to the relevant linters/typecheckers/etc., runs
them in parallel with --quiet flags, and reports a 1-line summary per
tool. Fail-fast at the chain level (exit 1 if any tool fails) but
runs ALL tools so you see every failure category in one pass.

Scopes:
  changed  (default)  files modified in the working tree (vs HEAD) + staged
  staged              only files staged for commit (pre-commit context)
  all                 every tracked file (full-tree verify, slow)

Tools (skipped if not installed):
  tsc, eslint, cargo check + clippy, actionlint, typos
`);
}

// ─── git helpers ───────────────────────────────────────────────────

function runSync(cmd, args, opts = {}) {
  // timeoutMs: kill the child if it exceeds the budget. On kill, exitCode
  // resolves to 124 (POSIX timeout convention) with whatever stdout/stderr
  // accumulated. v0.2 — gauntlet timeout discipline (T1).
  const { timeoutMs, ...spawnOpts } = opts;
  // On Windows, .cmd/.bat/.ps1 shims (pnpm, npm, tsc-via-pnpm-exec) need
  // shell resolution via cmd.exe + PATHEXT. Node 24's DEP0190 deprecates
  // `spawn(cmd, [args...], { shell: true })` because it doesn't escape
  // args; the recommended pattern is `spawn(<single string>, { shell:
  // true })`. Args here are closure-bound from the routing table (not user
  // input) but we follow the recommended pattern for forward-compat.
  let spawnCmd = cmd;
  let spawnArgs = args;
  let useShell = false;
  if (process.platform === 'win32' && !spawnOpts.shell) {
    useShell = true;
    // Quote each arg conservatively for cmd.exe; double-quote any arg
    // containing whitespace, equals, or semicolons. Repo paths can have
    // spaces (e.g. "temptablevalidator/dynamic sql/") but routing-table
    // tool args don't currently carry such paths — quoting is defense.
    const quote = (a) => /[\s=;<>|&^]/.test(String(a)) ? `"${String(a).replace(/"/g, '\\"')}"` : String(a);
    spawnCmd = [cmd, ...args.map(quote)].join(' ');
    spawnArgs = []; // empty — shell parses the joined string
  }
  const finalOpts = {
    cwd: REPO_ROOT,
    ...spawnOpts,
    shell: useShell || spawnOpts.shell || false,
  };
  return new Promise((resolveFn) => {
    const child = spawn(spawnCmd, spawnArgs, finalOpts);
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let timer;
    if (typeof timeoutMs === 'number' && timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        // SIGTERM first; SIGKILL after a short grace period if the child
        // doesn't exit. Some tools (cargo, tsc) catch SIGTERM and clean up.
        try { child.kill('SIGTERM'); } catch { /* ignore */ }
        setTimeout(() => {
          try { child.kill('SIGKILL'); } catch { /* ignore */ }
        }, 2000).unref();
      }, timeoutMs);
      timer.unref();
    }
    child.stdout?.on('data', (d) => (stdout += d.toString()));
    child.stderr?.on('data', (d) => (stderr += d.toString()));
    child.on('close', (exitCode) => {
      if (timer) clearTimeout(timer);
      if (timedOut) {
        resolveFn({ exitCode: 124, stdout, stderr, timedOut: true });
      } else {
        resolveFn({ exitCode: exitCode ?? 1, stdout, stderr, timedOut: false });
      }
    });
    child.on('error', (err) => {
      if (timer) clearTimeout(timer);
      resolveFn({ exitCode: 127, stdout: '', stderr: err.message, timedOut: false });
    });
  });
}

async function getChangedFiles(scope) {
  // 'fast-tests' is a superset of 'changed': same file resolution, plus
  // additional tools applied in selectTools. So we normalize here.
  const effective = scope === 'fast-tests' ? 'changed' : scope;
  if (effective === 'all') {
    const { stdout } = await runSync('git', ['ls-files']);
    return stdout.split('\n').filter(Boolean);
  }
  if (effective === 'staged') {
    const { stdout } = await runSync('git', ['diff', '--cached', '--name-only']);
    return stdout.split('\n').filter(Boolean);
  }
  // 'changed': working tree (vs HEAD) ∪ staged ∪ untracked
  const [wt, staged, untracked] = await Promise.all([
    runSync('git', ['diff', '--name-only', 'HEAD']),
    runSync('git', ['diff', '--cached', '--name-only']),
    runSync('git', ['ls-files', '--others', '--exclude-standard']),
  ]);
  const set = new Set();
  for (const r of [wt, staged, untracked]) {
    for (const f of r.stdout.split('\n')) {
      if (f) set.add(f);
    }
  }
  return [...set];
}

// ─── path matching ─────────────────────────────────────────────────

// Lightweight glob. Supports **, *, {a,b} alternation. Sufficient for
// the routing table; not a full minimatch implementation.
function globToRegex(glob) {
  let re = '';
  let i = 0;
  while (i < glob.length) {
    const c = glob[i];
    if (c === '*') {
      if (glob[i + 1] === '*') {
        // ** matches across path separators (zero or more chars including /)
        re += '.*';
        i += 2;
        if (glob[i] === '/') i++; // consume trailing /
      } else {
        re += '[^/]*';
        i++;
      }
    } else if (c === '{') {
      const end = glob.indexOf('}', i);
      if (end === -1) {
        re += '\\{';
        i++;
      } else {
        const alts = glob.slice(i + 1, end).split(',');
        re += '(?:' + alts.map((a) => a.replace(/[.+^$|()\[\]\\]/g, '\\$&')).join('|') + ')';
        i = end + 1;
      }
    } else if (/[.+^$|()\[\]\\]/.test(c)) {
      re += '\\' + c;
      i++;
    } else if (c === '?') {
      re += '[^/]';
      i++;
    } else {
      re += c;
      i++;
    }
  }
  return new RegExp('^' + re + '$');
}

function matchesAny(file, globs) {
  return globs.some((g) => globToRegex(g).test(file));
}

// ─── routing tables ────────────────────────────────────────────────

// ─── CUSTOMIZE FOR YOUR PROJECT ────────────────────────────────────
//
// The two routing tables below are how preflight knows which tools to
// run for which file changes. Replace the example workspaces with your
// own. The tool TAGS (left of the `:`) must match the tool definitions
// in toolDef() below — adjust both in lockstep.
//
// Default routing — applied to every preflight run. Each entry: globs
// that, when matched by a changed file, contribute the listed tool
// tags to the run-set. Tools are deduplicated; each runs at most once
// per invocation regardless of how many files matched it.
const ROUTING = [
  // EXAMPLE — typescript monorepo workspace + apps:
  //   { globs: ['packages/**/*.{ts,tsx}'], tools: ['tsc:monorepo', 'eslint:monorepo'] },
  //   { globs: ['apps/web/**/*.{ts,tsx}'],  tools: ['tsc:web', 'eslint:web'] },
  //   { globs: ['apps/api/**/*.{ts,tsx}'],  tools: ['tsc:api', 'eslint:api'] },
  //
  // EXAMPLE — Rust workspaces:
  //   { globs: ['src-tauri/**/*.rs'],   tools: ['cargo-check:tauri'] },
  //   { globs: ['cli/src/**/*.rs'],     tools: ['cargo-check:cli'] },
  //
  // Universal rules (keep as-is unless you have a reason):
  { globs: ['.github/workflows/*.{yml,yaml}'], tools: ['actionlint'] },
  // Universal: any non-binary text file → typos. Cheap to run; high-signal.
  { globs: ['**/*'], tools: ['typos'] },
];

// Opt-in routing — only applied when --scope=fast-tests is set. These
// tools have higher runtime variance (vitest, knip) or are still in
// calibration baseline (per ESLint-adoption "start with a baseline,
// not with fixes" lesson). Ratchet calibrated tools into the default
// ROUTING above once their finding-count baseline drains.
const FAST_TESTS_ROUTING = [
  // EXAMPLE — vitest per workspace, prettier-check, knip, markdownlink:
  //   { globs: ['apps/web/**/*.{ts,tsx}'],     tools: ['vitest:web'] },
  //   { globs: ['packages/**/*.{ts,tsx}'],     tools: ['vitest:monorepo'] },
  //   { globs: ['**/*.{ts,tsx,js,jsx,json,md,yml,yaml}'], tools: ['prettier:check'] },
  //   { globs: ['apps/web/**/*.{ts,tsx}'],     tools: ['knip:web'] },
  { globs: ['**/*.md'], tools: ['markdown-link-check'] },
];

// v0.2 / GA11: pre-routing filter. Generated artifacts and binaries should
// never reach the routing table — even though existing tools' configs
// (typos extend-exclude, eslint .gitignore-aware, etc.) re-exclude them.
// Defense-in-depth + makes the filter visible in one place.
const GENERATED_PATH_PATTERNS = [
  /(^|\/)dist\//,
  /(^|\/)build\//,
  /(^|\/)\.next\//,
  /(^|\/)\.turbo\//,
  /(^|\/)\.svelte-kit\//,
  /(^|\/)target\//,
  /(^|\/)node_modules\//,
  /(^|\/)gen\//, // Tauri-generated schema dumps
  /(^|\/)coverage\//,
  /\.lock$/,
  /\.tsbuildinfo$/,
  /(^|\/)\.eslintcache$/,
  /(^|\/)pnpm-lock\.yaml$/,
  /(^|\/)package-lock\.json$/,
  /(^|\/)yarn\.lock$/,
  /(^|\/)Cargo\.lock$/,
];

function isGeneratedPath(file) {
  return GENERATED_PATH_PATTERNS.some((re) => re.test(file));
}

// Caller must have already applied isGeneratedPath filter (see main()).
// selectTools is the routing-only step; filtering lives in one place to
// avoid double-application costs and ambiguous responsibility.
//
// scope === 'fast-tests' adds the FAST_TESTS_ROUTING tools on top of
// the default. Other scopes use only the default ROUTING.
function selectTools(files, scope) {
  const tables = scope === 'fast-tests' ? [...ROUTING, ...FAST_TESTS_ROUTING] : ROUTING;
  const tagsSet = new Set();
  for (const f of files) {
    for (const row of tables) {
      if (matchesAny(f, row.globs)) {
        for (const t of row.tools) tagsSet.add(t);
      }
    }
  }
  return [...tagsSet];
}

// ─── tools ──────────────────────────────────────────────────────────

// Each tool is `{ name, available, run }`. `available()` returns a
// Promise<boolean> — true if the tool's binary is installed; false
// triggers the ⊘ skip log line.

// Cache results so repeated probes (multiple tsc:* / eslint:* tags both
// asking about pnpm) only spawn once. Module-level for lifetime of one
// preflight invocation.
const commandExistsCache = new Map();

async function commandExists(cmd) {
  if (commandExistsCache.has(cmd)) return commandExistsCache.get(cmd);
  // Use `where` (Windows) / `command -v` (POSIX) for unambiguous
  // detection. The previous `cmd --version` probe was unreliable on
  // Windows because cmd.exe returns exit 1 for "not recognized" — same
  // exit code as some tools' valid --version output (e.g. eslint v9 on
  // certain failure paths). `where`/`command -v` returns 0 only when
  // the binary actually resolves on PATH.
  const probe = process.platform === 'win32'
    ? await runSync('where', [cmd])
    : await runSync('command', ['-v', cmd]);
  const installed = probe.exitCode === 0;
  commandExistsCache.set(cmd, installed);
  return installed;
}

// ─── CUSTOMIZE: tool definitions ───────────────────────────────────
//
// Map each tool TAG (used in ROUTING / FAST_TESTS_ROUTING above) to a
// runner. The runner returns Promise<{exitCode, stdout, stderr,
// timedOut}> via runSync(cmd, args, opts).
//
// Each tool definition is `{ name, available(), run(opts) }`. Customize
// the maps below for your project's pnpm package names and Cargo
// manifest paths.
//
// Reference patterns (uncomment + edit):

// PNPM_TS_PACKAGES — pnpm filter targets keyed by tag suffix.
// Add entries as you add tsc:<x> / eslint:<x> / vitest:<x> tags
// to ROUTING / FAST_TESTS_ROUTING.
const PNPM_TS_PACKAGES = {
  // 'web': 'my-web-app',       // tag tsc:web → pnpm --filter my-web-app exec tsc
  // 'api': 'my-api',
  // 'monorepo': '@my-org/...',  // useful if you have a monorepo-wide tsc target
};

// CARGO_MANIFESTS — Cargo.toml paths keyed by tag suffix.
// Add entries as you add cargo-check:<x> tags to ROUTING.
const CARGO_MANIFESTS = {
  // 'tauri': 'src-tauri/Cargo.toml',
  // 'cli':   'cli/Cargo.toml',
};

function toolDef(tag, files) {
  // tsc per-package: pnpm --filter <pkg> exec tsc --noEmit
  if (tag.startsWith('tsc:')) {
    const key = tag.slice(4);
    const pkg = PNPM_TS_PACKAGES[key];
    if (!pkg) {
      return missingPackageMappingTool(tag, 'PNPM_TS_PACKAGES');
    }
    // Special-case: if your pnpm filter resolves to multiple packages
    // (e.g., 'monorepo' → './my-monorepo/...'), use a different filter
    // shape. Edit this branch to match your monorepo's typecheck
    // strategy. The default below assumes one filter target per tag.
    return {
      name: tag,
      available: () => commandExists('pnpm'),
      run: (opts) => runSync('pnpm', ['--filter', pkg, 'exec', 'tsc', '--noEmit'], opts),
    };
  }
  if (tag.startsWith('eslint:')) {
    const key = tag.slice(7);
    const pkg = PNPM_TS_PACKAGES[key];
    if (!pkg) {
      return missingPackageMappingTool(tag, 'PNPM_TS_PACKAGES');
    }
    return {
      name: tag,
      available: () => commandExists('pnpm'),
      run: (opts) => runSync('pnpm', ['--filter', pkg, 'exec', 'eslint', '--cache', '--quiet', '.'], opts),
    };
  }
  if (tag.startsWith('cargo-check:')) {
    const key = tag.slice('cargo-check:'.length);
    const manifest = CARGO_MANIFESTS[key];
    if (!manifest) {
      return missingPackageMappingTool(tag, 'CARGO_MANIFESTS');
    }
    return {
      name: tag,
      available: () => commandExists('cargo'),
      run: (opts) => runSync('cargo', ['check', '--manifest-path', manifest, '--message-format=short'], opts),
    };
  }
  if (tag === 'actionlint') {
    return {
      name: tag,
      available: () => commandExists('actionlint'),
      run: (opts) => runSync('actionlint', files.filter((f) => /\.github\/workflows\/.+\.ya?ml$/.test(f)), opts),
    };
  }
  if (tag === 'typos') {
    return {
      name: tag,
      available: () => commandExists('typos'),
      // Run typos with no args = uses _typos.toml at cwd, scans the whole
      // tree honoring the exclude list. Faster than passing individual
      // files because typos's own scanning is highly optimized and the
      // exclude list applies cleanly.
      run: (opts) => runSync('typos', [], opts),
    };
  }
  // vitest per workspace (fast-tests scope).
  if (tag.startsWith('vitest:')) {
    const key = tag.slice('vitest:'.length);
    const pkg = PNPM_TS_PACKAGES[key];
    if (!pkg) {
      return missingPackageMappingTool(tag, 'PNPM_TS_PACKAGES');
    }
    return {
      name: tag,
      available: () => commandExists('pnpm'),
      // --reporter=dot keeps output to one char per test (`.` pass / `F`
      // fail). Output stays under control even with hundreds of tests.
      // --run forces non-watch mode regardless of vitest's default.
      run: (opts) => runSync('pnpm', ['--filter', pkg, 'exec', 'vitest', 'run', '--reporter=dot'], opts),
    };
  }
  // prettier-check (universal text-format gate, calibration tier).
  if (tag === 'prettier:check') {
    return {
      name: tag,
      available: () => commandExists('pnpm'),
      // --check exits 1 on diff (don't write); we run it via pnpm to
      // pick up the workspace-installed prettier version.
      run: (opts) => runSync('pnpm', ['exec', 'prettier', '--check', '--ignore-unknown', '.'], opts),
    };
  }
  // knip (TS dead-code, calibration tier). Edit the --filter target
  // for your project's main TS app/package.
  if (tag.startsWith('knip:')) {
    const key = tag.slice('knip:'.length);
    const pkg = PNPM_TS_PACKAGES[key];
    if (!pkg) {
      return missingPackageMappingTool(tag, 'PNPM_TS_PACKAGES');
    }
    return {
      name: tag,
      available: () => commandExists('pnpm'),
      run: (opts) => runSync('pnpm', ['--filter', pkg, 'exec', 'knip', '--reporter', 'compact'], opts),
    };
  }
  // markdown-link-check on changed .md files (calibration tier).
  if (tag === 'markdown-link-check') {
    return {
      name: tag,
      available: () => commandExists('markdown-link-check'),
      // Lenient mode by default: only fails on local broken refs;
      // external link rot is high-noise low-signal. To check external
      // links, swap in `--config <strict-config-path>`.
      run: (opts) => runSync('markdown-link-check', files.filter((f) => f.endsWith('.md')), opts),
    };
  }
  throw new Error(`preflight: unknown tool tag "${tag}" — add a definition in toolDef()`);
}

// Helper: return a "tool" that fails fast with a clear configuration
// error when a tag references a key that isn't in the package map. Per
// M16 (silent acceptance is the default — fail loudly): better to
// surface the routing-config gap immediately than to skip silently.
function missingPackageMappingTool(tag, mapName) {
  return {
    name: tag,
    available: () => Promise.resolve(true),
    run: () => Promise.resolve({
      exitCode: 2,
      stdout: '',
      stderr: `preflight: tag "${tag}" has no entry in ${mapName} — add the package mapping in scripts/preflight.mjs`,
      timedOut: false,
    }),
  };
}

// ─── workspace discovery ───────────────────────────────────────────

/**
 * T7 / GA7: discover authoritative workspace declarations and validate
 * the static routing covers them. Per M16 (build-tool directives need
 * post-build verification — silent acceptance is the default), the
 * discovery FAILS LOUDLY when a declared workspace has no matching
 * routing rule.
 *
 * Returns: { pnpm: string[], cargo: string[], gaps: string[] }
 *   - pnpm: workspace member dirs from pnpm-workspace.yaml (resolved
 *     glob patterns to actual existing paths).
 *   - cargo: dirs containing Cargo.toml (depth-bounded walk).
 *   - gaps: human-readable strings describing routing gaps. Empty array
 *     means clean.
 */
function discoverWorkspaces() {
  const pnpm = [];
  const cargo = [];
  const gaps = [];

  // pnpm-workspace.yaml — minimal YAML parse: we need only `packages: [...]`
  // entries. Avoids adding a yaml dep for one shape.
  const pnpmYamlPath = resolve(REPO_ROOT, 'pnpm-workspace.yaml');
  if (existsSync(pnpmYamlPath)) {
    const yaml = readFileSync(pnpmYamlPath, 'utf-8');
    const lines = yaml.split('\n');
    let inPackages = false;
    for (const raw of lines) {
      const line = raw.trim();
      if (line.startsWith('packages:')) {
        inPackages = true;
        continue;
      }
      if (inPackages) {
        if (line.startsWith('-')) {
          // pattern entry: - "paracortex-terminal" | - "paracortex_reader/apps/*"
          const pattern = line.slice(1).trim().replace(/^["']|["']$/g, '');
          if (pattern.includes('*')) {
            // Expand glob like "paracortex_reader/apps/*" → all subdirs.
            const base = pattern.replace(/\/\*$/, '');
            const baseAbs = resolve(REPO_ROOT, base);
            if (existsSync(baseAbs)) {
              try {
                const entries = readdirSync(baseAbs);
                for (const entry of entries) {
                  const sub = resolve(baseAbs, entry);
                  if (existsSync(sub) && statSync(sub).isDirectory()) {
                    pnpm.push(`${base}/${entry}`);
                  }
                }
              } catch {
                // ignore — we'll surface a gap if the base isn't routable
              }
            }
          } else {
            pnpm.push(pattern);
          }
        } else if (line && !line.startsWith('#') && !line.startsWith('-')) {
          // next top-level key — stop scanning packages
          inPackages = false;
        }
      }
    }
  }

  // Cargo.toml walk — depth-bounded, skips target/ and node_modules/.
  // We don't parse the workspace [members] section because each
  // sub-Cargo.toml itself declares its own crate; preflight cares about
  // having a Cargo.toml available to `cargo check --manifest-path`.
  const cargoPaths = walkCargoTomls(REPO_ROOT, 4);
  for (const p of cargoPaths) {
    cargo.push(relative(REPO_ROOT, p).split('\\').join('/'));
  }

  // Validate routing coverage.
  // For each pnpm workspace: there should be at least one ROUTING rule
  // whose glob matches `<pnpm-path>/**/*.{ts,tsx}` (or .js/.jsx).
  const allRoutes = [...ROUTING, ...FAST_TESTS_ROUTING];
  for (const ws of pnpm) {
    const probe = `${ws}/src/example.ts`;
    const matched = allRoutes.some((row) => matchesAny(probe, row.globs));
    if (!matched) {
      gaps.push(`pnpm workspace "${ws}" has no routing rule matching its TS sources`);
    }
  }
  // For each Cargo.toml: there should be at least one ROUTING rule
  // matching `<dir>/src/lib.rs`.
  for (const c of cargo) {
    const dir = c.replace(/\/Cargo\.toml$/, '');
    const probe = `${dir}/src/lib.rs`;
    const matched = allRoutes.some((row) => matchesAny(probe, row.globs));
    if (!matched) {
      gaps.push(`Cargo manifest "${c}" has no routing rule matching its Rust sources`);
    }
  }

  return { pnpm, cargo, gaps };
}

// Recursive Cargo.toml walker — sync, depth-bounded. Returns absolute
// paths to Cargo.toml files within `root`, skipping target/ and
// node_modules/ subtrees.
function walkCargoTomls(root, maxDepth) {
  const out = [];
  function walk(dir, depth) {
    if (depth > maxDepth) return;
    let entries;
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const e of entries) {
      const full = resolve(dir, e);
      if (e === 'Cargo.toml') {
        out.push(full);
        continue;
      }
      if (e === 'target' || e === 'node_modules' || e.startsWith('.')) continue;
      try {
        const stat = statSync(full);
        if (stat.isDirectory()) walk(full, depth + 1);
      } catch {
        // ignore stat failures (broken symlinks, perm denied, etc.)
      }
    }
  }
  walk(root, 0);
  return out;
}

function printDiagnose() {
  const ws = discoverWorkspaces();
  console.log('preflight — routing diagnose\n');
  console.log('Discovered pnpm workspace members:');
  for (const p of ws.pnpm) console.log(`  ${p}`);
  console.log('\nDiscovered Cargo manifests:');
  for (const c of ws.cargo) console.log(`  ${c}`);
  console.log('\nStatic routing rules (default scope):');
  for (const row of ROUTING) {
    console.log(`  ${row.globs.join(', ')} → [${row.tools.join(', ')}]`);
  }
  console.log('\nFast-tests routing rules (--scope=fast-tests):');
  for (const row of FAST_TESTS_ROUTING) {
    console.log(`  ${row.globs.join(', ')} → [${row.tools.join(', ')}]`);
  }
  if (ws.gaps.length > 0) {
    console.log('\n⚠ Routing-coverage gaps:');
    for (const g of ws.gaps) console.log(`  ${g}`);
    console.log('\nFix: add a routing rule in scripts/preflight.mjs for each gap.');
  } else {
    console.log('\n✓ All discovered workspaces have routing coverage.');
  }
}

// ─── main ──────────────────────────────────────────────────────────

async function runOneTool(tool, verbose, timeoutSec) {
  const start = Date.now();
  if (!(await tool.available())) {
    return {
      name: tool.name,
      status: 'skip',
      durationMs: Date.now() - start,
      summary: 'not installed',
      output: '',
    };
  }
  // Per-tool timeout (T1 / GA8). 60s default gives ~4× headroom over the
  // observed 12.9s cargo-check-terminal cold compile from the v0.1 smoke
  // test. Tools that need longer can be exempted at the call site by
  // passing a larger timeoutMs; v0.2 keeps a single global default.
  const { exitCode, stdout, stderr, timedOut } = await tool.run({ timeoutMs: timeoutSec * 1000 });
  const durationMs = Date.now() - start;
  const output = (stdout + stderr).trim();
  if (timedOut) {
    return {
      name: tool.name,
      status: 'fail',
      durationMs,
      summary: `timed out at ${timeoutSec}s`,
      output,
    };
  }
  if (exitCode === 0) {
    return {
      name: tool.name,
      status: 'pass',
      durationMs,
      summary: '',
      output: verbose ? output : '',
    };
  }
  return {
    name: tool.name,
    status: 'fail',
    durationMs,
    summary: '',
    output,
  };
}

function formatDuration(ms) {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function symbolFor(status) {
  switch (status) {
    case 'pass': return '✓'; // ✓
    case 'fail': return '✗'; // ✗
    case 'skip': return '⊘'; // ⊘
    default: return '?';
  }
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    printHelp();
    return 0;
  }

  // Sanity: must run from a repo (or at least one with a .git dir).
  if (!existsSync(resolve(REPO_ROOT, '.git'))) {
    console.error('preflight: no .git directory at repo root — run from inside a git repo.');
    return 2;
  }

  // T7 — --diagnose flag prints the resolved routing table and exits.
  // No tool invocations.
  if (args.diagnose) {
    printDiagnose();
    return 0;
  }

  const start = Date.now();
  const files = await getChangedFiles(args.scope);
  if (files.length === 0) {
    if (!args.json) console.log(`preflight: no files in scope=${args.scope} — nothing to verify.`);
    if (args.json) {
      writeJsonReport({
        schemaVersion: 1,
        scope: args.scope,
        tools: [],
        summary: { passed: 0, failed: 0, skipped: 0, wallMs: 0 },
        note: 'no files in scope',
      });
    }
    appendTelemetry({ scope: args.scope, summary: { passed: 0, failed: 0, skipped: 0, wallMs: 0 }, tools: [] });
    return 0;
  }

  // Apply the generated-files filter once, here. Both selectTools and
  // toolDef should see the filtered list so tools like actionlint that
  // iterate over `files` to build CLI args don't include skip-able paths.
  const filteredFiles = files.filter((f) => !isGeneratedPath(f));
  const filteredCount = files.length - filteredFiles.length;

  const tags = selectTools(filteredFiles, args.scope);
  if (tags.length === 0) {
    const dropped = filteredCount > 0 ? ` (${filteredCount} generated path(s) filtered)` : '';
    console.log(`preflight: ${files.length} file(s) in scope${dropped}, but none matched a tool route.`);
    return 0;
  }

  const tools = tags.map((tag) => toolDef(tag, filteredFiles));
  const results = await Promise.all(
    tools.map((t) => runOneTool(t, args.verbose, args.timeout)),
  );

  const wallMs = Date.now() - start;
  const passed = results.filter((r) => r.status === 'pass').length;
  const failed = results.filter((r) => r.status === 'fail').length;
  const skipped = results.filter((r) => r.status === 'skip').length;

  // T8 — --json output mode (schemaVersion=1).
  if (args.json) {
    writeJsonReport({
      schemaVersion: 1,
      scope: args.scope,
      tools: results.map((r) => ({
        name: r.name,
        status: r.status,
        durationMs: r.durationMs,
        summary: r.summary,
        output: r.output,
      })),
      summary: { passed, failed, skipped, wallMs },
    });
  } else {
    // Human-readable mode: failure outputs first (above summary).
    for (const r of results) {
      if (r.status === 'fail' && r.output) {
        console.log(`\n── ${r.name} output ──`);
        console.log(r.output);
      }
    }
    // 1-line summary per tool.
    console.log('');
    for (const r of results) {
      const sym = symbolFor(r.status);
      const dur = formatDuration(r.durationMs);
      const detail = r.summary ? ` (${r.summary})` : '';
      console.log(`${sym} ${r.name} (${dur})${detail}`);
    }
    const wall = formatDuration(wallMs);
    console.log(`\npreflight: ${passed}/${results.length} passed${skipped ? ` (${skipped} skipped)` : ''} in ${wall}`);
  }

  // T8 / T10 — telemetry log: append one JSON line per run to
  // .git/preflight-log so chain-drain final reports + preflight-stats
  // can roll up gauntlet history. Best-effort: log-write failure
  // does not affect the gauntlet's exit code.
  appendTelemetry({
    scope: args.scope,
    summary: { passed, failed, skipped, wallMs },
    tools: results.map((r) => ({ name: r.name, status: r.status, durationMs: r.durationMs })),
  });

  return failed > 0 ? 1 : 0;
}

function writeJsonReport(report) {
  console.log(JSON.stringify(report, null, 2));
}

function appendTelemetry(entry) {
  try {
    const logDir = resolve(REPO_ROOT, '.git');
    if (!existsSync(logDir)) return; // gracefully skip if no .git/
    const logPath = resolve(logDir, 'preflight-log');
    const line = JSON.stringify({
      timestamp: new Date().toISOString(),
      ...entry,
    });
    appendFileSync(logPath, line + '\n');
  } catch {
    // Best-effort; never let telemetry block the gauntlet.
  }
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error('preflight: unexpected error');
    console.error(err);
    process.exit(2);
  },
);
