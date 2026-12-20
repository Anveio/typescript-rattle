import {readFileSync,writeFileSync,appendFileSync} from "node:fs";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {strict as assert} from "node:assert";
import {readModule} from "../mapper/interface.mjs";
import {prove} from "../mapper/proof.mjs";
import {specs} from "./spec.mjs";
const home=join(import.meta.dirname,"..");
const read=path=>readFileSync(path,"utf8");
function run(cwd,...args){
  const r=spawnSync(process.execPath,args,{cwd,encoding:"utf8",timeout:30000});
  if(r.error)throw r.error;
  if(r.status!==0)throw Error((r.stdout+r.stderr).slice(0,1200));
}
export function check(dir,mode) {
  appendFileSync(join(dir,"attempts.txt"),"check\n");
  try {
    const src=read(join(dir,"solution.rt"));
    assert.equal(read(join(dir,"timeline.ts")),read(join(import.meta.dirname,"timeline.ts")));
    const functions=readModule(src);
    const target=specs.slice(0,mode==="slice"?1:8);
    assert.equal(functions.length,target.length);
    const lines=['import * as original from "./timeline.ts";','import * as rt from "./solution.rt";'];
    const rest = specs.slice(target.length).map(t=>t[0]);
    writeFileSync(join(dir,"index.ts"),'export * from "./solution.rt";\n' +
      (rest.length?'export {'+rest.join(",")+'} from "./timeline.ts";\n':""));
    lines.push('import * as combined from "./index.ts";');
    const norm=x=>x.replace(/[()\s]/g,"");
    for(const [name,args,requires,post,valid,invalid] of specs){
      const fn=functions.find(f=>f.name===name);
      const active=target.some(t=>t[0]===name);
      if(active){
        assert.ok(fn?.total,"Missing total function "+name);
        assert.equal(fn.params.map(p=>p.name).join(" "),args);
        assert.deepEqual(fn.requires.map(c=>norm(c.text)).sort(),requires.map(norm).sort());
        assert.deepEqual(fn.ensures.map(c=>norm(c.text)),[norm(post)]);
        lines.push("if(false){","// @ts-expect-error known precondition violation",
          "rt."+name+"("+invalid+");","}");
        lines.push("try { rt."+name+"(...("+JSON.stringify(invalid)+" as number[] as ["+
          invalid.map(()=>"number")+"])); throw Error('bad call accepted'); } catch(e) { if(!(e instanceof RangeError)) throw e; }");
      }
      for(const input of valid) lines.push("if ("+"combined"+"."+name+"("+input+") !== original."+name+"("+input+")) throw Error('mismatch on "+name+"');");
    }
    writeFileSync(join(dir,"calls.ts"),lines.join("\n")+"\n");
    const cfg=JSON.parse(read(join(home,"tsconfig.json")));
    cfg.include=["calls.ts"]; cfg.compilerOptions.allowImportingTsExtensions=true;
    writeFileSync(join(dir,"tsconfig.json"),JSON.stringify(cfg));
    run(dir,join(home,"node_modules/typescript/bin/tsc"),"--noEmit","--runExternalCode","--pretty","false");
    run(dir,"--import",join(home,"register.mjs"),"calls.ts");
    prove(src);
    console.log("PASS",target.length,"function(s) checked. Expected call errors, runtime cases and AnTT proofs passed.");
  } catch(e){ console.error(e.message); process.exitCode=1; }
}
