// Keep the source denominator independent of the theorem count. Model
// theorems do not establish whole-file correctness for TypeScript.
import assert from "node:assert/strict";
import {mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {readModule} from "../mapper/interface.ts";
import {checkAnTT,prove} from "../mapper/proof.ts";
import {testParser} from "./parser.mjs";
import {testRuntime} from "./runtime.mjs";
import {testSolver} from "./solver.mjs";
import {testSignatures} from "./signatures.mjs";
import {testPaths} from "./paths.mjs";
import {testTransport} from "./transport.mjs";

const files=readdirSync("mapper",{recursive:true,withFileTypes:true})
  .filter(f=>f.isFile()).map(f=>join(f.parentPath,f.name)).sort();
const implementation=["register.ts",...files.filter(f=>f.endsWith(".ts"))].sort();
const rattle=files.filter(f=>f.endsWith(".rt"));
assert.deepEqual(files.filter(f=>!/\.(rt|ts)$/.test(f)),["mapper/package.json"],"Review new mapper inputs");
assert.deepEqual(implementation,["mapper/generate.ts","mapper/index.ts","mapper/interface.ts","mapper/proof.ts",
  "mapper/rules.ts","mapper/runtime.ts","register.ts"],"Review model coverage of new source files");
const code=implementation.map(path=>readFileSync(path,"utf8")).join("\n");
const out=".rattle-proofs/self";
rmSync(out,{recursive:true,force:true});
function save(name,proof) {
  const dir=join(out,name);
  mkdirSync(join(dir,"src"),{recursive:true});
  writeFileSync(join(dir,"antt-project.json"),JSON.stringify({name,"native-extensions":["nat"]})+"\n");
  writeFileSync(join(dir,"src/Lib.antt"),proof);
}
let total=0,checked=0;
for (const path of rattle) {
  const source=readFileSync(path,"utf8");
  const fns=readModule(source);
  total+=fns.length;
  assert.equal(fns.length,source.match(/^pub fn /gm)?.length,path);
  assert.ok(code.includes('import("./'+path.slice(7)+'")'),"Unused module "+path);
  const {functions,proof}=prove(source);
  assert.deepEqual(functions,fns.map(f=>f.name));
  for (const [i,fn] of fns.entries()) {
    assert.ok(fn.total && fn.ensures.length>0,"Missing total or postcondition for "+fn.name);
    assert.ok(code.includes(fn.name+"("),"Missing production caller for "+fn.name);
    assert.ok(proof.includes("\npub witness"+i+" : "));
    assert.ok(proof.includes("\npub obligation"+i+" : "));
    checked++;
  }
  save(path.slice(7,-3),proof);
  console.log("PASS",path,functions.join(", "));
}
assert.ok(total && checked===total);
console.log("AnTT verified",checked+"/"+total,"mapper-owned Rattle functions (100%).");
for(const [name,test] of Object.entries({parser:testParser,signatures:testSignatures,paths:testPaths,
                                         solver:testSolver,runtime:testRuntime,transport:testTransport})) {
  save(name,test(checkAnTT));
}
console.log("Conditional models and trusted host code. No whole-program proof for",implementation.join(", "));
