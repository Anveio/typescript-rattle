import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, rmSync, copyFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL(".", import.meta.url));
const temp = mkdtempSync(join(root, ".check-"));
const tsc = join(root,"node_modules/typescript/bin/tsc");
const example = readFileSync(join(root,"src/cuts.rt"),"utf8");
copyFileSync(join(root,"tsconfig.json"),join(temp,"tsconfig.json"));
writeFileSync(join(temp,"tsconfig.json"), readFileSync(join(temp,"tsconfig.json"),"utf8").replace("src/*","*.ts"));
function run(command, expected) {
  const p = spawnSync(process.execPath,command,{cwd:temp,encoding:"utf8",timeout:15000});
  if (p.error) throw p.error;
  const log = p.stdout + p.stderr;
  if (expected) {
    assert.notEqual(p.status,0,log+"Unexpected success");
    assert.match(log,expected);
  } else assert.equal(p.status,0,log);
}
function check(label, args, typeError, runtimeError, source=example) {
  writeFileSync(join(temp,"cuts.rt"),source);
  writeFileSync(join(temp,"example.ts"),'import { frame_count } from "./cuts.rt";\nframe_count.check('+args+');\n');
  run([tsc,"--noEmit","--runExternalCode","--pretty","false"],typeError);
  run(["--import",join(root,"register.mjs"),"example.ts"],runtimeError);
  console.log("PASS",label, "| tsc",typeError?"reject":"accept","| Node",runtimeError?"reject":"accept");
}
const order = /requires \{ first < end \}/;
const range = /expected u32 arguments/;
const guard = /RangeError: expected two u32 arguments/;
try {
  check("valid", "2,32");
  check("reversed", "32,2",order,order);
  check("empty when strict", "2,2",order,order);
  check("empty after editing only requires","2,2",null,null,example.replace("first < end","first ≤ end"));
  check("dynamic reversed", 'Number("32"),Number("2")',null,order);
  check("dynamic valid", 'Number("2"),Number("32")');
  check("max u32", "0,4294967295");
  check("out of range", "0,4294967296",range,guard);
  check("fraction", "0,3.14",range,guard);
  check("negative", "-2,0",range,guard);
  check("wrong type", '"2",32',/TS2345/,guard);
  check("unsupported contract","2,32",/cuts\.rt\(3,5\).*rattle101/i,/Other forms are unsupported/,example.replace("first < end","first + 1 < end"));
} finally { rmSync(temp,{recursive:true,force:true}); }
