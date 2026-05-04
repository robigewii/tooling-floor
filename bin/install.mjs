#!/usr/bin/env node
// Install CLI for tooling-floor (Claude Code skill).
// Copies the skill into ~/.claude/skills/tooling-floor/ (or a custom target).
// Uses only Node built-ins. Cross-platform (Windows + macOS + Linux).

import { readdir, stat, mkdir, copyFile, access } from "node:fs/promises";
import { constants as fsConstants } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const VERSION = "1.1.0";
const SKILL_NAME = "tooling-floor";

// Items that exist in the package root but are dev artifacts, not skill content.
const SKIP_ENTRIES = new Set([
  ".git",
  ".github",
  "node_modules",
  "bin",
  "package.json",
  "package-lock.json",
  ".gitignore",
  ".markdownlint-cli2.jsonc",
  "CONTRIBUTING.md",
  "CODE_OF_CONDUCT.md",
]);

function parseArgs(argv) {
  const args = {
    help: false,
    version: false,
    upgrade: false,
    dryRun: false,
    target: null,
    withPreflight: false,
    repoRoot: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") args.help = true;
    else if (a === "--version" || a === "-v") args.version = true;
    else if (a === "--upgrade") args.upgrade = true;
    else if (a === "--dry-run") args.dryRun = true;
    else if (a === "--target") args.target = argv[++i];
    else if (a === "--with-preflight") args.withPreflight = true;
    else if (a === "--repo-root") args.repoRoot = argv[++i];
    else if (a === "install") {
      // accept "install" as a no-op subcommand for `npx tooling-floor install`
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return args;
}

function printHelp() {
  console.log(`tooling-floor v${VERSION}

Usage:
  tooling-floor [install] [options]
  npx tooling-floor [install] [options]

Options:
  --target <path>     Install target (default: ~/.claude/skills/tooling-floor/)
  --upgrade           Overwrite an existing install at the target
  --dry-run           Print what would be copied; do not write
  --with-preflight    ALSO copy the preflight tool gauntlet templates into
                      the current repo (or --repo-root <path>):
                        scripts/preflight.mjs
                        scripts/setup-preflight.mjs
                        scripts/preflight-stats.mjs
                        .github/workflows/preflight.yml
                        .vscode/settings.json
                        .vscode/tasks.json
                      You'll then customize scripts/preflight.mjs's
                      routing tables for your project's workspaces.
  --repo-root <path>  Where to copy preflight templates (default: cwd).
                      Only meaningful with --with-preflight.
  --version           Print version and exit
  --help              Show this message

After install, invoke the skill via /tooling-floor in Claude Code.`);
}

function defaultTarget() {
  return join(homedir(), ".claude", "skills", SKILL_NAME);
}

function packageRoot() {
  // bin/install.mjs lives at <package-root>/bin/install.mjs
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, "..");
}

async function exists(p) {
  try {
    await access(p, fsConstants.F_OK);
    return true;
  } catch {
    return false;
  }
}

async function copyTree(srcRoot, destRoot, plannedOps, dryRun) {
  const entries = await readdir(srcRoot, { withFileTypes: true });
  for (const entry of entries) {
    if (SKIP_ENTRIES.has(entry.name)) continue;
    const src = join(srcRoot, entry.name);
    const dest = join(destRoot, entry.name);
    if (entry.isDirectory()) {
      plannedOps.push({ kind: "mkdir", path: dest });
      if (!dryRun) await mkdir(dest, { recursive: true });
      await copyTree(src, dest, plannedOps, dryRun);
    } else if (entry.isFile()) {
      plannedOps.push({ kind: "copy", from: src, to: dest });
      if (!dryRun) await copyFile(src, dest);
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.help) {
    printHelp();
    process.exit(0);
  }
  if (args.version) {
    console.log(VERSION);
    process.exit(0);
  }

  const source = packageRoot();
  const target = args.target ? resolve(args.target) : defaultTarget();

  // Verify source has SKILL.md (sanity check we're really the package root).
  const skillMd = join(source, "SKILL.md");
  if (!(await exists(skillMd))) {
    console.error(`Error: source SKILL.md not found at ${skillMd}`);
    console.error("This usually means the package files were not laid out as expected.");
    process.exit(1);
  }

  // Pre-install check.
  const targetExists = await exists(target);
  if (targetExists && !args.upgrade && !args.dryRun) {
    console.error(`Error: already installed at ${target}.`);
    console.error("Use --upgrade to overwrite, or --target <path> to install elsewhere.");
    process.exit(1);
  }

  if (!args.dryRun) {
    try {
      await mkdir(target, { recursive: true });
    } catch (err) {
      console.error(`Error: cannot create target ${target}: ${err.message}`);
      process.exit(1);
    }
  }

  const plannedOps = [];
  try {
    await copyTree(source, target, plannedOps, args.dryRun);
  } catch (err) {
    console.error(`Error during copy: ${err.message}`);
    process.exit(1);
  }

  if (args.dryRun) {
    console.log(`[dry-run] Would install tooling-floor v${VERSION} from ${source} to ${target}`);
    for (const op of plannedOps) {
      if (op.kind === "mkdir") console.log(`[dry-run]   mkdir ${op.path}`);
      else console.log(`[dry-run]   copy  ${op.from} -> ${op.to}`);
    }
    console.log(`[dry-run] ${plannedOps.length} operation(s) planned. No changes written.`);
    process.exit(0);
  }

  console.log(`Installed tooling-floor v${VERSION} to ${target}.`);
  console.log("Invoke via /tooling-floor in Claude Code.");

  // --with-preflight: copy the gauntlet templates into the consuming
  // repo. Skipped silently if not requested.
  if (args.withPreflight) {
    const repoRoot = args.repoRoot ? resolve(args.repoRoot) : process.cwd();
    const templates = join(source, "templates");
    if (!(await exists(templates))) {
      console.error(`Warning: --with-preflight requested but templates/ not found in package at ${templates}.`);
      console.error("This usually means the npm package version is older than v1.1.0. Upgrade with `npm update -g tooling-floor`.");
      process.exit(0);
    }
    console.log(`\nCopying preflight templates to ${repoRoot}...`);
    const operations = [
      { from: "preflight.mjs",          to: "scripts/preflight.mjs" },
      { from: "setup-preflight.mjs",    to: "scripts/setup-preflight.mjs" },
      { from: "preflight-stats.mjs",    to: "scripts/preflight-stats.mjs" },
      { from: "preflight.yml",          to: ".github/workflows/preflight.yml" },
      { from: ".vscode/settings.json",  to: ".vscode/settings.json" },
      { from: ".vscode/tasks.json",     to: ".vscode/tasks.json" },
    ];
    let copiedCount = 0;
    let skippedCount = 0;
    for (const op of operations) {
      const src = join(templates, op.from);
      const dst = resolve(repoRoot, op.to);
      const dstDir = dirname(dst);
      if (await exists(dst) && !args.upgrade) {
        console.log(`  ⊘ ${op.to} (exists; --upgrade to overwrite)`);
        skippedCount++;
        continue;
      }
      if (args.dryRun) {
        console.log(`  [dry-run] copy ${src} -> ${dst}`);
        copiedCount++;
        continue;
      }
      await mkdir(dstDir, { recursive: true });
      await copyFile(src, dst);
      console.log(`  ✓ ${op.to}`);
      copiedCount++;
    }
    console.log(`\nPreflight templates: ${copiedCount} copied, ${skippedCount} skipped.`);
    if (copiedCount > 0) {
      console.log(`\nNext steps:`);
      console.log(`  1. Edit scripts/preflight.mjs's ROUTING + PNPM_TS_PACKAGES + CARGO_MANIFESTS for your workspaces.`);
      console.log(`  2. Append the snippet from ${join(templates, "pre-commit-snippet.yaml")} to your .pre-commit-config.yaml (if you use pre-commit).`);
      console.log(`  3. Run \`node scripts/preflight.mjs --diagnose\` to verify routing coverage.`);
      console.log(`  4. Document the gauntlet in your AGENTS.md / CLAUDE.md / equivalent.`);
    }
  }
}

main().catch((err) => {
  console.error(`Unexpected error: ${err.stack || err.message || err}`);
  process.exit(1);
});
