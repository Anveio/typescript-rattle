// Compare feedback for the *same* newly edited call, after both builds work.
// The scope differs. tsc checks one literal. Bazel also checks implementation proofs.
import {spawnSync} from "node:child_process";
import {mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync} from "node:fs";
import {basename, join} from "node:path";
import {strict as assert} from "node:assert";

const home=join(import.meta.dirname,"..");
const root=process.env.RATTLE_ROOT;
assert.ok(root && process.platform==="linux" && process.arch==="x64");
const ts=mkdtempSync(join(home,".check-"));
const native=mkdtempSync(join(root,"latency_"));
const source=readFileSync(join(home,"src/cuts.rt"),"utf8");
const output=[];
function timed(bin,args,cwd,valid,match) {
  const start=performance.now();
  const result=spawnSync(bin,args,{cwd,env:{...process.env,RATTLE_PROVE:"0"},encoding:"utf8",timeout:1200000});
  const ms=performance.now()-start;
  if (result.error) throw result.error;
  const log=result.stdout+result.stderr;
  if (valid ? result.status!==0 : (![1,2].includes(result.status) || !match.test(log))) {
    throw Error("Unexpected check result\n"+log.slice(-4000));
  }
  return Math.round(ms);
}
function pair(a,b,warmup=false) {
  const valid=a<b;
  writeFileSync(join(ts,"call.ts"),'import {frame_count} from "./cuts.rt";\nframe_count('+a+', '+b+');\n');
  writeFileSync(join(native,"src/lib.rt"),source+
    "\n#[total]\npub fn caller() -> u32 { frame_count("+a+", "+b+") }\n");
  const tsc=()=>timed(process.execPath,[join(home,"node_modules/typescript/bin/tsc"),
    "--noEmit","--runExternalCode","--pretty","false"],ts,valid,/requires \{ first < end \}/);
  const bazel=()=>timed("bazel",["build","--color=no","--curses=no","//"+basename(native)+":latency"],
    root,valid,/caller[\s\S]{0,800}(precondition|goal|requires|first|frame[_-]count)|(?:goal|requires|precondition)[\s\S]{0,800}caller/i);
  const row={a,b,valid,warmup};
  if (output.length%2===0) { row.native_ms=bazel(); row.tsc_ms=tsc(); }
  else { row.tsc_ms=tsc(); row.native_ms=bazel(); }
  output.push(row);
  console.log("MEASURE",JSON.stringify(row));
}
try {
  const config=JSON.parse(readFileSync(join(home,"tsconfig.json"),"utf8"));
  config.include=["call.ts"];
  writeFileSync(join(ts,"tsconfig.json"),JSON.stringify(config));
  writeFileSync(join(ts,"cuts.rt"),source);
  mkdirSync(join(native,"src"));
  mkdirSync(join(native,"proofs"));
  writeFileSync(join(native,"BUILD.bazel"),'load("//bazel:rules.bzl", "rattle_library")\nrattle_library(name = "latency", proved = True)\n');
  writeFileSync(join(native,"proofs/Lib.antt"),"from RattleGenerated.Prelude use ThisTarget\nmod proofs ⦃this_target : ThisTarget⦄ where\npub from Rattle.core.specs.Lemmas.Auto use auto as default_tactic\n");
  pair(1,2,true);
  for(const [a,b] of [[32,2],[4,4],[3,17],[17,3],[8,24],[10,10],[64,63],[0,4],[30,2],[9,8],[8,9]]) pair(a,b);
} finally {
  rmSync(native,{recursive:true,force:true});
  rmSync(ts,{recursive:true,force:true});
}
