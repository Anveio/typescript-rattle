// Prove the union-checking model and instantiate it from *emitted* types.
// Scope: nonempty unions of valid u32 literals. The TS checker, inference,
// distribution of conditional types and the reviewed source correspondence
// are trusted. Widened numbers rely on runtime checks.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {transform} from "../mapper/generate.ts";

const read=file=>readFileSync(new URL(file,import.meta.url),"utf8").replaceAll("\r\n","\n");
const template=read("signatures.antt.in");
const pairs=[["x","x"],["x","y"],["y","x"],["x","7"],["7","y"]];
const clauses=["<","≤","≡","≥",">"].flatMap(op=>pairs.map(([a,b])=>[a,op,b]));
const requirements=clauses.map(row=>"requires { "+row.join(" ")+" }");
const input="pub fn probe(x: u32, y: u32) -> u32 "+requirements.join(" ")+" { x }";

function review(file,marker,hash) {
  const source=read("../mapper/"+file);
  assert.ok(source.includes(marker));
  assert.equal(createHash("sha256").update(source.slice(source.indexOf(marker))).digest("hex"),
    hash,"Review "+file+" against the literal union model");
}

function relation(a,op,b) {
  if(op===">")return b+" < "+a;
  if(op==="≥")return b+" ≤ "+a;
  return a+" "+op+" "+b;
}

function model(text) {
  const lines=text.split("\n").filter(line=>line.includes("(...args: ["));
  assert.equal(lines.length,2);
  const generics="<const T0 extends number, const T1 extends number>(...args: [x: T0, y: T1] & ";
  const types=lines.map((line,i)=>{
    const prefix=(i?"  check":"  ")+generics;
    const suffix=i?"): readonly [T0, T1];":"): number;";
    assert.ok(line.startsWith(prefix) && line.endsWith(suffix),"unexpected call signature");
    const checks=line.slice(prefix.length,-suffix.length).split(" & ");
    assert.deepEqual(checks.splice(0,2),["U32Arg<T0>","U32Arg<T1>"],"missing argument check");
    assert.equal(checks.length,clauses.length,"missing requirement");
    return checks;
  });
  assert.deepEqual(types[0],types[1],"direct call and check disagree");

  const goals=[];
  for(const [i,check] of types[0].entries()){
    const [,a,b,op,msg]=check.match(/^Requirement<(T[01]|\d+), (T[01]|\d+), "([<≤≡≥>])", (".*")>$/) ?? [];
    assert.ok(a,"unrecognized requirement");
    assert.equal(JSON.parse(msg),requirements[i]);
    const [left,expected,right]=clauses[i];
    const term=s=>s==="T0"?"x":s==="T1"?"y":s;
    const actual=relation(term(a),op,term(b));
    const wanted=relation(left,expected,right);
    const same=left===right;
    if(same)assert.match(a+b,/^\d+$/,"diagonal must be a fixed comparison");
    const vars=same?"x":"x y";
    const forward="forward"+i, backward="backward"+i;
    goals.push("", "-- "+requirements[i],
      "pub "+forward+" : ("+vars+" : ℕ) → "+actual+" → "+wanted,
      forward+" "+vars+" h = omega",
      "pub "+backward+" : ("+vars+" : ℕ) → "+wanted+" → "+actual,
      backward+" "+vars+" h = omega");
    const yes="acceptSound"+i, all="acceptComplete"+i;
    if(same){
      const predicate="(λ x. "+wanted+") ("+actual+")";
      const every="((p : Route) → "+relation("(pick xs p)",expected,"(pick xs p)")+")";
      goals.push("pub "+yes+" : (xs : Union) → "+actual+" → "+every,
        yes+" = foldSound "+predicate+" "+forward,
        "pub "+all+" : (xs : Union) → "+every+" → "+actual,
        all+" = foldComplete "+predicate+" "+backward);
    }else{
      // A constant operand ignores the corresponding dummy choice.
      const value=v=>v==="x"?"(pick xs p)":v==="y"?"(pick ys q)":v;
      const every="((p q : Route) → "+relation(value(left),expected,value(right))+")";
      const predicate="(λ x y. "+actual+") xs ys";
      const choices="(pick xs p) (pick ys q)";
      goals.push("pub "+yes+" : (xs ys : Union) → Pairs "+predicate+" → "+every,
        yes+" xs ys h p q = "+forward+" "+choices+" (pairSound "+predicate+" h p q)",
        "pub "+all+" : (xs ys : Union) → "+every+" → Pairs "+predicate,
        all+" xs ys h = pairComplete "+predicate+" (λ p q. "+backward+" "+choices+" (h p q))");
    }
  }
  return template.replace("-- REQUIREMENTS",goals.join("\n"));
}

export function testSignatures(checkAnTT) {
  review("generate.ts","  for (const fn of functions)","ac5744ad96c01af4848103ccc7d00eb47e2a01eea2d9bf61cf367311eaff537b");
  review("rules.ts","type PairOrders","8f8bffef668d3b2119294f22880d65de827c8f409c7f01f37f61e61c00e8e5de");
  const {text,diagnostics}=transform(input);
  assert.equal(diagnostics,undefined);
  const proof=model(text);
  checkAnTT(proof);
  for(const [before,after,goal] of [
    ['Requirement<0, 0, "<"','Requirement<0, 1, "<"',"forward0"],
    ['Requirement<T0, T1, "<"','Requirement<T1, T0, "<"',"forward1"],
    ['Requirement<T0, T1, "≤"','Requirement<T0, T1, "<"',"backward6"]
  ]) {
    const changed=text.replaceAll(before,after);
    assert.notEqual(changed,text);
    const mutant=model(changed);
    assert.throws(()=>checkAnTT(mutant),new RegExp("TacticRefused: in ."+goal));
  }
  assert.throws(()=>model(text.replace("U32Arg<T1> & ","")),/missing argument check/);
  assert.throws(()=>model(text.replace(/Requirement<0, 0, .*?> & /,"")),/missing requirement/);
  assert.throws(()=>model(text.replace("Requirement<T0, T1,","Requirement<T1, T0,")),/disagree/);
  console.log("PASS AnTT literal union pairs, repeated operands and 25 generated checks on both signatures, six rejected mutations");
  return proof;
}
