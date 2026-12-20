import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {join} from "node:path";
const template=readFileSync(new URL("./progress.antt.in",import.meta.url),"utf8");

export function progressModel(source){
  const f=source.replaceAll("\r\n","\n").match(/^const withProgress = [^\n]+\n[\s\S]*?^\};$/m);
  assert.ok(f);
  let code=f[0];
  function take(re,key){
    const m=[...code.matchAll(re)];
    assert.equal(m.length,1,"Unrecognized progress source at "+key);
    code=code.replace(re,"-- "+key);
    return m[0][1];
  }
  const n=take(/^\tlet transferredBytes = (0|1);$/gm,"initial");
  const enqueue=take(/^\t\ttransform\(currentChunk, controller\) \{\n(\t{3}controller\.enqueue\(currentChunk\);\n)?/gm,"enqueue");
  const bytes=take(/^\t{4}transferredBytes \+= (previousChunk|currentChunk)\.byteLength;$/gm,"bytes");
  const limit=take(/^\t{4}if \(percent (>=|>) 1\) \{$/gm,"limit");
  const cap=take(/^\t{5}percent = (1 - Number\.EPSILON|1);$/gm,"cap");
  const reported=take(/^\t{4}onProgress\?\.\(\{percent, totalBytes: reportedTotalBytes, transferredBytes\}, (previousChunk|currentChunk)\);$/gm,"report");
  const save=take(/^\t{3}previousChunk = (currentChunk|undefined);$/gm,"save");
  const finalBytes=take(/^\t{3}transferredBytes \+= (finalChunk\.byteLength|0);$/gm,"finalBytes");
  const final=take(/^\t{3}onProgress\?\.\(\{percent: (1|0), totalBytes: transferredBytes, transferredBytes\}, finalChunk\);$/gm,"final");
  assert.equal(createHash("sha256").update(code).digest("hex"),"8fc7ac2a16b440da569e706b741171d3a2d9041fbed0affe3c614eb61f47abdc","Review progress structure");
  const capped=cap==="1"?"exactly":"below";
  const config=[
    "abbrev initial : ℕ","initial = "+n,
    "abbrev output : Chunk → Trace → Trace","output x t = "+(enqueue?"enqueue x t":"t"),
    "abbrev add_bytes : Chunk → Chunk → ℕ","add_bytes p x = size "+(bytes==="previousChunk"?"p":"x"),
    "abbrev cap : Ratio → Ratio","cap below = below","cap exactly = "+(limit===">"?"exactly":capped),"cap above = "+capped,
    "abbrev reported : Chunk → Chunk → Chunk","reported p x = "+(reported==="previousChunk"?"p":"x"),
    "abbrev save : Chunk → Buffer","save x = "+(save==="currentChunk"?"hold x":"vacant"),
    "abbrev final_bytes : Chunk → ℕ","final_bytes x = "+(finalBytes==="0"?"0":"size x"),
    "abbrev final_percent : Ratio","final_percent = "+(final==="1"?"exactly":"below")
  ].join("\n");
  return template.replace("-- CONFIG",config);
}

export function testProgress(root,checkAnTT){
  const source=readFileSync(join(root,"source/utils/body.ts"),"utf8").replaceAll("\r\n","\n");
  const proof=progressModel(source);
  checkAnTT(proof);
  for(const [before,after,target] of [
    ["percent >= 1","percent > 1",/never_early/],
    ["percent = 1 - Number.EPSILON;","percent = 1;",/never_early/],
    ["transferredBytes += previousChunk.byteLength;","transferredBytes += currentChunk.byteLength;",/pipeline/],
    ["transferredBytes}, previousChunk);","transferredBytes}, currentChunk);",/pipeline/],
    ["transferredBytes += finalChunk.byteLength;","transferredBytes += 0;",/pipeline/],
    ["percent: 1, totalBytes: transferredBytes","percent: 0, totalBytes: transferredBytes",/pipeline/],
    ["\t\t\tcontroller.enqueue(currentChunk);\n","",/pipeline/]
  ]){
    const changed=source.replace(before,after);
    assert.notEqual(changed,source);
    const mutant=progressModel(changed);
    assert.throws(()=>checkAnTT(mutant),target);
  }
  const ids=["source/utils/body.ts:81:22","source/utils/body.ts:86:3","source/utils/body.ts:107:3"];
  const assumptions="Finite normally completed stream, ordered transform calls then one flush, stable chunks and lengths, callable progress handler, no throws or re-entry. Nonnegative finite total and exactly representable cumulative byte sums up to Number.MAX_SAFE_INTEGER. JS division classified by comparison to one, assuming 1 - Number.EPSILON is strictly below one. No proof of exact fractions, reported total estimates, backpressure, cancellation, stream errors or monotonic percentages.";
  return {proof,ids,assumptions};
}
