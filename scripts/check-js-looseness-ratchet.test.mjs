import assert from "node:assert/strict";
import test from "node:test";
import { countInSource } from "./check-js-looseness-ratchet.mjs";

test("detects eval, new Function, and bare Function() calls", () => {
  const sample = [
    "const a = eval('1 + 1');",
    "const b = new Function('return 2')();",
    "const c = Function('return 3')();",
  ].join("\n");
  const counts = countInSource(sample);
  assert.equal(counts.dynamicEval, 3);
});

test("detects directive suppressions and empty catch blocks", () => {
  const sample = [
    "// @ts-nocheck",
    "// @ts-ignore",
    "// eslint-disable-next-line",
    "try { work(); } catch (err) {}",
  ].join("\n");
  const counts = countInSource(sample);
  assert.equal(counts.tsNocheck, 1);
  assert.equal(counts.tsIgnore, 1);
  assert.equal(counts.eslintDisable, 1);
  assert.equal(counts.emptyCatch, 1);
});

test("does not false-match normal function declarations or safe catch blocks", () => {
  const sample = [
    "function evaluate(x) { return x; }",
    "try { evaluate(1); } catch (err) { console.error(err); }",
  ].join("\n");
  const counts = countInSource(sample);
  assert.equal(counts.dynamicEval, 0);
  assert.equal(counts.emptyCatch, 0);
});
