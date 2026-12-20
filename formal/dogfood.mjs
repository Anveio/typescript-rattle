// Use the intact workspace mapper to check edited copies of the real
// implementation. A broken helper must fail its own proof, not crash tsc.
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {cpSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";

const root=resolve(import.meta.dirname,"..");
const temp=mkdtempSync(join(root,".check-self-"));
function check(prove,expected) {
  const args=[join(root,"node_modules/typescript/bin/tsc"),"--noEmit","--runExternalCode","--pretty","false",
    "-p","tsconfig.mapper.json","--listFiles"];
  const env={...process.env,RATTLE_PROVE:prove?"1":"0"};
  if (env.ANTT) env.ANTT=resolve(env.ANTT);
  const run=spawnSync(process.execPath,args,{cwd:temp,env,encoding:"utf8",timeout:90000});
  if (run.error) throw run.error;
  const log=run.stdout+run.stderr;
  const errors=log.split(/\r?\n/).filter(line=>/: error /i.test(line)).join("\n").replaceAll("\\u2264","≤");
  if (expected) {
    assert.ok(run.status===1 || run.status===2,"Expected compiler failure. "+errors);
    assert.match(errors,expected);
  } else {
    assert.equal(run.status,0,log.slice(0,2000));
    const checked=new Set(log.split(/\r?\n/));
    for(const file of ["register.ts",...readdirSync(join(temp,"mapper"),{recursive:true})
      .filter(p=>/\.(ts|rt)$/.test(p)).map(p=>join("mapper",p))]) {
      assert.ok(checked.has(join(temp,file)),"tsc missed "+file);
    }
  }
}
try {
  for (const file of ["tsconfig.json","tsconfig.mapper.json","register.ts","mapper"]) {
    cpSync(join(root,file),join(temp,file),{recursive:true});
  }
  check(true);
  console.log("PASS TypeScript 7.1 compiled every mapper source with proof mode on");
  for (const [file,before,after,expected] of [
    ["index.ts","payload_start(separator)","payload_start(4294967292)",/index\.ts.*TS2345.*separator ≤ 4294967291/],
    ["generate.ts","remaining(source.length,start)","remaining(0,1)",/generate\.ts.*TS2345.*start ≤ size/],
    ["proof.ts","relax_bound(lower, current, gap)","relax_bound(lower, current, 2)",/proof\.ts.*TS2345.*gap ≤ 1/],
    ["spans.rt","    separator + 4\n","    separator + 3\n",/spans\.rt.*rattle102.*payload_start/i],
    ["spans.rt","    size - start\n","    size\n",/spans\.rt.*rattle102.*remaining/i],
    ["spans.rt","{ requested } else { limit }","{ limit } else { requested }",/spans\.rt.*rattle102.*clamp_offset/i],
    ["bounds.rt","{ lower + 1 } else","{ lower } else",/bounds\.rt.*rattle102.*relax_bound/i]
  ]) {
    const path=join(temp,"mapper",file);
    const source=readFileSync(path,"utf8");
    assert.equal(source.split(before).length,2);
    writeFileSync(path,source.replace(before,after));
    const changedBody=file.endsWith(".rt");
    if(changedBody) check(false);
    check(changedBody,expected);
    writeFileSync(path,source);
    console.log("PASS",file,changedBody?"type-correct edit rejected by AnTT":"invalid call rejected by tsc",after.trim());
  }
} finally { rmSync(temp,{recursive:true,force:true}); }
