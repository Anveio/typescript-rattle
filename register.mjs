// Runtime companion for Node. Evaluate only the parsed integer expressions.
// No Rattle source is evaluated as JavaScript.
import {registerHooks} from "node:module";
import {readFileSync} from "node:fs";
import {readModule} from "./mapper/interface.mjs";

const MAX = 4294967295n;

function value(expr, env, checked) {
  if (expr.type === "num") return BigInt(expr.value);
  if (expr.type === "var") return env.get(expr.name);
  const a = value(expr.left, env, checked);
  const b = value(expr.right, env, checked);
  let result;
  switch (expr.op) {
    case "+": result = a + b; break;
    case "-": result = a > b || checked ? a - b : 0n; break; // Nat subtraction in a contract
    case "*": result = a * b; break;
    default: throw new Error("Unsupported integer operation");
  }
  if (checked && (result < 0n || result > MAX)) throw new RangeError("u32 arithmetic out of range");
  return result;
}

function enforce(clauses, env, kind) {
  for (const clause of clauses) {
    const a = value(clause.left, env, false);
    const b = value(clause.right, env, false);
    const holds = {"<": a < b, "≤": a <= b, ">": a > b, "≥": a >= b, "≡": a === b};
    if (holds[clause.op] !== true) throw new RangeError(kind + " { " + clause.text + " }");
  }
}

export function bind(fn) {
  function inputs(args) {
    if (args.length !== fn.params.length ||
        !args.every(n => Number.isInteger(n) && n >= 0 && n <= 4294967295)) {
      throw new RangeError("expected u32 arguments (" + fn.params.length + ")");
    }
    const env = new Map(fn.params.map((p, i) => [p.name, BigInt(args[i])]));
    enforce(fn.requires, env, "requires");
    return env;
  }
  function call(...args) {
    const env = inputs(args);
    const answer = value(fn.body, env, true);
    env.set("result", answer);
    enforce(fn.ensures, env, "ensures");
    return Number(answer);
  }
  return Object.freeze(Object.assign(call, {
    requires: fn.requires.map(c => c.text).join(" && "),
    check(...args) { inputs(args); return Object.freeze(args); }
  }));
}

registerHooks({
  load(url, context, next) {
    if (!url.startsWith("file:") || !new URL(url).pathname.endsWith(".rt")) return next(url, context);
    const functions = readModule(readFileSync(new URL(url), "utf8"));
    const lines = ["import { bind } from " + JSON.stringify(import.meta.url) + ";"];
    for (const [i, fn] of functions.entries()) {
      lines.push("const f" + i + " = bind(" + JSON.stringify(fn) + ");",
        "export { f" + i + " as " + JSON.stringify(fn.name) + " };");
    }
    return {format:"module", shortCircuit:true, source:lines.join("\n")};
  }
});
