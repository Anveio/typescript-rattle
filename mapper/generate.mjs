import { readFileSync } from "node:fs";
import { readModule } from "./interface.mjs";

const rules = readFileSync(new URL("rules.txt", import.meta.url), "utf8");
// Identifier spans support hover, signature help, definition and references.
const identifierFeatures = 1 | 2 | 8 | 64;

export function transform(source) {
  let functions;
  try {
    functions = readModule(source);
  } catch (error) {
    const start = Math.min(source.length, Math.max(0, error.start ?? 0));
    const length = source.slice(start).match(/^\w+|^./u)?.[0].length ?? 0;
    return {
      extension: ".ts", text: "export {};",
      diagnostics: [{ start, length, code: 101, messageText: error.message }]
    };
  }

  const mappings = [];
  let text = rules + "\n";
  function identifier({ name, start }) {
    mappings.push([text.length, name.length, start, name.length, 0, identifierFeatures]);
    text += name;
  }

  for (const fn of functions) {
    const types = fn.params.map((_, i) => "T" + i);
    const argumentsByName = new Map(fn.params.map((p, i) => [p.name, types[i]]));
    function operand(value) {
      if (value.type === "num") return String(value.value);
      if (value.type === "var" && argumentsByName.has(value.name)) return argumentsByName.get(value.name);
      throw new Error("Unsupported precondition operand");
    }

    // Check each argument separately. One dynamic number must not hide a
    // known out-of-range literal in another argument.
    const checks = types.map(t => "U32Arg<" + t + ">");
    for (const condition of fn.requires) {
      const left = operand(condition.left);
      const right = operand(condition.right);
      // Repeated use of a single parameter always compares equal, even for unions.
      const pair = left === right ? "0, 0" : left + ", " + right;
      const message = JSON.stringify("requires { " + condition.text + " }");
      checks.push("Requirement<" + pair + ", " + JSON.stringify(condition.op) + ", " + message + ">");
    }

    function signature() {
      text += "<" + types.map(t => "const " + t + " extends number").join(", ") + ">(...args: [";
      fn.params.forEach((param, i) => {
        if (i) text += ", ";
        identifier(param);
        text += ": " + types[i];
      });
      text += "] & " + checks.join(" & ") + ")";
    }

    const requirement = fn.requires.map(r => r.text).join(" && ");
    text += "export declare const ";
    identifier(fn);
    text += ": {\n  readonly requires: " + JSON.stringify(requirement) + ";\n  ";
    signature();
    text += ": number;\n  check";
    signature();
    text += ": readonly [" + types.join(", ") + "];\n};\n";
  }
  return { extension: ".ts", text, mappings };
}
