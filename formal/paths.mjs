// Instantiate a structural theorem using the production path traversal.
// Branch destinations, complements, safety path and guard filter are parameters.
// The rest of visit() must retain the reviewed structure. The handwritten
// correspondence to AnTT does not establish TS or string-renderer semantics.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {proposition} from "../mapper/proof.ts";

const read=file=>readFileSync(new URL(file,import.meta.url),"utf8").replaceAll("\r\n","\n");
const template=read("./paths.antt.in");
function model(source) {
  const start=source.indexOf("  function visit(");
  const end=source.indexOf("  visit(fn.body,hypotheses);",start);
  assert.ok(start>0 && end>start);
  const visit=source.slice(start,end);
  const edges=/visit\(node\.(yes|no),\[\.\.\.path,comparison\(c\)\]\);\s*visit\(node\.(yes|no),\[\.\.\.path,comparison\(\{\.\.\.c,op:c\.op==="<"\?"([<>≥≤])":"([<>≥≤])"\}\)\]\);/;
  const safety=/obligation\((path|\[\.\.\.path,"0 < 0"\]),goals\);/;
  const guarded=/if \((c\.when\.length|false)\) \{/;
  const skeleton=visit.replace(edges,"#edges").replace(safety,"#safety").replace(guarded,"#guarded");
  assert.equal(createHash("sha256").update(skeleton).digest("hex"),
    "e8744cff631d7d49df9cb70549787262fba2ab5f5ccca5a289f3b28cf6996036","Review changes to visit() against the structural path model");
  const [,left,right,negLt,negGt]=visit.match(edges);
  const [,path]=visit.match(safety);
  const [,filter]=visit.match(guarded);
  const arm={yes:"l",no:"r"};
  const predicates=[];
  for(const [name,lt,gt] of [["Yes","<",">"],["No",negLt,negGt]]){
    predicates.push("abbrev "+name+" : Op → ℕ → ℕ → Type 0");
    for(const [dir,symbol] of [["less",lt],["more",gt]]){
      const relation=proposition("x","y",symbol);
      assert.match(relation,/^[xy] [<≤] [xy]$/);
      predicates.push(name+" "+dir+" x y = "+relation);
    }
  }
  const always=path==="path"?"H":"(H × (0 < 0))";
  const post=filter==="false"?"(0 ≤ 0)":"Printed H cs";
  const rules=[
    "Emitted (leaf S U cs) H = ("+always+" → (S × U)) × "+post,
    "Emitted (branch o x y l r) H = Emitted "+arm[left]+" (H × Yes o x y) × Emitted "+arm[right]+" (H × No o x y)"
  ];
  return template.replace("-- BRANCH",predicates.join("\n")).replace("-- EMIT",rules.join("\n"));
}

export function testPaths(checkAnTT) {
  const source=read("../mapper/proof.ts");
  const proof=model(source);
  checkAnTT(proof);
  for(const [before,after,target] of [
    ['?"≥":"≤"','?">":"≤"',/falsity/],
    ["visit(node.yes,","visit(node.no,",/pathsSound/],
    ["obligation(path,goals);",'obligation([...path,"0 < 0"],goals);',/pathsSound/],
    ["if (c.when.length) {","if (false) {",/pathsSound/]
  ]){
    const mutant=model(source.replace(before,after));
    assert.notEqual(mutant,proof);
    assert.throws(()=>checkAnTT(mutant),target);
  }
  const changed=source.replace("expr(node,true)","expr(node,false)");
  assert.throws(()=>model(changed),/Review changes/);
  console.log("PASS exhaustive disjoint branches, selected-leaf safety, guarded claims and path mutations");
  return proof;
}
