import assert from "node:assert/strict";
import {mkdirSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {checkAnTT,lowerBounds,proposition} from "../mapper/proof.mjs";
import {model} from "./generate.mjs";
import {lowering} from "./lowering.mjs";

const rules=readFileSync(new URL("../mapper/rules.txt",import.meta.url),"utf8");
const out=new URL("../.rattle-proofs/ordering/",import.meta.url);
rmSync(new URL("src/Lib.antt",out),{force:true});
const order=model(rules);
const proof=order+"\n"+lowering();
checkAnTT(proof);
console.log("PASS AnTT decimal ordering, five comparison policies and u32 limit");
console.log("PASS 20 AnTT implications for the mapper's bound and predicate translations");

const loose=(x,y,op,emit)=>lowerBounds(x,y,op,(a,b,d)=>emit(a,b,op==="<"?0:d));
const strict=(x,y,op)=>proposition(x,y,op==="≥"?">":op);
assert.throws(()=>checkAnTT(order+"\n"+lowering(loose)),/TacticRefused: in .boundsSound0/);
assert.throws(()=>checkAnTT(order+"\n"+lowering(lowerBounds,strict)),/TacticRefused: in .predicateComplete3/);
console.log("PASS AnTT rejects both weakened and strengthened comparison translations");

for(const [before,after,goal] of [
  ['"012345678"', '"01234567"', "headCorrect"],
  ['"<": -1,', '"<": -1 | 0,', "policy0case1"],
  ["4294967295", "4294967294", "capCorrect"]
]){
  const changed=rules.replace(before,after);
  assert.notEqual(changed,rules);
  const mutant=model(changed);
  assert.throws(()=>checkAnTT(mutant),new RegExp("TacticRefused: in ."+goal));
  console.log("PASS AnTT rejects mutation at",goal);
}
assert.throws(()=>model(rules.replace("LexOrder<X,Y>","LexOrder<Y,X>")),/Unreviewed change/);
console.log("PASS a changed recursion rule requires review");

mkdirSync(new URL("src/",out),{recursive:true});
writeFileSync(new URL("antt-project.json",out),'{"name":"ordering","native-extensions":["nat"]}\n');
writeFileSync(new URL("src/Lib.antt",out),proof);
