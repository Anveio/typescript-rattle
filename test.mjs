import assert from "node:assert/strict";
import {mkdtempSync, readFileSync, writeFileSync, rmSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {join} from "node:path";
import {readModule} from "./mapper/interface.mjs";
import {transform} from "./mapper/generate.mjs";
import {prove} from "./mapper/proof.mjs";

const root = fileURLToPath(new URL(".", import.meta.url));
const tsc = [join(root,"node_modules/typescript/bin/tsc"),"--noEmit","--runExternalCode","--pretty","false"];
const runtime = ["--import",join(root,"register.mjs"),"example.ts"];
const example = readFileSync(join(root,"src/cuts.rt"),"utf8");
const extra = `
// 🧩 A second function with two requirements
#[total]
pub fn twice(n: u32) -> u32
    requires { 0 < n }
    requires { n ≤ 2147483647 }
    ensures { result ≡ n + n }
    ensures { result > n }
{ n * 2 }
`;
const temp = mkdtempSync(join(root,".check-"));
const config = JSON.parse(readFileSync(join(root,"tsconfig.json"),"utf8"));
config.include = ["*.ts"];
writeFileSync(join(temp,"tsconfig.json"), JSON.stringify(config));
let passed = 0;

function run(command, expected, proof = false) {
  const env = {...process.env, RATTLE_PROVE: proof ? "1" : "0"};
  const p = spawnSync(process.execPath,command,{cwd:temp,env,encoding:"utf8",timeout:35000});
  if (p.error) throw p.error;
  const log = p.stdout + p.stderr;
  if (expected) {
    assert.notEqual(p.status,0,log+"Unexpected success");
    assert.match(log,expected);
  } else assert.equal(p.status,0,log);
}
function set(source, script) {
  writeFileSync(join(temp,"cuts.rt"),source);
  writeFileSync(join(temp,"example.ts"),script);
}
function pass(name) { ++passed; console.log("PASS",name); }
function check(label,args,typeError,runtimeError,source=example) {
  set(source,'import { frame_count } from "./cuts.rt";\nframe_count('+args+');\n');
  run(tsc,typeError);
  run(runtime,runtimeError);
  pass(label);
}

function basic() {
  const order = /requires \{ first < end \}/;
  const range = /expected u32 arguments/;
  const guard = /RangeError: expected u32 arguments/;
  check("valid","2,32");
  check("reversed","32,2",order,order);
  check("empty when strict","2,2",order,order);
  check("edit only requires","2,2",null,null,example.replace("first < end","first ≤ end"));
  check("dynamic reversed",'Number("32"),Number("2")',null,order);
  check("dynamic valid",'Number("2"),Number("32")');
  check("max u32","0,4294967295");
  check("out of range","0,4294967296",range,guard);
  check("fraction","0,3.14",range,guard);
  check("negative with dynamic second input","-2,Number(0)",range,guard);
  check("wrong type",'"2",32',/TS2345/,guard);
  check("unsupported contract","2,32",/cuts\.rt\(3,\d+\).*rattle101/i,/Preconditions only support/,
    example.replace("first < end","first + 1 < end"));
  check("bad postcondition","2,32",null,/RangeError: ensures/,example.replace("end - first","end - first - 1"));
  check("underflow","2,32",null,/u32 arithmetic out of range/,example.replace("end - first","first - end"));
  const source = example + extra;
  const mapped = transform(source);
  for (const [a,n,b,m] of mapped.mappings) {
    assert.equal(mapped.text.slice(a,a+n),source.slice(b,b+m));
  }
  set(source,`import { frame_count, twice } from "./cuts.rt";
    const args: readonly [2, 32] = frame_count.check(2,32);
    const value: number = frame_count(...args);
    if (value !== 30 || twice(2147483647) !== 4294967294) throw Error("wrong result");
    if (twice.requires !== "0 < n && n ≤ 2147483647") throw Error("wrong preconditions");
    if (false) {
      // @ts-expect-error one union member violates strict ordering
      frame_count(1 as 1 | 2, 2);
      // @ts-expect-error first clause
      twice(0);
      // @ts-expect-error second clause
      twice.check(2147483648);
    }`);
  run(tsc); run(runtime); pass("multiple functions, union, literal tuple, requirements and UTF-16 spans");
  const many = ["<","≤",">","≥","≡"].map((op,i) =>
    "pub fn choose"+i+"(a: u32, b: u32, c: u32) -> u32 requires { a "+op+" b } { c }").join("\n");
  const body = ["1,2","1,1","2,1","2,2","1,1"].map((args,i) =>
    "if (f.choose"+i+"("+args+",3) !== 3) throw Error();").join("\n");
  set(many,'import * as f from "./cuts.rt";\n'+body);
  run(tsc); run(runtime); pass("all five relations on three-argument functions");
  for (const bad of ["",example+example,example.replace("end - first","do_work()"),
    example.replace("first < end","first<end"),example.replace("end - first","unknown"),
    example.replace("first: u32","first: u64"),example+"/* open"]) {
    assert.throws(()=>readModule(bad), SyntaxError);
  }
  pass("unsupported inputs rejected");
}

function formal() {
  const valid = example+extra;
  const script = 'import {frame_count} from "./cuts.rt"; frame_count(2,32);';
  set(valid,script);
  run(tsc,null,true);
  assert.deepEqual(prove(valid).functions,["frame_count","twice"]);
  pass("AnTT accepts both functions");
  const broken = valid.replace("end - first","end - first - 1");
  set(broken,script);
  run(tsc);
  run(tsc,/cuts\.rt\(2,\d+\).*rattle102.*frame_count/i,true);
  pass("a type-correct off-by-one change breaks the proof in tsc");
  for (const [name,source] of [
    ["underflow",example.replace("end - first","first - end")],
    ["intermediate overflow",example.replace("end - first","(end + 1) - 1 - first")],
    ["missing upper bound",valid.replace("requires { n ≤ 2147483647 }","")],
    ["false postcondition",valid.replace("result > n","result < n")]
  ]) {
    assert.throws(()=>prove(source),/TacticRefused/);
    pass(name);
  }
  assert.throws(()=>prove(example.replace("first < end","end < end")),/no valid u32 inputs/);
  pass("contradictory requirements");
}

try {
  if (process.argv.includes("--proof")) formal(); else basic();
  console.log(passed,"checks passed");
} finally { rmSync(temp,{recursive:true,force:true}); }
