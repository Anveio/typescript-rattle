// Runtime companion for Bun and Node. Evaluate only parsed integer expressions.
// No Rattle source is evaluated as JavaScript.
import Module from "node:module";
import {readFileSync} from "node:fs";
import {readModule} from "./mapper/interface.mjs";

const MAX = 4294967295n;

function value(expr, env, checked) {
  if (expr.type === "num") return BigInt(expr.value);
  if (expr.type === "var") return env.get(expr.name);
  if (expr.type === "if") {
    const branch = holds(expr.condition, env, checked) ? expr.yes : expr.no;
    return value(branch, env, checked);
  }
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

function holds(clause, env, checked) {
  const a = value(clause.left, env, checked);
  const b = value(clause.right, env, checked);
  switch (clause.op) {
    case "<": return a < b;
    case "≤": return a <= b;
    case ">": return a > b;
    case "≥": return a >= b;
    case "≡": return a === b;
    default: throw new Error("Unsupported comparison");
  }
}

function enforce(clauses, env, kind) {
  for (const clause of clauses) {
    if (clause.when?.some(guard => !holds(guard, env, false))) continue;
    if (!holds(clause, env, false)) throw new RangeError(kind + " { " + clause.text + " }");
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

if (typeof Bun !== "undefined") {
  Bun.plugin({
    name: "typescript-rattle",
    setup(build) {
      build.onLoad({ filter: /\.rt$/, namespace: "file" }, ({ path }) => {
        const functions = readModule(readFileSync(path, "utf8"));
        return { loader: "object", exports: Object.fromEntries(functions.map(fn => [fn.name, bind(fn)])) };
      });
    }
  });
} else {
  Module.registerHooks({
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
}
