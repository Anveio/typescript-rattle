import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {bind} from "../register.mjs";
import {readModule} from "../mapper/interface.mjs";
import {prove} from "../mapper/proof.mjs";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const distance=read("native/distance.rt");
const {proof}=prove(distance);
assert.match(proof,/obligation0part1/);
const fn=bind(readModule(distance)[0]);
for(const x of [0,1,2,4294967294,4294967295])for(const y of [0,1,2,4294967294,4294967295]){
  assert.equal(fn(x,y),Math.abs(x-y));
}
for(const mutant of [
  distance.replace("b - a","a - b"),distance.replace("a - b","b - a"),
  distance.replace("-> u32","-> u32 ensures { a < b → b < a → result ≡ 0 }").replace("a - b","b - a")
])assert.throws(()=>prove(mutant),/TacticRefused/);
for(const condition of ["a + 1 < b","a < b + 1","a == b","a <= b"])
  assert.throws(()=>readModule(distance.replace("a < b",condition)),SyntaxError);

const policy=read("ky/policy/both.rt");
for(const file of ["ky/policy/partial.rt","ky/policy/both.rt"]){
  prove(read(file));
  const [flag,first]=readModule(read(file)).map(bind);
  for(const [i,expected] of [0,1,0,1,1].entries())assert.equal(flag(i),expected);
  assert.throws(()=>flag(5),/requires/);
  if(!first) continue;
  for(let mask=0;mask<32;mask++){
    const bits=Array.from({length:5},(_,i)=>(mask>>i)&1);
    assert.equal(first(...bits),bits.includes(1)?bits.indexOf(1):5);
  }
  assert.throws(()=>first(0,0,0,2,0),/requires/);
}
const broken=policy.replace("if b > 0 { 1 }","if b > 0 { 2 }");
assert.notEqual(policy,broken);
assert.throws(()=>prove(broken),/TacticRefused/);
assert.throws(()=>bind(readModule(broken)[1])(0,1,1,0,0),/ensures/);
console.log("PASS guarded postconditions, conditional arithmetic safety and Ky priority mutations");
