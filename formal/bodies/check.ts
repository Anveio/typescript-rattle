// Build-time verification tooling, deliberately outside the runtime mapper.
// Use a second direct invocation of the checker. In particular, a change to
// the production checkAnTT success condition cannot approve its own proof.
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync,renameSync,mkdtempSync} from "node:fs";
import {join,resolve} from "node:path";
import {API} from "typescript/async";
import * as ts from "typescript/ast";
import {readModule} from "../../mapper/interface.ts";
import {prove} from "../../mapper/proof.ts";
import {type Bundle} from "./lower.ts";
import {bridge,testBridge} from "./bridge.ts";
import {native,testNative} from "./native.ts";
import {pairs,testPairs} from "./pairs.ts";
import {predicates,testPredicates} from "./predicates.ts";
import {forward,testForward} from "./forward.ts";
import {operators,testOperators} from "./operators.ts";
import {rpc,testRpc} from "./rpc.ts";
import {state,testState} from "./state.ts";
import {emit,testEmit} from "./emit.ts";
import {atoms,testAtoms} from "./atoms.ts";
import {evaluate,testEvaluate} from "./evaluate.ts";
import {grammar,testGrammar} from "./grammar.ts";
import {hooks,testHooks} from "./hooks.ts";
import {certify,testCertify} from "./certify.ts";
import {strings,testStrings} from "./strings.ts";
import {startup,testStartup} from "./startup.ts";
import {stream,testStream} from "./stream.ts";
import {dispatch,testDispatchBodies} from "./dispatch.ts";
import {generation,testGenerationBodies} from "./generate.ts";
import {parser,testParserBodies} from "./parser.ts";
import {runtime,testRuntimeBodies} from "./runtime.ts";
import {prover,testProverBodies} from "./prover.ts";

process.chdir(resolve(import.meta.dirname,"../.."));
const checker=resolve(process.env.ANTT || ".tools/rattle/antt/target/debug/antt");
const read=(path:string)=>readFileSync(path,"utf8");
const hash=(text:string)=>createHash("sha256").update(text).digest("hex");
const out=".rattle-proofs/bodies";
mkdirSync(".rattle-proofs",{recursive:true});
rmSync(out,{recursive:true,force:true});
const scratch=mkdtempSync(".rattle-proofs/pending-");
const files=["register.ts",...readdirSync("mapper",{recursive:true})
  .filter(p=>p!=="package.json").map(p=>"mapper/"+p)].sort();
const sources:Record<string,string>=Object.fromEntries(files.map(file=>[file,read(file)]));
const original=read("bench/self/callables.csv").trimEnd().split("\n").slice(1);
assert.equal(original.length,82);
const baseline=original.map(row=>row.split(",").slice(0,3).join(","));
const rows=new Map<string,{file:string,line:number,name:string,bodyHash:string}>();
const evidence=new Map<string,{group:string,goal:string,contract:string,assumes:string}>();
const modules:Record<string,{decls:number,proofHash:string}>={};
const fullExpressions=new Map<string,{group:string,goal:string,contract:string,assumes:string}>();
let rejected=0;
const failures:Record<string,number>={};
let probes=0;
function check(proof:string,group:string) {
  const dir=join(scratch,group);
  try {
    mkdirSync(join(dir,"src"),{recursive:true});
    const clean=proof.replace(/--.*$/gm,"");
    assert.doesNotMatch(clean,/\b(?:axiom|postulate|admit|sorry|unproved|unproven)\b|Prim\.Axiom|[?]/u);
    for(const from of clean.matchAll(/^from\s+(\S+)/gm)) assert.equal(from[1],"Prim.Native.Nat");
    writeFileSync(join(dir,"antt-project.json"),'{"name":"body","native-extensions":["nat"]}\n');
    writeFileSync(join(dir,"src/Lib.antt"),proof);
    const run=spawnSync(checker,["check","--no-cache","src"],{encoding:"utf8",timeout:30000,cwd:dir});
    if(run.error)throw run.error;
    const log=run.stdout+run.stderr;
    const result=log.match(/^src\/Lib\.antt: ([1-9]\d*) declaration\(s\) admitted, 0 rejected, 0 with holes\s*$/m);
    const approval=log.match(/^antt-project\.json: 1 library checked together: 1 module\(s\), ([1-9]\d*) declaration\(s\) admitted, 0 not,/m);
    if(run.status!==0 || !result || !approval || result[1]!==approval[1]){
      // Targeted controls check for the specific declaration in this error.
      if(group==="mutation" && run.status===1 && /^src\/Lib\.antt:\d+:\d+: (?:TacticRefused|BoundaryMismatch|TypeMismatch|ExpectedRecord|ExpectedFunctionType):/m.test(log)) {
        rejected++;
      }
      throw new Error(log.slice(0,1600));
    }
    modules[group]={decls:Number(result[1]),proofHash:hash(proof)};
  } finally {if(group==="mutation")rmSync(dir,{recursive:true,force:true});}
}
function negative(group:string) {
  assert.ok(modules[group], "Need a successful proof before mutation testing");
  return (proof:string)=>{
    assert.notEqual(modules[group]!.proofHash,hash(proof),"No proof change for "+group);
    probes++;
    const before=rejected;
    try { check(proof,"mutation"); }
    finally { if(rejected>before) failures[group]=(failures[group]??0)+1; }
  };
}
function add(group:string,file:string,bundle:Bundle,ledger=evidence) {
  const {proof,entries}=bundle;
  check(proof,group);
  const seen=new Set<string>();
  for(const {line,goal,contract,assumes,file:override} of entries) {
    const key=(override??file)+":"+line;
    assert.ok(rows.has(key)&&!ledger.has(key),"Unknown or duplicate body "+key);
    assert.ok(!seen.has(goal)&&/^[a-zA-Z][a-zA-Z0-9]*$/.test(goal),goal);
    seen.add(goal);
    assert.match(proof,new RegExp("^pub "+goal+"\\s*:","m"),goal);
    assert.ok(contract.length>10 && assumes.length>5,goal);
    ledger.set(key,{group,goal,contract,assumes});
  }
  console.log("PASS",group,entries.length,"contracts,",modules[group]!.decls,"AnTT declarations");
}
function record(file:string,line:number,name:string,body:string) {
  const key=file+":"+line;
  assert.ok(!rows.has(key),"Ambiguous source key "+key);
  rows.set(key,{file,line,name,bodyHash:hash(body)});
}
async function inventory() {
  const api=new API();
  try{
    for(const file of files) {
      const text=sources[file]!;
      if(file.endsWith(".rt")){
        assert.doesNotMatch(text,/\b(?:axiom|admit|unproved|unproven|extern)\b/u);
        const fns=readModule(text);
        const {proof,functions}=prove(text);
        assert.deepEqual(functions,fns.map(fn=>fn.name));
        assert.equal(fns.length,text.match(/^pub fn /gm)?.length);
        const group=file.split("/").at(-1)!.slice(0,-3);
        check(proof,group);
        for(const [i,f] of fns.entries()){
          const line=text.slice(0,f.start).split("\n").length;
          assert.ok(f.total&&f.ensures.length&&proof.includes("\npub witness"+i+" : ")&&proof.includes("\npub obligation"+i+" : "));
          record(file,line,f.name,text.slice(f.start,fns[i+1]?.start));
          evidence.set(file+":"+line,{group,goal:"obligation"+i,contract:f.ensures.map(c=>c.text).join(" and "),
            assumes:f.requires.map(c=>c.text).join(" and ")||"u32 inputs"});
        }
        continue;
      }
      assert.ok(file.endsWith(".ts"),"Unexpected production source "+file);
      const lease=await api.createSourceFile(file,text);
      try{
        const src=lease.sourceFile;
        function visit(node:ts.Node) {
          if(ts.isFunctionLikeDeclaration(node)&&node.body){
            const line=src.getLineAndCharacterOfPosition(node.getStart(src)).line+1;
            const parent=node.parent;
            const label=("name" in node?node.name?.getText(src):undefined)??(ts.isVariableDeclaration(parent)?parent.name.getText(src):"<anonymous>");
            record(file,line,label,node.getText(src));
          }
          node.forEachChild(visit);
        }
        visit(src);
      } finally {await lease.dispose();}
    }
  } finally {await api.close();}
  assert.deepEqual([...rows.values()].map(r=>[r.file,r.line,r.name].join(",")),baseline,"Account for every original body and document additions before updating this inventory");
}
async function run(){
  await inventory();
  const g="mapper/generate.ts", i="mapper/interface.ts", d="mapper/index.ts", p="mapper/proof.ts", r="mapper/runtime.ts";
  add("generation",g,generation(sources[g]!));
  add("dispatch",d,dispatch(sources[d]!));
  add("parser",i,parser(sources[i]!));
  add("runtime",r,runtime(sources[r]!,sources["register.ts"]!));
  add("prover",p,prover(sources[p]!));
  assert.deepEqual([...evidence.keys()].sort(),[...rows.keys()].sort());
  const projections=await native(sources);
  assert.equal(projections.rattle,read("formal/native/projections.rt"),"Native code no longer matches the source");
  add("projections","",projections,fullExpressions);
  add("strings","",await strings(sources),fullExpressions);
  add("pairs","",await pairs(sources),fullExpressions);
  const decisions=await predicates(sources);
  add("predicates","",decisions,fullExpressions);
  add("forward","",await forward(sources),fullExpressions);
  add("operators","",await operators(sources),fullExpressions);
  add("rpc","",await rpc(sources),fullExpressions);
  add("state","",await state(sources),fullExpressions);
  add("emit","",await emit(sources),fullExpressions);
  add("atoms","",await atoms(sources),fullExpressions);
  const evaluator=await evaluate(sources);
  add("evaluate","",evaluator,fullExpressions);
  add("grammar","",await grammar(sources),fullExpressions);
  add("hooks","",await hooks(sources),fullExpressions);
  add("certify",p,await certify(sources),fullExpressions);
  const typeScriptKeys=[...rows].filter(([,row])=>row.file.endsWith(".ts")).map(([key])=>key);
  assert.deepEqual([...fullExpressions.keys()].sort(),typeScriptKeys.sort(),"Every TypeScript body requires a translation");
  check(stream(sources[d]!).proof,"stream");
  check((await startup(sources)).proof,"startup");
  const linked=bridge(sources,evaluator.proof,decisions.proof);
  check(linked,"bridge");
  for(const name of ["PayloadStart","Remaining","ClampOffset","RelaxBound"]){
    for(const family of ["preMatches","postMatches","run"]) assert.ok(linked.includes("\npub "+family+name+" : "));
  }
  await testBridge(sources,evaluator.proof,decisions.proof,negative("bridge"));
  await testStartup(sources,negative("startup"));
  testStream(sources[d]!,negative("stream"));
  await testNative(sources,negative("projections"));
  await testStrings(sources,negative("strings"));
  await testPairs(sources,negative("pairs"));
  await testPredicates(sources,negative("predicates"));
  await testForward(sources,negative("forward"));
  await testOperators(sources,negative("operators"));
  await testRpc(sources,negative("rpc"));
  await testState(sources,negative("state"));
  await testEmit(sources,negative("emit"));
  await testAtoms(sources,negative("atoms"));
  await testEvaluate(sources,negative("evaluate"));
  await testGrammar(sources,negative("grammar"));
  await testHooks(sources,negative("hooks"));
  await testCertify(sources,negative("certify"));
  const controls=[
    ()=>testGenerationBodies(sources[g]!,negative("generation")),
    ()=>testDispatchBodies(sources[d]!,negative("dispatch")),
    ()=>testParserBodies(sources[i]!,negative("parser")),
    ()=>testRuntimeBodies(sources[r]!,sources["register.ts"]!,negative("runtime")),
    ()=>testProverBodies(sources[p]!,negative("prover"))
  ];
  for(const control of controls) control();
  assert.equal(rejected,probes,"Only an actual theorem rejection may pass a negative control");
  assert.deepEqual(Object.keys(failures).sort(),Object.keys(modules).filter(name=>name!=="spans"&&name!=="bounds").sort());
  assert.ok(rejected>=264,"Too few theorem-level rejections: "+rejected);
  const coverage=[...rows].map(([key,row])=>({...row,...evidence.get(key)!,
    scope:row.file.endsWith(".rt")?"Rattle contract":"conditional property",
    expression:fullExpressions.get(key)}));
  const hashes=Object.fromEntries(files.map(file=>[file,hash(sources[file]!)]));
  for(const file of files)assert.equal(hash(read(file)),hashes[file],"Source changed during checking: "+file);
  const scope={
    wholeProgramVerified:false,
    directRattle:coverage.filter(row=>row.file.endsWith(".rt")).length,
    conditionalTypeScript:fullExpressions.size,
    bridge:"All four parsed helpers return in range and meet their contracts in the extracted TypeScript evaluator. Conditions and contracts use the runtime comparison table. Assumes the parsed trees, environment construction and exact integer primitives.",
    moduleStartup:"Imports, binding and hook order under standard module resolution and successful host calls.",
    stream:"One ordered UTF-8 framed reply per accepted request with original ID, given correct decoder events, serialization and writes."
  };
  const report=JSON.stringify({scope,hashes,modules,rejected,failures,coverage},null,2)+"\n";
  writeFileSync(join(scratch,"report.json"),report);
  const location="formal/bodies/report.json";
  if(process.argv.includes("--update")) writeFileSync(location,report);
  else assert.ok(read(location)===report,"Review the changed report and use --update to record it");
  renameSync(scratch,out);
  console.log("PASS",coverage.length,"source-linked properties including 4 Rattle contracts and 78 conditional TypeScript properties.",rejected,"theorem failures in negative tests.");
  console.log(fullExpressions.size,"complete TypeScript bodies additionally checked by AST lowering under documented semantics.");
  console.log("Whole-program verification remains open. Host, callee and translation assumptions are listed per goal. See "+out+"/report.json");
}
try {await run();} finally {rmSync(scratch,{recursive:true,force:true});}
