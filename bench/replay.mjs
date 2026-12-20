// Verify archived solutions. No model calls are made here.
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync} from "node:fs";
import {join} from "node:path";
import {strict as assert} from "node:assert";
import {check} from "./check.mjs";
import {modes} from "./prepare.mjs";

const root=import.meta.dirname;
const [head,...data]=readFileSync(join(root,"runs.csv"),"utf8").trim().split(/\r?\n/);
const columns=head.split(",");
const rows=data.map(line=>Object.fromEntries(line.split(",").map((v,i)=>[columns[i],columns[i]==="mode"?v:Number(v)])));
assert.equal(rows.length,modes.length);
mkdirSync(join(root,"run"),{recursive:true});
for(const [i,row] of rows.entries()){
  assert.equal(row.trial,i+1);
  assert.equal(row.mode,modes[i]);
  assert.equal(row.replicate,Math.floor(i/2)+1);
  assert.equal(row.total_tokens,row.input_tokens+row.output_tokens);
  assert.equal(row.uncached_plus_output,row.total_tokens-row.cached_input_tokens);
  assert.equal(row.functions,row.mode==="slice"?1:8);
  assert.equal(row.passed,1);
  const name="k"+String(row.trial).padStart(2,"0")+".rt";
  const file=join(root,"solutions",name);
  assert.equal(readFileSync(file).length,row.bytes);
  const dir=mkdtempSync(join(root,"run/replay-"));
  try {
    copyFileSync(join(root,"timeline.ts"),join(dir,"timeline.ts"));
    copyFileSync(file,join(dir,"solution.rt"));
    check(dir,row.mode);
    assert.ok(!process.exitCode,"Failed "+name);
  } finally {rmSync(dir,{recursive:true,force:true});}
}
for(const field of ["output_tokens","total_tokens","uncached_plus_output","ms","bytes"]){
  const total=mode=>rows.filter(r=>r.mode===mode).reduce((n,row)=>n+row[field],0);
  const port=total("port"),slice=total("slice");
  console.log({field,port,slice,ratio:(port/slice).toFixed(3),savedPct:(100*(1-slice/port)).toFixed(2)});
}
