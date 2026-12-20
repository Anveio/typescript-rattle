// Verify the migration against a disposable copy of the real release. No
// generated TS helpers, skip flags or added test programs in the denominator.
import assert from "node:assert/strict";
import {readFileSync, writeFileSync, copyFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {spawnSync} from "node:child_process";
import {prove} from "../mapper/proof.mjs";
import {testTimeoutRuntime} from "./timeout-runtime.mjs";

const headers=["Retry-After","RateLimit-Reset","X-RateLimit-Retry-After","X-RateLimit-Reset","X-Rate-Limit-Reset"];
const flags=[false,true,false,true,true];
const site="source/core/retry-timing.ts:25:37";
const read=file=>readFileSync(file,"utf8");

export function run(cwd,command,args,expected) {
  const result=spawnSync(command,args,{cwd,encoding:"utf8",timeout:120000,maxBuffer:8e6,
    env:{...process.env,GIT_TERMINAL_PROMPT:"0",RATTLE_PROVE:"1"}});
  if(result.error) throw result.error;
  const log=result.stdout+result.stderr;
  if(expected){
    assert.notEqual(result.status,0,"Invalid input passed");
    assert.match(log,expected);
  }else assert.equal(result.status,0,log.slice(-2200));
  return result.stdout.trim();
}

function body(variant) {
  // Even in the second variant, JS still calls Headers.get lazily, carries
  // strings and forwards exceptions. Rattle gets only presence observations.
  const opening="const names = "+JSON.stringify(headers)+" as const;\n";
  if(variant==="partial")return "{\n"+opening+`
  for (const [i,name] of names.entries()) {
    const value = headers.get(name);
    if (value !== null) {
      return {value, allowTimestamp: allow_timestamp(i) === 1};
    }
  }
  return undefined;
}`;
  return "{\n"+opening+`
  const found: [number,number,number,number,number] = [0,0,0,0,0];
  const values: Array<string | null> = [];
  for (const [i,name] of names.entries()) {
    const value = headers.get(name);
    values.push(value);
    found[i] = Number(value !== null);
    const choice = first_header(...found);
    if (choice !== 5) {
      return {value: values[choice]!, allowTimestamp: allow_timestamp(choice) === 1};
    }
  }
  return undefined;
}`;
}

async function behavior(out) {
  const load=file=>import(pathToFileURL(join(out,file)).href);
  await testTimeoutRuntime((await load("utils/timeout.js")).default);
  const {getRetryTimingHeader:choose}=await load("core/retry-timing.js");
  for(let mask=0;mask<32;mask++){
    const entries=headers.map((_,i)=>mask&(1<<i) ? (i===0?"":"v"+i) : null);
    const first=entries.findIndex(x=>x!==null);
    const expected=first<0 ? undefined : {value:entries[first],allowTimestamp:flags[first]};
    const trace=[];
    const actual=choose({get(name){
      trace.push(name);
      return entries[headers.indexOf(name)];
    }});
    assert.deepEqual(actual,expected);
    assert.deepEqual(trace,headers.slice(0,first<0?5:first+1));
    const web=new Headers();
    for(const [i,v] of entries.entries())if(v!==null)web.set(headers[i],v);
    assert.deepEqual(choose(web),expected);
  }
  for(let i=0;i<5;i++){
    const err=new Error("host read failed");
    const calls=[];
    assert.throws(()=>choose({get(name){calls.push(name); if(calls.length>i)throw err; return null;}}),
      e=>e===err);
    assert.deepEqual(calls,headers.slice(0,i+1));
  }
  const {default:ky}=await load("index.js");
  // Exercise the public API with real Fetch objects and an in-process transport.
  for(const [code,attempts] of [[200,1],[503,2]]){
    let calls=0;
    const answer=await ky.get("https://example.invalid/test",{
      retry:{limit:1,delay:()=>0},timeout:false,
      fetch:async()=>++calls===1 && code===503
        ? new Response("retry",{status:503,headers:{"Retry-After":"0","RateLimit-Reset":"100"}})
        : Response.json({ok:true})
    }).json();
    assert.deepEqual(answer,{ok:true});
    assert.equal(calls,attempts);
  }
}

export async function production(root,inv,save) {
  const unit=inv.units.find(u=>u.id===site);
  assert.equal(unit.name,"getRetryTimingHeader");
  const ts=join(root,unit.file), rt=join(root,"source/core/policy.rt");
  const original=read(ts);
  const source=original.slice(unit.bodyStart,unit.bodyEnd);
  const table=[...source.matchAll(/\['([^']+)', (true|false)\]/g)].map(m=>[m[1],m[2]==="true"]);
  assert.deepEqual(table,headers.map((h,i)=>[h,flags[i]]));
  const pkg=JSON.parse(read(join(root,"package.json")));
  assert.equal(pkg.devDependencies.typescript,"^5.9.3");
  pkg.devDependencies.typescript="7.1.2";
  writeFileSync(join(root,"package.json"),JSON.stringify(pkg,null,2)+"\n");
  const tsc=resolve(import.meta.dirname,"../node_modules/typescript/bin/tsc");
  for(const variant of ["baseline","partial","both"]){
    const out=join(root,"emit-"+variant);
    const config="tsconfig."+variant+".json";
    const opts=variant==="baseline" ? {} : {contentMappers:[{package:"local-rt-mapper",extensions:[".rt"]}]};
    writeFileSync(join(root,config),JSON.stringify({extends:"./tsconfig.dist.json",...opts}));
    const compile=(bad)=>run(root,process.execPath,[tsc,"-p",config,"--outDir",out,"--listFiles",
      "--runExternalCode","--pretty","false",...(bad?["--noEmit"]:[])],bad);
    if(variant!=="baseline"){
      const file=join(import.meta.dirname,"policy",variant+".rt");
      const {proof}=prove(read(file));
      save(variant,proof);
      copyFileSync(file,rt);
      const imports=variant==="both"?"allow_timestamp, first_header":"allow_timestamp";
      const mapped="import {"+imports+"} from './policy.rt';\n"+original.slice(0,unit.bodyStart)+
        body(variant)+original.slice(unit.bodyEnd);
      writeFileSync(ts,mapped+"\nallow_timestamp(5);\n");
      compile(/TS2345[^\n]*(index ≤ 4|5)/);
      writeFileSync(ts,mapped);
      writeFileSync(rt,read(file).replace("if index < 1","if index < 2"));
      compile(/rattle102[^\n]*allow_timestamp[^\n]*TacticRefused/);
      copyFileSync(file,rt);
    }
    const listed=new Set(compile().split(/\r?\n/));
    for(const {file} of inv.files)assert.ok(listed.has(join(root,file)),file+" missing from TS program");
    if(variant!=="baseline")copyFileSync(rt,join(out,"core/policy.rt"));
    await behavior(out);
    console.log("PASS",variant,"31 production files, 32 header combinations, 5 throwing reads, HTTP success and retry");
  }
}
