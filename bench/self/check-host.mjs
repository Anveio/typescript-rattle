// Dynamic cross-check of assumptions made by the AnTT interpreter proofs.
// Execute the production loader and real .rt files on either supported host.
import assert from "node:assert/strict";
import "../../register.mjs";

const {remaining,clamp_offset,payload_start}=await import("../../mapper/spans.rt");
const {relax_bound}=await import("../../mapper/bounds.rt");
const max=2**32-1;
const results={accepted:0,rejected:0};
function expect(fn,args,answer){
  if(answer===undefined){
    assert.throws(()=>fn(...args),RangeError);
    assert.throws(()=>fn.check(...args),RangeError);
    results.rejected++;
  }else{
    assert.equal(fn(...args),answer);
    const checked=fn.check(...args);
    assert.deepEqual(checked,args);
    assert.ok(Object.isFrozen(checked));
    results.accepted++;
  }
}
function exercise(a,b){
  expect(payload_start,[a],a+4<=max?a+4:undefined);
  expect(remaining,[a,b],a>=b?a-b:undefined);
  expect(clamp_offset,[a,b],Math.min(a,b));
  for(const gap of [0,1]){
    const updated=Math.max(b,a+gap);
    expect(relax_bound,[a,b,gap],updated>max?0:updated);
  }
}
const edges=[0,1,2,3,4,7,8,9,10,99,100,255,256,65535,65536,
  2**31-1,2**31,2**31+1,max-5,max-4,max-3,max-2,max-1,max];
for(const x of edges)for(const y of edges)exercise(x,y);
let seed=0x106da;
function next(){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  return seed;
}
for(let i=0;i<10000;i++)exercise(next(),next());
for(const [fn,valid] of [[payload_start,[0]],[remaining,[max,0]],
                        [clamp_offset,[0,max]],[relax_bound,[0,max,1]]]){
  expect(fn,valid.slice(1));
  expect(fn,[...valid,0]);
  for(const i of valid.keys())for(const bad of [-1,max+1,0.5,Infinity,-Infinity,NaN,null,undefined,"1",1n]){
    expect(fn,valid.with(i,bad));
  }
}
expect(relax_bound,[0,0,2]);
console.log("PASS",typeof Bun==="undefined"?process.version:"Bun "+Bun.version,
  "production helper calls and input checks",results);
