import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdirSync,rmSync,mkdtempSync,cpSync} from "node:fs";
import {join,resolve} from "node:path";
import {inventory,pin} from "./inventory.mjs";
import {testBody} from "./body.mjs";
import {testGuards} from "./guards.mjs";
import {testTimeout} from "./timeout.mjs";
import {testOptions} from "./options.mjs";
import {testErrors} from "./errors.mjs";
import {testProgress} from "./progress.mjs";
import {testBudget} from "./budget.mjs";
import {checkAnTT} from "../mapper/proof.mjs";
import {production,run} from "./production.mjs";

const here=import.meta.dirname;
const base=join(here,"run");
mkdirSync(base,{recursive:true});
const root=mkdtempSync(join(base,"ky-"));
const read=f=>readFileSync(join(root,f),"utf8");
const save=(name,proof)=>{
  const target=join(base,"proofs",name);
  mkdirSync(join(target,"src"),{recursive:true});
  writeFileSync(join(target,"src/Lib.antt"),proof);
  writeFileSync(join(target,"antt-project.json"),'{"name":"ky","native-extensions":["nat"]}\n');
};
if(process.env.ANTT)process.env.ANTT=resolve(process.env.ANTT);
const results=join(base,"coverage.json");
rmSync(results,{force:true});
if(process.env.KY_SOURCE) {
  const source=resolve(process.env.KY_SOURCE);
  for(const file of ["source","package.json","tsconfig.json","tsconfig.dist.json"])
    cpSync(join(source,file),join(root,file),{recursive:true});
}else{
  run(root,"git",["init","-q"]);
  run(root,"git",["fetch","--quiet","--depth=1","--no-tags","https://github.com/sindresorhus/ky.git",pin]);
  run(root,"git",["checkout","--quiet","--detach","FETCH_HEAD"]);
  assert.equal(run(root,"git",["rev-parse","HEAD"]),pin);
}
const inv=await inventory(root);
run(here,process.execPath,["test-inventory.mjs",root]);
console.log("Ky",pin,inv.totals);
const byId=new Map(inv.units.map(u=>[u.id,u]));
const groups=[];
const covered=new Set();
function add(name,ids,claim,assumptions=[]) {
  for(const id of ids){
    assert.ok(byId.has(id),"Unknown Ky unit "+id);
    assert.ok(!covered.has(id),"Duplicate attribution "+id);
    covered.add(id);
  }
  const jsTokens=ids.reduce((total,id)=>total+byId.get(id).jsTokens,0);
  groups.push({name,claim,ids,jsTokens,assumptions:[].concat(assumptions)});
  console.log("PASS",name,ids.length,"units with scoped properties,",jsTokens,"JS tokens");
}
const utils=path=>"source/utils/"+path;
save("body",testBody(read(utils("body.ts")),checkAnTT));
add("Multipart strings",["body.ts:28:29","body.ts:29:28"].map(utils),
  "CRLF normalization and exact CR, LF and quote escaping for strings");
save("guards",testGuards(read(utils("is.ts")),read(utils("type-guards.ts")),checkAnTT));
add("Value guards",["is.ts:2:25","is.ts:5:33","is.ts:8:36"].map(utils),
  "Return or throw result for 14 classes of JavaScript values");
add("Observation order",["is.ts:13:24","is.ts:17:26","is.ts:52:27","type-guards.ts:9:21",
  ...[36,59,81,103,130,153].map(n=>"type-guards.ts:"+n+":1")].map(utils),
  "Decision tree equality given host observations of type, identity, tags, brand and name");
save("timeout",testTimeout(read(utils("timeout.ts")),checkAnTT));
add("Timeout",["11:1","21:28","22:27","33:30"].map(pos=>utils("timeout.ts:"+pos)),
  "Equivalence to a settlement and cleanup policy for every finite timer, reply and failure schedule",[
    "Standard timers and promises with cleanup before the next timer task. No reentrancy, throwing cleanup or thenable responses. Cancellation is an attempt."
  ]);
for(const [name,check,claim] of [
  ["options",testOptions,"Own option forwarding, search parameter branches, method normalization and four retry callbacks"],
  ["errors",testErrors,"Error construction, identity, message components and field writes"],
  ["budget",testBudget,"Timeout selection, exhaustion, clamping, tie handling and disabled limits"],
  ["progress",testProgress,"Chunk order, cumulative byte counts and final progress reporting"]
]){
  const {proof,ids,assumptions}=check(root,checkAnTT);
  save(name,proof);
  add(name,ids,claim,assumptions);
}
await production(root,inv,save);
// Policy proofs cover selection and timestamp decisions only. Host access and
// the wrapper are exercised by tests, so do not count the whole callable.
const units=inv.units.map(({id,name,kind,jsTokens})=>({id,name,kind,jsTokens,
  property:groups.find(g=>g.ids.includes(id))?.name??null}));
const tokens=groups.reduce((n,g)=>n+g.jsTokens,0);
const summary={...inv.totals,unitsWithScopedProperty:covered.size,tokensInThoseUnits:tokens,
  wholeProgramVerified:false,completeRattleRewrite:false};
const report={pin,sourceDigest:inv.sourceDigest,compiler:inv.compiler,summary,groups,units};
writeFileSync(results,JSON.stringify(report,null,2)+"\n");
console.log("Production-only report",summary);
if(process.env.CI)assert.deepEqual(report,JSON.parse(readFileSync(join(here,"coverage.json"),"utf8")),
  "Production coverage differs from checked-in results");
if(!process.env.KEEP_FIXTURES)rmSync(root,{recursive:true,force:true});
else console.log("Modified copy",root);
if(process.env.KY_MIN_PROPERTY_PERCENT!==undefined){
  const target=Number(process.env.KY_MIN_PROPERTY_PERCENT);
  assert.ok(Number.isInteger(target)&&target>=1&&target<=100,"Use an integer from 1 through 100");
  assert.ok(100*tokens >= target*inv.totals.jsTokens,
    "Ky units with scoped properties account for "+tokens+"/"+inv.totals.jsTokens+
    " emitted JS tokens, below requested "+target+"%");
}
