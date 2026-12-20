import {readFileSync, writeFileSync, mkdirSync} from "node:fs";
import {join} from "node:path";
import {specs} from "./spec.mjs";
export const modes = ["slice","port","port","slice","slice","port","port","slice","port","slice"];
export function brief(mode) {
  return [
    "The file timeline.ts contains a TypeScript timeline module. Implement " +
      (mode === "slice" ? "only frame_count in Rattle. The other seven functions will stay in TypeScript" :
       "all eight functions in Rattle. This replaces the entire module") + ".",
    "Write only solution.rt with the specified functions. Do not edit the original. The test harness supplies all project wiring and re-exports the remaining TypeScript functions.",
    "Use the exact parameter names, one requires clause per comparison and the exact ensures clause below. All arguments and results are u32. Each body is a single expression using +, - or *. Include #[total]. No imports.",
    "Syntax example: #[total] pub fn step(x: u32) -> u32 requires { x < 4294967295 } ensures { result ≡ x + 1 } { x + 1 }",
    "Run node check.mjs until accepted or after 4 attempts. Tests check literal preconditions, runtime behavior and AnTT proofs.",
    "",
    ...specs.slice(0,mode==="slice"?1:8).map(([name,args,requirements,post]) =>
      name+"("+args.split(" ").join(", ")+") requires "+requirements.join(" and ")+" ensures "+post)
  ].join("\n")+"\n";
}
if (import.meta.main) {
  for (const [i,mode] of modes.entries()) {
    const dir=join(import.meta.dirname,"run","k"+String(i+1).padStart(2,"0"));
    mkdirSync(join(import.meta.dirname,"run"),{recursive:true});
    mkdirSync(dir);
    writeFileSync(join(dir,"TASK.md"),brief(mode));
    writeFileSync(join(dir,"timeline.ts"),readFileSync(join(import.meta.dirname,"timeline.ts")));
    writeFileSync(join(dir,"check.mjs"),"import {check} from '../../check.mjs';\ncheck(import.meta.dirname, '"+mode+"');\n");
  }
}
