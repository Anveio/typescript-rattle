// Verify that running the complete AST-derived programs is observationally
// equal to the independent effect contracts. There is no source hash, test
// input or precomparison of the two programs here. AnTT checks equality
// under *every* interpretation, including stateful callees that throw.
import assert from "node:assert/strict";
import {prelude,template,type Check,type Bundle,type Entry} from "./lower.ts";
import {compile,type Plan,type Step} from "./certMachine.ts";
import {contracts} from "./certContracts.ts";

const file="mapper/proof.ts";
const calls="Ordered JS host and callee operations represented as state transitions, including captured variables, operand stack, allocation and exceptions.";
const arrays=" Standard dense arrays and iterators, fresh lexical bindings and the named callback contracts. Loop budgets range over all natural numbers.";
const info:readonly [number,string,string,string][]=[
  [48,"domainEffects","Initialize a zero-seeded table, perform guarded comparison passes in source order, return a projected witness only on stability and invoke empty on exhaustion.",calls+arrays],
  [53,"updateEffects","Read lower then current. Relax once, check overflow before stability, reject conflicts with literals, otherwise update the target then set changed.",calls+" The solver helpers and Map operations have their ordinary specified behavior."],
  [72,"theoremEffects","Build the parameter table and hypotheses, obtain the witness, traverse the body and concatenate the witness declaration, proof and generated obligations in order.",calls+arrays],
  [76,"expressionEffects","Emit literals or resolve variables directly. Translate both binary operands in order, construct fully delimited terms and request subtraction and ceiling obligations only in checked mode.",calls+" Finite expression trees, string concatenation and the recursive subexpression contract."],
  [100,"emptyEffects","Check a proof of contradiction against the original hypotheses before throwing a diagnostic carrying the source position, project and proof.",calls+" Standard Error and Object.assign."],
  [106,"obligationEffects","Name each obligation by index and nonempty part suffix, join grouped claims by product and append exactly one emitted goal.",calls+arrays],
  [110,"branchEffects","Visit then and else under complementary paths. At a leaf reset the goal list, bind the checked result, submit unconditional safety then each guarded postcondition.",calls+arrays+" Finite tree and recursive child contract."],
  [140,"proofEffects","Parse exactly once. Assemble and check the complete proof before exposing the project, proof or projected names.",calls+arrays],
  [148,"checkerEffects","Prepare a fresh project, invoke the selected binary without caching, validate both reports, issue the appropriate failure or throw, and request cleanup on every completed exit after directory creation.",calls+" Trusted files, path library, process, regex and failure semantics. Cleanup requests can themselves throw."]
];
const entries:Entry[]=info.map(([line,goal,contract,assumes])=>({line,goal,contract,assumes}));

// Give the exact instruction strings compact, collision-free numeric IDs
// shared by compiler output and contract. The dictionary is kept in the proof.
function alphabet(groups:Plan[]){
  const table=new Map<string,number>([["pop",0]]);
  function add(body:Plan){
    for(const item of body){
      if(typeof item==="string"){
        if(!table.has(item))table.set(item,table.size);
      } else if("left" in item){add(item.left);add(item.right);}
    }
  }
  groups.forEach(add);
  return table;
}
function emit(plan:Plan,table:Map<string,number>,contract:boolean):string{
  function step(op:Step):string{
    if(typeof op==="string"){
      const index=table.get(op);assert.notEqual(index,undefined);
      return contract?"(host "+index+")":"(perform "+index+")";
    }
    if(!("left" in op)){
      if(!contract)return op.kind;
      return op.kind==="give"?"(λ s. returned s (top s))":"(λ s. raised s (top s))";
    }
    const a=sequence(op.left),b=sequence(op.right);
    const pair=" "+a+" "+b+")";
    if(op.kind==="loop")return (contract?"(repeat obs (host 0) fuel":"(loop")+pair;
    if(op.kind==="finally")return (contract?"(protect":"(finallyDo")+pair;
    return (contract?"(select obs ":"(choose ")+op.kind+pair;
  }
  function sequence(xs:Plan):string{
    if(!xs.length)return contract?"(λ s. normal s)":"skip";
    if(xs.length===1)return step(xs[0]!);
    const mid=Math.floor(xs.length/2);
    return "("+(contract?"thenDo":"followedBy")+" "+sequence(xs.slice(0,mid))+" "+sequence(xs.slice(mid))+")";
  }
  return sequence(plan);
}
export async function certify(sources:Record<string,string>):Promise<Bundle>{
  const source=sources[file];assert.ok(source);
  const programs=await compile(source);
  const table=alphabet([...contracts.values(),...programs.values()]);
  const lines=[prelude,template("certify.antt.in")];
  for(const [op,id] of table)lines.push("-- "+id+" "+JSON.stringify(op));
  for(const {goal,line} of entries){
    const plan=programs.get(line),reference=contracts.get(line);
    assert.ok(plan&&reference);
    const src=emit(plan,table,false),want=emit(reference,table,true);
    const params="(S : Type 0) (host : ℕ → Action S) (obs : Test → S → Bit) (top : S → ℕ) (fuel : ℕ)";
    const args="S host obs top fuel";
    lines.push(
      "abbrev source"+line+" : Code",
      "source"+line+" = "+src,
      "abbrev spec"+line+" : "+params+" → Action S",
      "spec"+line+" "+args+" = "+want,
      "pub "+goal+" : "+params+" → run host obs top fuel source"+line+" ≡ spec"+line+" "+args,
      goal+" "+args+" = λ i. spec"+line+" "+args
    );
  }
  return {proof:lines.join("\n"),entries};
}

export async function testCertify(sources:Record<string,string>,check:Check){
  const src=sources[file]!;
  const edit=(a:string,b:string)=>{
    assert.equal(src.split(a).length,2,a);
    return {...sources,[file]:src.replace(a,b)};
  };
  const original=await certify(sources);
  const cases=[
    [48,"round <= fn.params.length","round < fn.params.length"],
    [48,"if (!changed)","if (changed)"],
    [53,"relax_bound(lower, current, gap)","relax_bound(current, lower, gap)"],
    [53,"minimum.set(b.name, next)","minimum.set(a.name, next)"],
    [72,"visit(fn.body,hypotheses)","visit(fn.body,[])"],
    [72,'assignment.join(", ")','assignment.join(" ")'],
    [76,"expr(e.right,body)","expr(e.right,false)"],
    [76,'goals.push(b + " ≤ " + a)','goals.push(a + " ≤ " + b)'],
    [100,'hypotheses, "0 < 0"','hypotheses, "0 ≤ 0"'],
    [100,"checkAnTT(proof,[fn]);","checkAnTT(prelude,[fn]);"],
    [106,'join(" × ")));','join(" → ")));'],
    [110,'?"≥":"≤"','?">":"≤"'],
    [110,"obligation(path,goals)","obligation([],goals)"],
    [110,"if (c.when.length)","if (!c.when.length)"],
    [140,"checkAnTT(proof,functions);","checkAnTT(prelude,functions);"],
    [140,"functions.map(theorem)","functions.map(comparison)"],
    [148,'["check","--no-cache","src"]','["check","src"]'],
    [148,"checked[1] !== summary[1]","checked[1] === summary[1]"],
    [148,'rmSync(dir,{recursive:true,force:true})','rmSync(dir,{recursive:true,force:false})'],
    [148,"0 with holes","1 with holes"],
    [148,"if (r.error) throw r.error;","if (r.error) return;"]
  ] as const;
  for(const [line,a,b] of cases){
    const changed=await certify(edit(a,b));
    assert.notEqual(changed.proof,original.proof);
    const goal=entries.find(row=>row.line===line)!.goal;
    assert.throws(()=>check(changed.proof),new RegExp("\\b"+goal+"\\b"),goal+" mutation "+a);
  }
  for(const [a,b] of [
    ["function bound(","async function bound("],
    ["const lower = value(a);","const lower = await value(a);"],
    ["const current = value(b);","const current = value?.(b);"],
    ["expr(e.right,body)","expr((sideEffect(),e.right),body)"],
  ] as const){
    await assert.rejects(certify(edit(a,b)));
  }
  const grouped=await certify(edit("minimum.set(b.name, next)","minimum.set((b.name), (next))"));
  assert.equal(grouped.proof,original.proof);
}
