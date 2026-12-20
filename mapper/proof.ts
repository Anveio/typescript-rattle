import {spawnSync} from "node:child_process";
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {readModule, type Atom, type Body, type Comparison, type Expr, type Fn, type Op} from "./interface.ts";
import "./runtime.ts";

// Register the actual mapper runtime before resolving our own Rattle module.
const {relax_bound} = await import("./bounds.rt");

const prelude = `from Prim.Native.Nat use ℕ, ◌+◌, ◌-◌, ◌*◌, ◌<◌, ◌≤◌
infix 4 ◌≡◌
abbrev ◌≡◌ : ℕ → ℕ → Type 0
a ≡ b = Path ℕ a b
`;
const project = '{"name":"mapper","native-extensions":["nat"]}\n';
const maximum = 4294967295;

function fail(start: number, message: string): never {
  throw Object.assign(new Error(message), {start});
}

function lookup<T>(table: ReadonlyMap<string,T>, name: string, start: number): T {
  const value = table.get(name);
  if (value === undefined) fail(start, "Unknown proof variable " + name);
  return value;
}

type Edge<T> = (from: T, to: T, gap: 0 | 1) => void;

// Keep the production operator dispatch independent of the operand values.
// The formal checks instantiate these exact two functions with symbolic x,y.
export function lowerBounds<T>(a: T, b: T, op: Op, bound: Edge<T>): void {
  if (["<","≤","≡"].includes(op)) bound(a,b,op === "<" ? 1 : 0);
  if ([">","≥","≡"].includes(op)) bound(b,a,op === ">" ? 1 : 0);
}

export function proposition(a: string, b: string, op: Op): string {
  if (op === ">") return b + " < " + a;
  if (op === "≥") return b + " ≤ " + a;
  return a + " " + op + " " + b;
}

// A system of comparisons between variables and constants is a set of lower
// bounds. Relax them from zero and reject contradictory preconditions before
// attempting a universally quantified implication.
function checkDomain(fn: Fn, empty: () => never): number[] {
  const minimum = new Map<string, number>(fn.params.map(p => [p.name, 0]));
  const value = (x: Atom) => x.type === "num" ? x.value : lookup(minimum,x.name,x.start);
  for (let round = 0; round <= fn.params.length; round++) {
    let changed = false;
    function bound(a: Atom, b: Atom, gap: 0 | 1): void {
      const lower = value(a);
      const current = value(b);
      const next = relax_bound(lower, current, gap);
      // A strict edge out of u32::MAX has no solution. Test this before
      // equality: the overflow signal and the current minimum can both be 0.
      if (next < lower) return empty();
      if (next === current) return;
      if (b.type === "num") return empty();
      minimum.set(b.name, next);
      changed = true;
    }
    for (const {left,right,op} of fn.requires) lowerBounds(left,right,op,bound);
    if (!changed) return fn.params.map(p => lookup(minimum,p.name,p.start));
  }
  return empty();
}

// Use generated binders, never source text, in the emitted proof.
function theorem(fn: Fn, index: number): string {
  const vars = new Map(fn.params.map((p,i) => [p.name, "x" + i]));
  const names = [...vars.values()];
  const goals: string[] = [];
  function expr(e: Expr, body = false): string {
    if (e.type === "num") return String(e.value);
    if (e.type === "var") return lookup(vars,e.name,e.start);
    const a = expr(e.left,body), b = expr(e.right,body);
    const term = "(" + a + " " + e.op + " " + b + ")";
    // Rattle code must stay in range at every operation. Pure contract
    // expressions instead use mathematical naturals, including truncated minus.
    if (body) {
      if (e.op === "-") goals.push(b + " ≤ " + a);
      goals.push(term + " ≤ " + maximum);
    }
    return term;
  }
  function comparison(c: Comparison): string {
    return proposition(expr(c.left),expr(c.right),c.op);
  }
  const hypotheses = [...names.map(n => n + " ≤ " + maximum), ...fn.requires.map(comparison)];
  function goal(name: string, assumptions: readonly string[], conclusion: string): string {
    return "\npub " + name + " : (" + names.join(" ") + " : ℕ) → " +
      assumptions.join(" → ") + " → " + conclusion + "\n" +
      [name,...names,...assumptions.map((_,i) => "h"+i)].join(" ") + " = omega\n";
  }
  // The search is untrusted in both directions. Never report an empty
  // domain just because the solver ran out of rounds or hit an overflow.
  const assignment = checkDomain(fn, () => {
    const proof = prelude + goal("impossible0", hypotheses, "0 < 0");
    checkAnTT(proof,[fn]);
    throw Object.assign(new Error(fn.name + " has no valid u32 inputs"), {start:fn.start, proof, project});
  });
  const pieces: string[] = [];
  function obligation(assumptions: readonly string[], claims: readonly string[]): void {
    const name = "obligation" + index + (pieces.length ? "part"+pieces.length : "");
    pieces.push(goal(name, assumptions, claims.map(g=>"("+g+")").join(" × ")));
  }
  function visit(node: Body, path: readonly string[]): void {
    if (node.type === "if") {
      const c = node.condition;
      visit(node.yes,[...path,comparison(c)]);
      visit(node.no,[...path,comparison({...c,op:c.op==="<"?"≥":"≤"})]);
      return;
    }
    goals.length = 0;
    const result = expr(node,true);
    vars.set("result",result);
    if (!goals.length) goals.push(result + " ≤ " + maximum);
    goals.push(...fn.ensures.filter(c=>!c.when.length).map(comparison));
    // Check all operations *before* adding any conditional postcondition
    // hypotheses. An impossible guard must never hide an overflow.
    obligation(path,goals);
    for (const c of fn.ensures) if (c.when.length) {
      obligation([...path,...c.when.map(comparison)],[comparison(c)]);
    }
  }
  visit(fn.body,hypotheses);
  // A dependent tuple certifies that the exact hypotheses of the theorem
  // have at least one solution. AnTT rechecks the proposed inputs itself.
  const witness = "witness" + index;
  const binders = names.map(n => "(" + n + " : ℕ)").join(" × ");
  const domain = hypotheses.map(h => "(" + h + ")").join(" × ");
  return "\npub " + witness + " : " + binders + " × (" + domain + ")\n" +
    witness + " = (" + assignment.join(", ") + ", omega)\n" +
    pieces.join("");
}

export function prove(source: string) {
  const functions = readModule(source);
  const proof = prelude + functions.map(theorem).join("");
  checkAnTT(proof,functions);
  return {proof,project,functions:functions.map(fn=>fn.name)};
}

// Check a standalone, trusted proof module. Only prove() links it to source.
export function checkAnTT(proof: string, functions: readonly Fn[] = []): void {
  const dir = mkdtempSync(join(tmpdir(),"ts-rattle-"));
  try {
    mkdirSync(join(dir,"src"));
    writeFileSync(join(dir,"antt-project.json"),project);
    writeFileSync(join(dir,"src/Lib.antt"),proof);
    const bin = process.env.ANTT ? resolve(process.env.ANTT) :
      fileURLToPath(new URL("../.tools/rattle/antt/target/debug/antt",import.meta.url));
    const r = spawnSync(bin,["check","--no-cache","src"],{cwd:dir,encoding:"utf8",timeout:30000});
    if (r.error && "code" in r.error && r.error.code === "ENOENT") fail(0,"AnTT missing. Run bun run setup:antt or set ANTT to its executable.");
    if (r.error) throw r.error;
    const log = r.stdout + r.stderr;
    const checked = log.match(/^src\/Lib\.antt: ([1-9][0-9]*) declaration\(s\) admitted, 0 rejected, 0 with holes\s*$/m);
    const summary = log.match(/^antt-project\.json: 1 library checked together: 1 module\(s\), ([1-9][0-9]*) declaration\(s\) admitted, 0 not,/m);
    if (r.status !== 0 || !checked || !summary || checked[1] !== summary[1]) {
      const failure = log.match(/in .(obligation|witness|impossible)(\d+)/);
      const fn = functions[Number(failure?.[2] ?? 0)] ?? functions[0];
      const goal = failure?.[1] === "impossible" ? "an empty input domain" :
        failure?.[1] === "witness" ? "a valid input witness" : "arithmetic safety and postconditions";
      const detail = log.split("\n").find(line => /Refused|Mismatch|Error|error:/.test(line));
      fail(fn?.start ?? 0,"AnTT could not prove " + goal + " for " + (fn?.name ?? "this module") +
        ". " + (detail ?? log).slice(0,360));
    }
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
