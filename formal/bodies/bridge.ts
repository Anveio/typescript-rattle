// Instantiate the extracted value() interpreter on the actual Rattle
// bodies. This proof intentionally does not call the mapper's theorem()
// generator or rely on that generator's arithmetic certificates.
import assert from "node:assert/strict";
import {readModule,type Atom,type Body,type Expr,type Fn,type Comparison} from "../../mapper/interface.ts";
import {predicates as lowerPredicates} from "./predicates.ts";
import {template,type Check} from "./lower.ts";

const max=4294967295;
const files=["mapper/spans.rt","mapper/bounds.rt"];
const names=["payload_start","remaining","clamp_offset","relax_bound"];
const keys=["PayloadStart","Remaining","ClampOffset","RelaxBound"];
function index(i:number):string {
  return i?"(suc "+index(i-1)+")":"zero";
}
function comparisons(proof:string){
  const rows=new Map<string,string>();
  for(const [,op,a,relation,b] of proof.matchAll(/^Decision (lt|le|gt|ge|eq) x y = ([xy]) ([<≤≡]) ([xy])$/gm)){
    assert.ok(op&&a&&relation&&b&&!rows.has(op));
    rows.set(op,a+" "+relation+" "+b);
  }
  assert.equal(rows.size,5);
  return (op:Comparison["op"])=>{
    const name={"<":"lt","≤":"le",">":"gt","≥":"ge","≡":"eq"}[op];
    return rows.get(name)!;
  };
}
function instance(fn:Fn,k:number,relation:ReturnType<typeof comparisons>){
  assert.equal(fn.name,names[k]);
  assert.ok(fn.total&&fn.params.length&&fn.ensures.length);
  const key=keys[k]!;
  const args=fn.params.map((_,i)=>"x"+i);
  const variables=args.join(" ");
  const domains="ℕ → ".repeat(args.length);
  const env="env"+key, flags="test"+key, post="post"+key;
  const e="("+env+" "+variables+")", o="("+flags+" "+variables+")", p="("+post+" "+variables+")";
  const position=(name:string)=>{
    const i=fn.params.findIndex(param=>param.name===name);
    assert.ok(i>=0);return i;
  };
  function atom(v:Atom):string{
    if(v.type==="var")return v.name==="result"?"v":args[position(v.name)]!;
    assert.ok(Number.isSafeInteger(v.value)&&v.value>=0&&v.value<=max);
    return String(v.value);
  }
  function spec(v:Expr):string{
    if(v.type!=="binary")return atom(v);
    assert.ok(["+","-","*"].includes(v.op));
    return "("+spec(v.left)+" "+v.op+" "+spec(v.right)+")";
  }
  function comparison(c:Comparison):string{
    const a=spec(c.left),b=spec(c.right);
    if(c.op===">")return b+" < "+a;
    if(c.op==="≥")return b+" ≤ "+a;
    assert.ok(["≡","≤","<"].includes(c.op));
    return a+" "+c.op+" "+b;
  }
  // Contract expressions use the evaluator in natural-number mode.
  // The result binding exists only while checking postconditions.
  function term(v:Expr):string {
    if(v.type==="var"&&v.name==="result")return "(variable "+index(args.length)+")";
    if(v.type!=="binary")return leaf(v);
    const op={"+":"plus","-":"minus","*":"times"}[v.op];
    return "(binary "+op+" "+term(v.left)+" "+term(v.right)+")";
  }
  function runtimeComparison(c:Comparison,after=true):string {
    const store=after?"("+env+"After "+variables+" v)":e;
    const arg=(a:Expr)=>"(run "+store+" noBranches contract "+term(a)+")";
    return "compareValues (λ x y. "+relation(c.op)+") "+arg(c.left)+" "+arg(c.right);
  }
  const tests:string[]=[];
  const claims=["v ≤ "+max,...fn.ensures.map(c=>"("+[...c.when,c].map(comparison).join(" → ")+")")];
  const observed=fn.ensures.map(c=>"("+[...c.when,c].map(c=>runtimeComparison(c)).join(" → ")+")");
  const evidence="("+["omega",...fn.ensures.map(c=>"("+c.when.map((_,i)=>"λ g"+i+". ").join("")+"omega)")].join(", ")+")";
  const inputs=[...args.map(x=>x+" ≤ "+max),...fn.requires.map(comparison)];
  const observedInputs=[...args.map(x=>x+" ≤ "+max),...fn.requires.map(c=>runtimeComparison(c,false))];
  function leaf(a:Atom){
    if(a.type==="var")return "(variable "+index(position(a.name))+")";
    return "(literal "+atom(a)+")";
  }
  function tree(b:Body):{term:string;proof:string}{
    if(b.type==="if"){
      const c=b.condition;
      assert.ok(c.op==="<"||c.op===">");
      const xy=(c.op==="<"?[c.left,c.right]:[c.right,c.left]).map(atom).join(" ");
      const id=tests.length;
      const actual=relation(c.op);
      assert.ok(actual==="x < y"||actual==="y < x");
      const operand=(a:Atom)=>"(run "+e+" noBranches m "+leaf(a)+")";
      tests.push("branchChoice "+(actual==="x < y"?[c.left,c.right]:[c.right,c.left]).map(operand).join(" "));
      const left=tree(b.yes),right=tree(b.no);
      const meaning=(term:string)=>"(intended "+e+" "+o+" checked "+term+")";
      return {
        term:"(branch "+index(id)+" "+left.term+" "+right.term+")",
        proof:"(stepLeft (lt "+xy+") "+xy+" "+meaning(left.term)+" "+meaning(right.term)+" "+p+
          " (ltCorrect "+xy+") (λ then"+id+". "+left.proof+") (λ else"+id+". "+right.proof+"))"
      };
    }
    if(b.type!=="binary")return {term:leaf(b),proof:evidence};
    // Exact arithmetic fragment actually used by these four helpers.
    assert.ok(b.left.type!=="binary"&&b.right.type!=="binary","Prove nested intermediate arithmetic before adding it");
    assert.ok(b.op==="+"||b.op==="-");
    const xy=atom(b.left)+" "+atom(b.right);
    const term="(binary "+(b.op==="+"?"plus":"minus")+" "+leaf(b.left)+" "+leaf(b.right)+")";
    const proof=b.op==="+"?"(safeValue "+spec(b)+" "+p+" omega "+evidence+")":
      "(difference (lt "+xy+") "+xy+" "+p+" (ltCorrect "+xy+") omega omega "+evidence+")";
    return {term,proof};
  }
  const body=tree(fn.body);
  const goal="run"+key;
  return [
    "abbrev "+env+" : "+domains+"Env",
    ...args.map((x,i)=>env+" "+variables+" "+index(i)+" = present "+x),
    env+" "+variables+" "+index(args.length).replace("zero","n")+" = absent",
    "abbrev "+env+"After : "+domains+"ℕ → Env",
    ...[...args,"v"].map((x,i)=>env+"After "+variables+" v "+index(i)+" = present "+x),
    env+"After "+variables+" v "+index(args.length+1).replace("zero","n")+" = absent",
    "abbrev "+flags+" : "+domains+"Observe",
    ...tests.map((v,i)=>flags+" "+variables+" m "+index(i)+" = "+v),
    flags+" "+variables+" m "+index(tests.length).replace("zero","n")+" = raised (missing n)",
    "abbrev "+post+" : "+domains+"Post",
    post+" "+variables+" v = "+claims.join(" × "),
    "abbrev checked"+key+" : "+domains+"Post",
    "checked"+key+" "+variables+" v = v ≤ "+max+" × "+observed.join(" × "),
    "pub preMatches"+key+" : ("+variables+" : ℕ) → Path (Type 0) ("+inputs.join(" × ")+") ("+observedInputs.join(" × ")+")",
    "preMatches"+key+" "+variables+" = λ i. "+inputs.join(" × "),
    "pub postMatches"+key+" : ("+variables+" : ℕ) → Path Post ("+post+" "+variables+") (checked"+key+" "+variables+")",
    "postMatches"+key+" "+variables+" = λ i. "+post+" "+variables,
    "pub "+goal+" : ("+variables+" : ℕ) → "+inputs.join(" → ")+" →",
    "  Delivers (run "+e+" "+o+" checked "+body.term+") "+p,
    goal+" "+variables+" "+inputs.map((_,i)=>"h"+i).join(" ")+" =",
    "  deliver "+e+" "+o+" "+body.term+" "+p+" "+body.proof
  ].join("\n");
}

export function bridge(sources:Record<string,string>,evaluator:string,predicates:string) {
  const fns=files.flatMap(file=>readModule(sources[file]!));
  assert.deepEqual(fns.map(f=>f.name),names);
  return [evaluator,template("bridge.antt.in"),...fns.map((fn,k)=>instance(fn,k,comparisons(predicates))),""].join("\n");
}
export async function testBridge(sources:Record<string,string>,evaluator:string,predicates:string,check:Check) {
  for (const [i,from,to,goal] of [
    [0,"\n    separator + 4\n","\n    separator + 3\n","runPayloadStart"],
    [0,"\n    size - start\n","\n    start - size\n","runRemaining"],
    [0,"if requested < limit","if requested > limit","runClampOffset"],
    [1,"if gap < 1","if gap < 0","runRelaxBound"]
  ] as const) {
    const file=files[i]!;
    const content=sources[file]!;
    assert.equal(content.split(from).length,2);
    const proof=bridge({...sources,[file]:content.replace(from,to)},evaluator,predicates);
    assert.throws(()=>check(proof),new RegExp("\\b"+goal+"\\b"));
  }
  const path="mapper/runtime.ts";
  for(const [before,after,goal] of [
    ["return a <= b;","return a < b;","preMatchesPayloadStart"],
    ["return a === b;","return a >= b;","postMatchesPayloadStart"],
    ["return a < b;","return a > b;","postMatchesPayloadStart"]
  ] as const){
    const changed=await lowerPredicates({...sources,[path]:sources[path]!.replace(before,after)});
    const proof=bridge(sources,evaluator,changed.proof);
    assert.throws(()=>check(proof),new RegExp("\\b"+goal+"\\b"));
  }
}
