// Run with Bun. Exercise the pinned Ky source, with no network requests
// from the client and no simulation of bytes, counters or progress callbacks.
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,readFileSync,writeFileSync,cpSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {inventory,pin} from "../../ky/inventory.mjs";
import {run} from "../../ky/production.mjs";
import {checkAnTT} from "../../mapper/proof.mjs";

const dir=mkdtempSync(join(tmpdir(),"ky-progress-"));
const original=join(dir,"original"), candidate=join(dir,"candidate");
const rank=n=>{
  assert.ok(Number.isFinite(n) && n>=0 && !Object.is(n,-0));
  const bytes=new DataView(new ArrayBuffer(8));
  bytes.setFloat64(0,n);
  return bytes.getBigUint64(0);
};
async function replay(folder,length) {
  const {default:ky}=await import(pathToFileURL(join(folder,"source/index.ts")).href);
  const events=[];
  const stream=new ReadableStream({start(controller) {
    for(const count of [3,1,1])controller.enqueue(new Uint8Array(count));
    controller.close();
  }});
  const payload=await ky.get("https://example.invalid/progress",{
    timeout:false,retry:0,
    fetch:async()=>new Response(stream,{headers:{"Content-Length":length}}),
    onDownloadProgress:({percent,transferredBytes})=>events.push([percent,transferredBytes])
  }).arrayBuffer();
  assert.equal(payload.byteLength,5);
  assert.deepEqual(events.map(x=>x[1]),[3,4,5]);
  return events.map(x=>x[0]);
}
try{
  if(process.env.KY_SOURCE)cpSync(join(resolve(process.env.KY_SOURCE),"source"),join(original,"source"),{recursive:true});
  else {
    run(dir,"git",["init","-q","original"]);
    run(original,"git",["fetch","--quiet","--depth=1","--no-tags","https://github.com/sindresorhus/ky.git",pin]);
    run(original,"git",["checkout","--quiet","--detach","FETCH_HEAD"]);
  }
  await inventory(original);
  const badLength="3.0000000000000004";
  const seen=await replay(original,badLength);
  assert.deepEqual(seen,[1-Number.EPSILON/2,1-Number.EPSILON,1]);
  const ceiling=1-Number.EPSILON;
  assert.equal(rank(seen[0])-rank(seen[1]),1n);
  assert.equal(rank(1)-rank(ceiling),2n);
  console.log("Pinned Ky, fractional header",seen);
  const path="source/utils/body.ts";
  cpSync(join(original,"source"),join(candidate,"source"),{recursive:true});
  const source=readFileSync(join(original,path),"utf8");
  assert.equal(source.split("if (percent >= 1) {").length,2);
  assert.ok(source.includes("percent = 1 - Number.EPSILON;"));
  writeFileSync(join(candidate,path),source.replace("if (percent >= 1) {","if (percent >= 1 - Number.EPSILON) {"));
  const observed=await replay(candidate,badLength);
  assert.deepEqual(observed,[ceiling,ceiling,1]);
  console.log("Temporary candidate, fractional header",observed);
  for(const folder of [original,candidate])assert.deepEqual(await replay(folder,"5"),[0.6,0.8,1]);

  // For nonnegative finite binary64 values (excluding -0), bit-pattern
  // ranks preserve order. Supply the two observed ranks to AnTT. The
  // four universal cases below are for the candidate's min(x,cap).
  const proof=[
    "from Prim.Native.Nat use ℕ, ◌<◌, ◌≤◌",
    "pub backwards : "+rank(seen[1])+" < "+rank(seen[0]),
    "backwards = omega",
    "pub lowLow : (x y c : ℕ) → x ≤ y → x < c → y < c → x ≤ y",
    "lowLow x y c h a b = omega",
    "pub lowHigh : (x y c : ℕ) → x ≤ y → x < c → c ≤ y → x ≤ c",
    "lowHigh x y c h a b = omega",
    "pub highLow : (x y c : ℕ) → x ≤ y → c ≤ x → y < c → c ≤ y",
    "highLow x y c h a b = omega",
    "pub highHigh : (x y c : ℕ) → x ≤ y → c ≤ x → c ≤ y → c ≤ c",
    "highHigh x y c h a b = omega"
  ].join("\n")+"\n";
  checkAnTT(proof);
  assert.throws(()=>checkAnTT(proof.replace(rank(seen[1])+" < "+rank(seen[0]),
    rank(seen[0])+" < "+rank(seen[1]))),/TacticRefused.*backwards/);
  console.log("PASS AnTT rank comparison, four cap cases, reversed-rank control and a five-byte integer control");
}finally{rmSync(dir,{recursive:true,force:true});}
