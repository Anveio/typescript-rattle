import {spawnSync} from "node:child_process";
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {readModule} from "./interface.mjs";

const prelude = `from Prim.Native.Nat use ℕ, ◌+◌, ◌-◌, ◌*◌, ◌<◌, ◌≤◌
infix 4 ◌≡◌
abbrev ◌≡◌ : ℕ → ℕ → Type 0
a ≡ b = Path ℕ a b
`;
const project = '{"name":"mapper","native-extensions":["nat"]}\n';
const maximum = 4294967295;

function fail(start, message) { throw Object.assign(new Error(message), {start}); }

// Keep the production operator dispatch independent of the operand values.
// The formal checks instantiate these exact two functions with symbolic x,y.
export function lowerBounds(a,b,op,bound) {
  if (["<","≤","≡"].includes(op)) bound(a,b,Number(op === "<"));
  if ([">","≥","≡"].includes(op)) bound(b,a,Number(op === ">"));
}

export function proposition(a,b,op) {
  if (op === ">") return b + " < " + a;
  if (op === "≥") return b + " ≤ " + a;
  return a + " " + op + " " + b;
}

// A system of comparisons between variables and constants is a set of lower
// bounds. Relax them from zero and reject contradictory preconditions before
// attempting a universally quantified implication.
function checkDomain(fn) {
  const minimum = new Map(fn.params.map(p => [p.name, 0]));
  const value = x => x.type === "num" ? x.value : minimum.get(x.name);
  const empty = () => fail(fn.start, fn.name + " has no valid u32 inputs");
  for (let round = 0; round <= fn.params.length; round++) {
    let changed = false;
    function bound(a, b, delta) {
      const n = value(a) + delta;
      if (n <= value(b)) return;
      if (b.type === "num" || n > maximum) empty();
      minimum.set(b.name, n);
      changed = true;
    }
    for (const {left,right,op} of fn.requires) lowerBounds(left,right,op,bound);
    if (!changed) return fn.params.map(p => minimum.get(p.name));
  }
  empty();
}

// Use generated binders, never source text, in the emitted proof.
function theorem(fn, index) {
  const assignment = checkDomain(fn);
  const names = fn.params.map((_,i) => "x" + i);
  const vars = new Map(fn.params.map((p,i) => [p.name, names[i]]));
  const goals = [];
  function expr(e, body = false) {
    if (e.type === "num") return String(e.value);
    if (e.type === "var") return vars.get(e.name);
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
  function comparison(c) {
    return proposition(expr(c.left),expr(c.right),c.op);
  }
  const hypotheses = [...names.map(n => n + " ≤ " + maximum), ...fn.requires.map(comparison)];
  const pieces = [];
  function obligation(assumptions,claims) {
    const name = "obligation" + index + (pieces.length ? "part"+pieces.length : "");
    const conclusion = claims.map(g=>"("+g+")").join(" × ");
    pieces.push("\npub " + name + " : (" + names.join(" ") + " : ℕ) → " +
      assumptions.join(" → ") + " → " + conclusion + "\n" +
      [name,...names,...assumptions.map((_,i) => "h"+i)].join(" ") + " = omega\n");
  }
  function visit(node,path) {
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

export function prove(source) {
  const functions = readModule(source);
  const proof = prelude + functions.map(theorem).join("");
  checkAnTT(proof,functions);
  return {proof,project,functions:functions.map(fn=>fn.name)};
}

// Check a standalone, trusted proof module. Only prove() links it to source.
export function checkAnTT(proof,functions = []) {
  const dir = mkdtempSync(join(tmpdir(),"ts-rattle-"));
  try {
    mkdirSync(join(dir,"src"));
    writeFileSync(join(dir,"antt-project.json"),project);
    writeFileSync(join(dir,"src/Lib.antt"),proof);
    const bin = process.env.ANTT ? resolve(process.env.ANTT) :
      fileURLToPath(new URL("../.tools/rattle/antt/target/debug/antt",import.meta.url));
    const r = spawnSync(bin,["check","--no-cache","src"],{cwd:dir,encoding:"utf8",timeout:30000});
    if (r.error?.code === "ENOENT") fail(0,"AnTT missing. Run npm run setup:antt or set ANTT to its executable.");
    if (r.error) throw r.error;
    const log = r.stdout + r.stderr;
    if (r.status !== 0 || !/, 0 rejected, 0 with holes\s*$/m.test(log) || !/: 1 library checked together:/.test(log)) {
      const failure = log.match(/in .(obligation|witness)(\d+)/);
      const fn = functions[Number(failure?.[2] ?? 0)] ?? functions[0];
      const goal = failure?.[1] === "witness" ? "a valid input witness" : "arithmetic safety and postconditions";
      const detail = log.split("\n").find(line => /Refused|Mismatch|Error|error:/.test(line));
      fail(fn?.start ?? 0,"AnTT could not prove " + goal + " for " + (fn?.name ?? "this module") +
        ". " + (detail ?? log).slice(0,360));
    }
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
