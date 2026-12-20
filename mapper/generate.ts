import {readFileSync} from "node:fs";
import "./runtime.ts";
import {readModule, type Atom, type Identifier} from "./interface.ts";

const {clamp_offset, remaining} = await import("./spans.rt");
const rules = readFileSync(new URL("rules.ts", import.meta.url), "utf8");
type Mapping = [number,number,number,number,number,number];
type Diagnostic = {start:number; length:number; code:101 | 102; messageText:string};
export type Mapped = {extension:".ts"; text:string; diagnostics?:Diagnostic[]; mappings?:Mapping[]};

export function diagnostic(source: string, error: unknown, code: 101 | 102): Diagnostic {
  const raw = error && typeof error === "object" && "start" in error ? error.start : 0;
  const valid = typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw <= 4294967295;
  const start = clamp_offset(valid ? raw : 0,source.length);
  const requested = source.slice(start).match(/^\w+|^./u)?.[0].length ?? 0;
  const length = clamp_offset(requested,remaining(source.length,start));
  return {start,length,code,messageText:error instanceof Error ? error.message : String(error)};
}

// Identifier spans support hover, signature help, definition and references.
const identifierFeatures = 1 | 2 | 8 | 64;

export function transform(source: string): Mapped {
  let functions;
  try {
    functions = readModule(source);
  } catch (error) {
    return {extension:".ts", text:"export {};", diagnostics:[diagnostic(source,error,101)]};
  }

  const mappings: Mapping[] = [];
  let text = rules + "\n";
  function identifier({ name, start }: Identifier) {
    mappings.push([text.length, name.length, start, name.length, 0, identifierFeatures]);
    text += name;
  }

  for (const fn of functions) {
    const types = fn.params.map((_, i) => "T" + i);
    const argumentsByName = new Map(fn.params.map((p, i) => [p.name, types[i]]));
    function operand(value: Atom): string {
      if (value.type === "num") return String(value.value);
      const variable = argumentsByName.get(value.name);
      if (variable !== undefined) return variable;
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
