#!/usr/bin/env node
/**
 * Monotonic JS/Node looseness & syntax ratchet for tooling-floor.
 * Zero external dependencies.
 *
 * Usage:
 *   node scripts/check-js-looseness-ratchet.mjs [--base <git-ref>] [--json]
 */

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SELF_FILE = path.resolve(fileURLToPath(import.meta.url));
const ROOT = path.resolve(path.dirname(SELF_FILE), "..");
const SELF_REL = path.relative(ROOT, SELF_FILE).replaceAll("\\", "/");
const SCAN_DIRS = ["bin", "templates", "scripts"];
const EXTENSIONS = new Set([".mjs", ".js", ".cjs"]);
const IGNORE_DIRS = new Set(["node_modules", ".git", "dist"]);

export const RULES = [
  { key: "tsNocheck", pattern: /@ts-nocheck\b/g },
  { key: "tsIgnore", pattern: /@ts-ignore\b/g },
  { key: "eslintDisable", pattern: /eslint-disable(?:-next-line|-line)?\b/g },
  { key: "dynamicEval", pattern: /\b(?:eval|Function)\s*\(/g },
  { key: "emptyCatch", pattern: /catch\s*(?:\([^)]*\))?\s*\{\s*\}/g },
];

// Seeded to exact HEAD baseline; tighten monotonically as legacy looseness is removed.
const BASELINE_CEILINGS = {
  tsNocheck: 0,
  tsIgnore: 0,
  eslintDisable: 0,
  dynamicEval: 0,
  emptyCatch: 0,
};

function parseArgs(argv) {
  const args = { base: null, json: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--base" && argv[i + 1]) {
      args.base = argv[i + 1];
      i += 1;
    } else if (argv[i] === "--json") {
      args.json = true;
    }
  }
  return args;
}

export function emptyCounts() {
  return Object.fromEntries(RULES.map((r) => [r.key, 0]));
}

export function countInSource(source, totals = emptyCounts()) {
  for (const rule of RULES) {
    const matches = source.match(rule.pattern);
    if (matches) totals[rule.key] += matches.length;
  }
  return totals;
}

function walkFiles(dir, out) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (entry.isFile() && EXTENSIONS.has(path.extname(entry.name))) {
      out.push(full);
    }
  }
}

function scanWorkingTree() {
  const files = [];
  for (const rel of SCAN_DIRS) walkFiles(path.join(ROOT, rel), files);
  const filtered = files.filter(
    (f) => path.resolve(f) !== SELF_FILE && !f.endsWith(".test.mjs"),
  );
  const counts = emptyCounts();
  const syntaxErrors = [];
  for (const file of filtered) {
    countInSource(fs.readFileSync(file, "utf8"), counts);
    try {
      execFileSync(process.execPath, ["--check", file], {
        cwd: ROOT,
        stdio: ["ignore", "ignore", "pipe"],
      });
    } catch (err) {
      syntaxErrors.push({
        file: path.relative(ROOT, file),
        message: err.stderr ? String(err.stderr).trim() : String(err.message),
      });
    }
  }
  // Also syntax-check the ratchet script itself without counting its regex literals
  try {
    execFileSync(process.execPath, ["--check", SELF_FILE], {
      cwd: ROOT,
      stdio: ["ignore", "ignore", "pipe"],
    });
  } catch (err) {
    syntaxErrors.push({
      file: SELF_REL,
      message: err.stderr ? String(err.stderr).trim() : String(err.message),
    });
  }
  return { counts, fileCount: filtered.length, syntaxErrors };
}

function scanGitRef(baseRef) {
  if (!baseRef || /^0+$/.test(baseRef)) return null;
  try {
    const mergeBase = execFileSync("git", ["merge-base", baseRef, "HEAD"], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (!mergeBase) return null;

    const treeOut = execFileSync(
      "git",
      ["ls-tree", "-r", "--name-only", mergeBase, "--", ...SCAN_DIRS],
      { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    const paths = treeOut
      .split(/\r?\n/)
      .filter(Boolean)
      .filter((p) => p !== SELF_REL && !p.endsWith(".test.mjs"))
      .filter((p) => EXTENSIONS.has(path.extname(p)))
      .filter((p) => !p.split("/").some((seg) => IGNORE_DIRS.has(seg)));

    const counts = emptyCounts();
    for (const relPath of paths) {
      const content = execFileSync("git", ["show", `${mergeBase}:${relPath}`], {
        cwd: ROOT,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      countInSource(content, counts);
    }
    return { counts, fileCount: paths.length, mergeBase };
  } catch {
    return null;
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const current = scanWorkingTree();
  let mode = "baseline-ceiling";
  let limits = { ...BASELINE_CEILINGS };
  let baseCommit = null;

  if (args.base) {
    const baseScan = scanGitRef(args.base);
    if (baseScan) {
      mode = `git-monotonic(${args.base})`;
      limits = baseScan.counts;
      baseCommit = baseScan.mergeBase.slice(0, 12);
    } else if (!args.json) {
      console.warn(
        `[ratchet] warning: could not resolve --base ${args.base}; falling back to baseline ceilings`,
      );
    }
  }

  const regressions = [];
  for (const rule of RULES) {
    const curr = current.counts[rule.key];
    const max = limits[rule.key];
    if (curr > max) {
      regressions.push({ metric: rule.key, current: curr, allowed: max, delta: curr - max });
    }
  }

  const ok = regressions.length === 0 && current.syntaxErrors.length === 0;
  const report = {
    mode,
    baseCommit,
    filesScanned: current.fileCount,
    counts: current.counts,
    limits,
    syntaxErrors: current.syntaxErrors,
    regressions,
    ok,
  };

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(
      `[js-looseness-ratchet] mode=${mode} files=${current.fileCount}${baseCommit ? ` mergeBase=${baseCommit}` : ""}`,
    );
    for (const rule of RULES) {
      const curr = current.counts[rule.key];
      const max = limits[rule.key];
      const status = curr > max ? "FAIL" : curr < max ? "IMPROVED" : "OK";
      console.log(`  ${rule.key.padEnd(16)} ${String(curr).padStart(4)} / ${String(max).padStart(4)}  [${status}]`);
    }
    console.log(`  ${"syntaxErrors".padEnd(16)} ${String(current.syntaxErrors.length).padStart(4)} /    0  [${current.syntaxErrors.length === 0 ? "OK" : "FAIL"}]`);
  }

  if (!ok) {
    if (!args.json) {
      for (const se of current.syntaxErrors) {
        console.error(`[syntax-error] ${se.file}: ${se.message}`);
      }
      if (regressions.length > 0) {
        console.error(
          `[js-looseness-ratchet] FAILED: ${regressions.length} metric(s) increased above allowed ceiling.`,
        );
      }
    }
    process.exit(1);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === SELF_FILE) {
  main();
}
