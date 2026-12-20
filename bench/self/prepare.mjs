// Fixed, identical acceptance test for two ways of binding a real policy.
import {cpSync,chmodSync,existsSync,mkdirSync,symlinkSync,writeFileSync} from "node:fs";
import {resolve,join} from "node:path";

const root=resolve(import.meta.dirname,"../..");
const path=resolve(process.argv[2]??join(root,"bench/run/reuse"));
if (existsSync(path)) throw Error("Use a new trial directory.");
const bun=Bun.which("bun")??process.execPath;
const checker=resolve(process.env.ANTT??join(root,".tools/rattle/antt/target/debug/antt"));
const cases=String.raw`import {allow_timestamp,first_header} from "./binding.ts";
function demand(ok:boolean) { if(!ok) throw Error("policy mismatch"); }
function rejects(run:()=>unknown){
  try { run() } catch(e) { if(e instanceof RangeError) return; throw e }
  throw Error("missing RangeError");
}
for(let n=0;n<5;n++) demand(allow_timestamp(n)===[0,1,0,1,1][n]);
for(let n=0;n<32;n++) {
  const x=Array.from({length:5},(_,i)=>(n>>i)&1);
  const i=x.indexOf(1);
  demand(first_header(x[0],x[1],x[2],x[3],x[4])===(i<0?5:i));
}
for(const n of [NaN,Infinity,-1,0.5,2,5,4294967296]) {
  if(n!==2) rejects(()=>allow_timestamp(n));
  for(let i=0;i<5;i++) {
    const x=[1,1,1,1,1]; x[i]=n;
    rejects(()=>first_header(x[0],x[1],x[2],x[3],x[4]));
  }
}
function staticChecks(bad:0|2, good:0|1, dynamic:number){
  const t:number=allow_timestamp(4);
  allow_timestamp(0); allow_timestamp(1); allow_timestamp(2); allow_timestamp(3);
  first_header(good,1,0,1,0);
  first_header(0,1,0,1,dynamic);
  // @ts-expect-error
  allow_timestamp(5);
  // @ts-expect-error
  allow_timestamp(-1);
  // @ts-expect-error
  allow_timestamp(1.25);
  // @ts-expect-error
  first_header(bad,0,1,0,0);
  // @ts-expect-error
  first_header(dynamic,2,1,0,0);
  // @ts-expect-error
  first_header(0,0,-1,0,0);
  // @ts-expect-error
  first_header(0,0,0,2,0);
  // @ts-expect-error
  first_header(0,0,0,0,1.5);
  // @ts-expect-error
  first_header(0,0,0,0);
  // @ts-expect-error
  allow_timestamp("1");
}
console.log("PASS all 37 valid inputs, 41 dynamic rejections and static checks");
`;
const tasks=["reuse","manual","manual","reuse","reuse","manual","manual","reuse","reuse","manual"];
for(const [i,mode] of tasks.entries()) {
  const dir=join(path,"r"+(i+1));
  mkdirSync(dir,{recursive:true});
  const write=(name,data)=>writeFileSync(join(dir,name),data);
  cpSync(join(root,"ky/policy/both.rt"),join(dir,"policy.rt"));
  const reuse=mode==="reuse";
  mkdirSync(join(dir,"node_modules/.bin"),{recursive:true});
  symlinkSync(join(root,"node_modules/typescript/bin/tsc"),join(dir,"node_modules/.bin/tsc"));
  if(reuse){
    for(const file of ["package.json","register.mjs","mapper"])
      cpSync(join(root,file),join(dir,"node_modules/typescript-rattle",file),{recursive:true});
  }
  write("tsconfig.json",JSON.stringify({compilerOptions:{strict:true,noEmit:true,target:"ES2022",
    module:"ESNext",moduleResolution:"bundler",allowImportingTsExtensions:true,types:[]},include:["*.ts"]},null,2)+"\n");
  write("check.ts",cases);
  write("check",'#!/bin/sh\nset -eu\nexport PATH="'+resolve(bun,"..")+':$PATH"\nexport ANTT="'+checker+'"\n'+
    'bun "'+join(root,'scripts/prove.mjs')+'" policy.rt\n'+
    // The timed trials ran on a Mac with Node available. On Bun-only
    // hosts launch the local bin by name so Bun supplies its Node alias.
    'if command -v node >/dev/null; then\n'+
    '  bun --bun "'+join(root,'node_modules/typescript/bin/tsc')+'" --noEmit --runExternalCode --pretty false\n'+
    'else\n  bun --bun run tsc --noEmit --runExternalCode --pretty false\nfi\n'+
    'bun '+(reuse?'--preload typescript-rattle/register ':'')+'check.ts\n');
  chmodSync(join(dir,"check"),0o755);
  write("TASK.md",`Expose both verified Ky retry-policy functions in policy.rt to an existing TypeScript 7.1 application on Bun. Create binding.ts with both named exports. Keep the Rattle file unchanged. The harness handles the Rattle proof independently.

`+(reuse?`Use the installed typescript-rattle mapper to re-export the functions directly from ./policy.rt. You can add the top-level contentMappers array [{"package":"typescript-rattle","extensions":[".rt"]}] to tsconfig.json. The runtime plugin is preloaded.`:
`Implement a small handwritten TypeScript binding to this exact fixed policy. You may duplicate these two functions directly, with no parser, code generation or generality beyond this file. Do not use a mapper or other dependency.`)+`

Accept valid literal calls and dynamic numbers. Reject out-of-domain numeric literals and unions containing them at compile time, even with another dynamic argument. At runtime return the specified numbers for all valid inputs and throw RangeError on any invalid numeric argument, even one after the first match. Use strict types without suppressions. Only create binding.ts and optionally edit tsconfig.json without weakening checks. No external references. Run ./check and fix errors for up to four attempts. Report result and number of attempts briefly.
`);
  console.log("r"+(i+1),mode);
}
