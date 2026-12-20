// A grammar is a complete source skeleton with @name@ nonterminals. Every
// slot has a closed set of productions, translated here into a semantic
// value. Never splice arbitrary TypeScript input into a proof.
import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
export type Entry = {line:number; goal:string; contract:string; assumes:string; file?:string};
export type Bundle = {entries:Entry[];proof:string};
export type Check = (text:string)=>void;
export function template(file:string) {
  return readFileSync(new URL("./"+file,import.meta.url),"utf8").replaceAll("\r\n","\n");
}
type Choices = Record<string,readonly string[]>;
export function lower<T extends Choices>(grammar:string,source:string,choices:T) {
  const parts=grammar.split(/@([a-zA-Z][a-zA-Z0-9]*)@/);
  const result:Record<string,string>=Object.create(null);
  let tail=source.replaceAll("\r\n","\n");
  for(let i=0;i<parts.length;i++){
    const name=parts[i]!;
    if(i%2===0){
      assert.ok(tail.startsWith(name),"Unsupported TypeScript around "+tail.slice(0,60));
      tail=tail.slice(name.length);
      continue;
    }
    const token=[...choices[name]??[]].sort((a,b)=>b.length-a.length).find(x=>tail.startsWith(x));
    assert.ok(token,"Unsupported "+name+" near "+tail.slice(0,60));
    assert.ok(!(name in result),"Repeated slot "+name);
    result[name]=token;
    tail=tail.slice(token.length);
  }
  assert.equal(tail,"","Unexpected source after grammar");
  assert.deepEqual(Object.keys(result).sort(),Object.keys(choices).sort());
  return result as {[K in keyof T]: string};
}
export function mutants(source:string,generate:(source:string)=>Bundle,check:Check,
                        cases:readonly (readonly [string,string,string])[]) {
  const original=generate(source).proof;
  for(const [before,after,goal] of cases) {
    assert.equal(source.split(before).length,2,before);
    const changed=generate(source.replace(before,after)).proof;
    assert.notEqual(changed,original,goal);
    assert.throws(()=>check(changed),new RegExp("\\b"+goal+"\\b"),goal);
  }
  assert.throws(()=>generate(source+"\nunknownCall();"),/Unexpected source/);
}
export const prelude=`from Prim.Native.Nat use ℕ, zero, suc, ◌+◌, ◌-◌, ◌<◌, ◌≤◌
infix 4 ◌≡◌
abbrev ◌≡◌ : {A : Type 0} → A → A → Type 0
◌≡◌ {A = A} a b = Path A a b
`;
