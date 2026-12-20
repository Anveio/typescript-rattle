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
    for (const {left:a, right:b, op} of fn.requires) {
      if (["<","≤","≡"].includes(op)) bound(a,b,Number(op === "<"));
      if ([">","≥","≡"].includes(op)) bound(b,a,Number(op === ">"));
    }
    if (!changed) return;
  }
  empty();
}

// Use generated binders, never source text, in the emitted proof.
function theorem(fn, index) {
  checkDomain(fn);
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
    const a = expr(c.left), b = expr(c.right);
    if (c.op === ">") return b + " < " + a;
    if (c.op === "≥") return b + " ≤ " + a;
    return a + " " + c.op + " " + b;
  }
  const hypotheses = [...names.map(n => n + " ≤ " + maximum), ...fn.requires.map(comparison)];
  const result = expr(fn.body,true);
  vars.set("result",result);
  if (!goals.length) goals.push(result + " ≤ " + maximum);
  goals.push(...fn.ensures.map(comparison));
  const name = "obligation" + index;
  const conclusion = goals.map(g => "(" + g + ")").join(" × ");
  return "\npub " + name + " : (" + names.join(" ") + " : ℕ) → " +
    hypotheses.join(" → ") + " → " + conclusion + "\n" +
    [name,...names,...hypotheses.map((_,i) => "h"+i)].join(" ") + " = omega\n";
}

export function prove(source) {
  const functions = readModule(source);
  const proof = prelude + functions.map(theorem).join("");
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
    if (r.status !== 0 || !log.includes("0 rejected, 0 with holes") || !log.includes("1 library checked together")) {
      const index = Number(log.match(/in .obligation(\d+)/)?.[1] ?? 0);
      const fn = functions[index] ?? functions[0];
      const detail = log.split("\n").find(line => /Refused|Mismatch|Error|error:/.test(line));
      fail(fn.start,"AnTT could not prove arithmetic safety and postconditions for " + fn.name +
        ". " + (detail ?? log).slice(0,360));
    }
    return {proof,project,functions:functions.map(fn=>fn.name)};
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
