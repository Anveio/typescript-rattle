import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { readInterface } from "./mapper/interface.mjs";

function validator({op,condition}) {
  return Object.freeze({
    requires: condition,
    check(...args) {
      if (args.length !== 2 || !args.every(n => Number.isInteger(n) && n >= 0 && n <= 4294967295))
        throw new RangeError("expected two u32 arguments");
      const [x,y] = args;
      if (!(op === "<" ? x < y : x <= y))
        throw new RangeError("requires { "+condition+" }");
      return Object.freeze(args);
    }
  });
}

// Runtime companion for trusted demo files. Expose just the input guard.
// Never evaluate the Rattle body. No native build or worker is involved.
registerHooks({
  load(url, context, next) {
    if (!url.startsWith("file:") || !url.endsWith(".rt")) return next(url, context);
    const api = readInterface(readFileSync(new URL(url), "utf8"));
    const source = "const guard = ("+validator.toString()+")("+JSON.stringify(api)+");\n"
      + "export { guard as "+api.name+" };";
    return {format:"module", shortCircuit:true, source};
  }
});
