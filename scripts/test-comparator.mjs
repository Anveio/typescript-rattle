// Compile the mapper's actual type aliases against expectations from JS integer
// comparisons. All edits for the negative controls live in a temporary file.
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const tsc = join(root, "node_modules/typescript/bin/tsc");
const rules = readFileSync(join(root, "mapper/rules.txt"), "utf8");
const helpers = `
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2)
    ? true : false
type Assert<Pass extends true> = Pass
`;
const checks = [];
function expect(actual, expected) {
  checks.push("type Case" + checks.length + " = Assert<Equal<" + actual + ", " + expected + ">>");
  return checks.length; // one-based line within the assertions
}

const relations = {
  "<": (a, b) => a < b,
  "≤": (a, b) => a <= b,
  ">": (a, b) => a > b,
  "≥": (a, b) => a >= b,
  "≡": (a, b) => a === b
};
function compare(a, b) {
  expect(`PairOrders<${a}, ${b}>`, Math.sign(a - b));
  for (const [op, holds] of Object.entries(relations)) {
    expect(`Requirement<${a}, ${b}, "${op}", "blocked">`, holds(a, b) ? "unknown" : "{ blocked: never }");
  }
}

// Give every possible first-digit pair a smaller, equal and larger suffix.
// For unequal heads even a suffix pointing the other way cannot change the result.
for (let a = 0; a < 10; a++) {
  for (let b = 0; b < 10; b++) {
    const pattern = '`${string}' + a + '${string}`';
    expect(`Lower["${b}"] extends ${pattern} ? true : false`, a < b);
    compare(a, b);
    for (const [x, y] of [[0, 9], [0, 0], [9, 0]]) {
      expect(`LexOrder<["${a}", "${x}"], ["${b}", "${y}"]>`,
        Math.sign((10 * a + x) - (10 * b + y)));
    }
  }
}

// Include both sides of every decimal-length change in the u32 range.
const max = 2 ** 32 - 1;
for (let power = 10; power <= max; power *= 10) {
  compare(power - 1, power);
  compare(power, power - 1);
}
for (const n of [0, 1, max - 1, max]) {
  compare(n, max);
  compare(max, n);
}
for (const n of [-1, 0, 0.5, 1, 1e-7, max - 1, max, max + 1, max + 2, 1e10, 1e21]) {
  const valid = Number.isInteger(n) && n >= 0 && n <= max;
  expect(`U32<${n}>`, valid);
  expect(`U32Arg<${n}>`, valid ? "unknown" : '{ "expected u32 arguments": never }');
}
expect("U32Arg<0 | 4294967296>", '{ "expected u32 arguments": never }');
expect('Requirement<1 | 2, 2, "<", "blocked">', "{ blocked: never }");
expect('Requirement<1 | 2, 3 | 4, "<", "blocked">', "unknown");
expect('Requirement<number, 3, "<", "blocked">', "unknown");

// Require each mutant to break a particular assertion. A syntax or setup
// error must never count as a successful negative control.
const controls = [
  ["Lower", '"012345678"', '"12345678"', expect("PairOrders<0, 9>", -1)],
  ["AllowedOrders", '"≤": -1 | 0', '"≤": -1',
    expect('Requirement<5, 5, "≤", "blocked">', "unknown")],
  ["lexicographic recursion", "H extends K ? LexOrder<X,Y>", "H extends K ? 0",
    expect("PairOrders<12340, 12341>", -1)],
  ["length recursion", "LengthOrder<X,Y> : 1", "0 : 1",
    expect("PairOrders<99, 100>", -1)],
  ["u32 maximum", "Decimal<4294967295>", "Decimal<4294967294>",
    expect("U32<4294967295>", true)]
];

const temp = mkdtempSync(join(tmpdir(), "rattle-comparator-"));
function compile(source, target) {
  const prefix = source + helpers;
  writeFileSync(join(temp, "cases.ts"), prefix + checks.join("\n") + "\n");
  const result = spawnSync(process.execPath, [tsc, "--project", ".", "--pretty", "false"],
    {cwd: temp, encoding: "utf8", timeout: 30000});
  if (result.error) throw result.error;
  const log = result.stdout + result.stderr;
  if (!target) {
    assert.equal(result.status, 0, log);
    return;
  }
  const line = prefix.split("\n").length - 1 + target;
  assert.notEqual(result.status, 0, "Mutation escaped the comparator tests");
  assert.match(log, new RegExp("cases\\.ts\\(" + line + ",\\d+\\): error TS2344: Type 'false'"));
}

try {
  writeFileSync(join(temp, "tsconfig.json"), JSON.stringify({
    compilerOptions: {noEmit: true, strict: true, target: "ES2022", types: []},
    files: ["cases.ts"]
  }));
  compile(rules);
  console.log("PASS", checks.length, "TypeScript assertions across 100 digit pairs, five relations and u32 boundaries");
  for (const [label, before, after, target] of controls) {
    assert.equal(rules.split(before).length, 2, "Expected one mutation site for " + label);
    compile(rules.replace(before, after), target);
    console.log("PASS tsc rejects mutated", label);
  }
} finally {
  rmSync(temp, {recursive: true, force: true});
}
