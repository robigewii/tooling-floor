#!/usr/bin/env node
// preflight-stats.mjs — read .git/preflight-log and summarize gauntlet
// runs (T10 of v0.2 gap-closure plan).
//
// Usage:
//   node scripts/preflight-stats.mjs
//   pnpm preflight:stats
//
// The log format is one JSON line per run:
//   {"timestamp":"<ISO8601>","scope":"changed","summary":{"passed":4,
//    "failed":0,"skipped":1,"wallMs":5300},"tools":[{"name":"tsc:..",
//    "status":"pass","durationMs":1200}, ...]}
//
// Output sections:
//   1. Run count + window (oldest → newest timestamps).
//   2. Summary distribution (total runs, all-pass rate, failed-run rate).
//   3. Per-tool stats: invocations, pass rate, mean duration, P95.
//   4. Top failure shapes (which tool failed most + with what mean dur).
//   5. Slowest tools by mean duration (calibration signal).
//
// Exits 0 always — this is a reporter, not a gate.

import { existsSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, '..');
const LOG_PATH = resolve(REPO_ROOT, '.git', 'preflight-log');

function readLog() {
  if (!existsSync(LOG_PATH)) {
    console.log('preflight-stats: no log at .git/preflight-log — run preflight at least once first.');
    return [];
  }
  const raw = readFileSync(LOG_PATH, 'utf-8');
  const entries = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      entries.push(JSON.parse(line));
    } catch {
      // skip malformed lines (shouldn't happen but defensive)
    }
  }
  return entries;
}

function pct(n, d) {
  if (d === 0) return '—';
  return `${((n / d) * 100).toFixed(1)}%`;
}

function fmtMs(ms) {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function p95(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.floor(sorted.length * 0.95);
  return sorted[Math.min(idx, sorted.length - 1)];
}

function main() {
  const entries = readLog();
  if (entries.length === 0) return 0;

  console.log(`preflight-stats — bridge_to_nowhere\n`);
  console.log(`Log entries: ${entries.length}`);
  console.log(`Window: ${entries[0].timestamp} → ${entries[entries.length - 1].timestamp}\n`);

  // Run-level distribution.
  const allPassRuns = entries.filter((e) => e.summary && e.summary.failed === 0).length;
  const failedRuns = entries.filter((e) => e.summary && e.summary.failed > 0).length;
  const meanWall = entries.reduce((acc, e) => acc + (e.summary?.wallMs || 0), 0) / entries.length;
  console.log(`Runs:        ${entries.length}`);
  console.log(`  all-pass:  ${allPassRuns} (${pct(allPassRuns, entries.length)})`);
  console.log(`  failed:    ${failedRuns} (${pct(failedRuns, entries.length)})`);
  console.log(`  mean wall: ${fmtMs(Math.round(meanWall))}\n`);

  // Per-tool aggregate.
  const tools = new Map(); // name → { invocations, passes, fails, skips, durations[] }
  for (const e of entries) {
    for (const t of e.tools || []) {
      let agg = tools.get(t.name);
      if (!agg) {
        agg = { invocations: 0, passes: 0, fails: 0, skips: 0, durations: [] };
        tools.set(t.name, agg);
      }
      agg.invocations += 1;
      if (t.status === 'pass') agg.passes += 1;
      else if (t.status === 'fail') agg.fails += 1;
      else if (t.status === 'skip') agg.skips += 1;
      if (typeof t.durationMs === 'number') agg.durations.push(t.durationMs);
    }
  }
  const sorted = [...tools.entries()].sort((a, b) => b[1].invocations - a[1].invocations);

  console.log('Per-tool stats:');
  console.log('  tool                       runs  pass   fail   skip  mean    p95');
  console.log('  ----                       ----  ----   ----   ----  ----    ---');
  for (const [name, agg] of sorted) {
    const mean = agg.durations.length > 0
      ? agg.durations.reduce((a, b) => a + b, 0) / agg.durations.length
      : 0;
    const p95v = p95(agg.durations);
    const tname = name.padEnd(26);
    console.log(`  ${tname} ${String(agg.invocations).padStart(4)} ${pct(agg.passes, agg.invocations).padStart(6)} ${pct(agg.fails, agg.invocations).padStart(6)} ${pct(agg.skips, agg.invocations).padStart(6)} ${fmtMs(Math.round(mean)).padStart(6)} ${fmtMs(p95v).padStart(6)}`);
  }

  // Top failure shapes.
  const failsBy = sorted
    .filter(([, agg]) => agg.fails > 0)
    .sort((a, b) => b[1].fails - a[1].fails);
  if (failsBy.length > 0) {
    console.log('\nTop failure shapes:');
    for (const [name, agg] of failsBy.slice(0, 5)) {
      console.log(`  ${name}: ${agg.fails} failures across ${agg.invocations} runs (${pct(agg.fails, agg.invocations)})`);
    }
  } else {
    console.log('\nNo failures in log — gauntlet has been clean.');
  }

  // Slowest tools (calibration signal).
  const slowest = sorted
    .filter(([, agg]) => agg.durations.length > 0)
    .sort((a, b) => {
      const mA = a[1].durations.reduce((s, x) => s + x, 0) / a[1].durations.length;
      const mB = b[1].durations.reduce((s, x) => s + x, 0) / b[1].durations.length;
      return mB - mA;
    })
    .slice(0, 5);
  if (slowest.length > 0) {
    console.log('\nSlowest tools (mean duration — calibration signal):');
    for (const [name, agg] of slowest) {
      const mean = agg.durations.reduce((a, b) => a + b, 0) / agg.durations.length;
      console.log(`  ${name}: ${fmtMs(Math.round(mean))} mean across ${agg.durations.length} runs`);
    }
  }

  return 0;
}

const code = main();
process.exit(code);
