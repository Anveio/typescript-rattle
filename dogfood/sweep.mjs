import {cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {join, resolve, dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {strict as assert} from "node:assert";
import {input, definition} from "./panel.mjs";
import {prepare as ky} from "./ky.mjs";
import {prepare as pattern} from "./ts-pattern.mjs";

const here=dirname(fileURLToPath(import.meta.url)), home=join(here,"..");
const executable=process.env.ANTT ? resolve(process.env.ANTT) : join(home,".tools/rattle/antt/target/debug/antt");
assert.ok(existsSync(executable),"Build AnTT or set ANTT before this test");
process.env.ANTT=executable;
const name=process.argv[2], prepare=new Map([["ky",ky],["ts-pattern",pattern]]).get(name);
assert.ok(prepare,"Specify ky or ts-pattern");
const base=join(here,"run");
mkdirSync(base,{recursive:true});
const run=mkdtempSync(join(base,name+"-"));
const pkg=join(run,"node_modules/typescript-rattle");
mkdirSync(pkg,{recursive:true});
for(const path of ["package.json","register.mjs","mapper"])cpSync(join(home,path),join(pkg,path),{recursive:true});
const cfg=await prepare({root:join(run,"fixture")});
console.log("PASS baseline + production integration and negative controls",cfg.name,cfg.pin,cfg.files);
const original=readdirSync(cfg.src,{recursive:true}).filter(p=>p.endsWith(".ts")).map(p=>join(cfg.src,p));
assert.equal(original.length,cfg.files);
const dir=join(cfg.src,"rollout");
mkdirSync(dir);
const ts=join(dir,"index.ts"), rt=join(dir,"selected.rt");
const log=join(run,"proofs.jsonl");
const tsc=join(home,"node_modules/typescript/bin/tsc");
const trace=join(here,"trace.mjs");
const csv=join(base,name+".csv");
const read=p=>readFileSync(p,"utf8");
const stats=["panel_percent,production_ts_files,production_helpers,generated_proved,generated_ts,proofs,witnesses,validation"];
function panel(n){
  // The first function is the checked production integration from prepare().
  // The other 99 are explicit synthetic migration probes with three operation shapes.
  const imports=[],rattle=[];
  const code=[name==="ky" ? "import {part_boundary} from '../utils/boundary.rt';" :
    "import {handler_index} from '../handler.rt';"];
  const calls=[name==="ky" ? "if (part_boundary(52) !== 56) throw Error('part_boundary');" :
    "if (handler_index(3) !== 2) throw Error('handler_index');"];
  const negative=["// @ts-expect-error violates the production helper bound",
    name==="ky" ? "part_boundary(4294967292);" : "handler_index(0);"];
  for(let i=0;i<99;++i){
    const {name,body,bad,answer}=input(i);
    if(i<n-1){
      imports.push(name);
      rattle.push(definition(input(i)));
      negative.push("// @ts-expect-error violates the selected bound",name+"("+bad+");");
    }else code.push("export function "+name+"(x: number) { return "+body+"; }");
    calls.push("if ("+name+"(100) !== "+answer+") throw Error('"+name+"');");
  }
  if(imports.length){
    writeFileSync(rt,rattle.join("\n\n")+"\n");
    code.unshift("import {"+imports.join(",")+"} from './selected.rt';");
  }
  writeFileSync(ts,[...code,...calls,"export function badInputs() {",...negative,"}"].join("\n")+"\n");
}
function invoke(cmd,args,env={}){
  const r=spawnSync(cmd,args,{cwd:run,encoding:"utf8",timeout:120000,maxBuffer:8e6,env:{...process.env,...env}});
  if(r.error)throw r.error;
  if(r.status!==0)throw Error((r.stdout+r.stderr).slice(0,2400));
  return r.stdout;
}
for(let n=1;n<=100;n++){
  panel(n);
  writeFileSync(log,"");
  const files=invoke(process.execPath,[tsc,"-p",cfg.project,"--pretty","false","--noEmit","--listFiles","--runExternalCode"],{
    RATTLE_PROVE:"1",ANTT:trace,REAL_ANTT:executable,CHECK_LOG:log
  });
  const listed=new Set(files.split(/\r?\n/));
  for(const file of [...original,ts])assert.ok(listed.has(file),"Missing file in TS program: "+file);
  const checks=read(log).trim().split("\n").map(line=>JSON.parse(line));
  const sum=field=>checks.reduce((total,x)=>total+x[field],0);
  assert.deepEqual(checks.map(c=>c.goals).sort((a,b)=>a-b),n===1?[1]:[1,n-1]);
  assert.equal(sum("witnesses"),n,"Missing non-vacuity proof");
  invoke(process.execPath,["--import",join(pkg,"register.mjs"),ts]);
  stats.push([n,original.length,1,n-1,100-n,sum("goals"),sum("witnesses"),"pass"].join(","));
  if(n===1||n%10===0)console.log(cfg.name,n+"%",sum("goals"),"proofs and",sum("witnesses"),"witnesses");
}
writeFileSync(csv,stats.join("\n")+"\n");
console.log("PASS",name,"all 100 mixed configurations");
if(!process.env.KEEP_FIXTURES)rmSync(run,{recursive:true,force:true});
