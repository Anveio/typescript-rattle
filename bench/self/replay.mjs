// Recheck the archived user code against the checkout's current mapper.
// The usage counters stay historical. No model requests or network access.
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {mkdtempSync,readFileSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
const dir=mkdtempSync(join(tmpdir(),"trials-"));
const here=import.meta.dirname;
const trial=join(dir,"jobs");
const read=name=>readFileSync(name,"utf8");
const run=(cmd,args,cwd)=>{
  const result=spawnSync(cmd,args,{cwd,encoding:"utf8",timeout:90000});
  if(result.error) throw result.error;
  assert.equal(result.status,0,result.stdout+result.stderr);
  return result.stdout;
};
try {
  run(process.execPath,[join(here,"prepare.mjs"),trial],here);
  const [header,...rows]=read(join(here,"trials.csv")).trimEnd().split("\n").map(line=>line.split(","));
  const sums={manual:{},reuse:{}};
  assert.equal(rows.length,10);
  assert.equal(new Set(rows.map(row=>row[0])).size,10);
  for(const row of rows){
    const record=Object.fromEntries(header.map((key,i)=>[key,row[i]]));
    const {trial:id,mode}=record;
    assert.match(id,/^r(?:[1-9]|10)$/);
    const project=join(trial,id);
    const original=JSON.parse(read(join(project,"tsconfig.json")));
    for(const file of ["binding.ts","tsconfig.json"]){
      writeFileSync(join(project,file),read(join(here,"solutions",id,file)));
    }
    if(mode==="reuse") original.contentMappers=[{package:"typescript-rattle",extensions:[".rt"]}];
    assert.deepEqual(JSON.parse(read(join(project,"tsconfig.json"))),original);
    const log=run("./check",[],project);
    assert.match(log,/AnTT checked policy.rt allow_timestamp, first_header/);
    assert.match(log,/PASS all 37 valid inputs/);
    // Post-trial change. Keep bindings fixed. Permit header 2, update both
    // sides of its Rattle contract and the independent test oracle.
    const policy=join(project,"policy.rt"), oracle=join(project,"check.ts");
    const changed=read(policy).replace("index ≡ 2 → result ≡ 0","index ≡ 2 → result ≡ 1")
      .replace("if index < 3 { 0 }","if index < 3 { 1 }");
    const updated=read(oracle).replace("[0,1,0,1,1]","[0,1,1,1,1]");
    assert.notEqual(changed,read(policy));
    assert.notEqual(updated,read(oracle));
    writeFileSync(policy,changed);
    writeFileSync(oracle,updated);
    const after=spawnSync("./check",[],{cwd:project,encoding:"utf8",timeout:90000});
    if(after.error) throw after.error;
    assert.match(after.stdout,/AnTT checked policy.rt allow_timestamp, first_header/);
    if(mode==="reuse") {
      assert.equal(after.status,0,after.stderr);
      assert.match(after.stdout,/PASS all 37 valid inputs/);
    } else {
      assert.equal(after.status,1);
      assert.match(after.stderr,/error: policy mismatch/i);
    }
    console.log(id,mode,"PASS original policy. After edit",after.status===0?"aligned":"stale binding caught");
    assert.equal(+record.input_tokens + +record.output_tokens,+record.total_tokens);
    assert.equal(+record.total_tokens - record.cached_input_tokens,+record.uncached_plus_output);
    for(const key of ["output_tokens","uncached_plus_output","total_tokens","ms"]) {
      sums[mode][key]=(sums[mode][key]??0)+Number(record[key]);
    }
  }
  for (const [key,manual] of Object.entries(sums.manual)) {
    const reuse=sums.reuse[key];
    console.log(key,{manual,reuse,reductionPct: (100-100*reuse/manual).toFixed(2)});
  }
} finally {rmSync(dir,{recursive:true,force:true});}
