// A local simulation theorem for checkDomain's production edge update.
// lo and old are lower bounds. For every genuine solution (p,q) extending
// those bounds, the update must still be <= q. It must satisfy the edge
// itself and never decrease old. An overflow or a conflict with a literal
// target must exclude every such solution. This does not assume termination
// or completeness of the outer fixed-point loop.
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdirSync,rmSync} from "node:fs";
import {readModule} from "../mapper/interface.ts";
import {checkAnTT,prove} from "../mapper/proof.ts";

const read=name=>readFileSync(new URL("../mapper/"+name,import.meta.url),"utf8");
const cap="4294967295";

function updateModel(rt,ts) {
  const fns=readModule(rt);
  assert.equal(fns.length,1);
  const [fn]=fns;
  assert.equal(fn.name,"relax_bound");
  assert.deepEqual(fn.params.map(p=>p.name),["lower","current","gap"]);
  assert.deepEqual(fn.requires.map(c=>c.text),["gap ≤ 1"]);

  // Fail closed for new control flow. Generate proof terms only from the
  // whitelist below. This tests the import arguments, the overflow guard
  // and the actual value passed to minimum.set.
  const block=ts.match(/function bound\(a: Atom, b: Atom, gap: 0 \| 1\): void \{([^{}]*)\}/);
  assert.ok(block,"Review the bound update");
  const code=block[1].replace(/\/\/[^\n]*/g,"").replace(/\s+/g," ").trim();
  const parsed=code.match(/^const lower = value\(a\); const current = value\(b\); const next = relax_bound\((lower|current), (lower|current), gap\); if \(next (<|>) lower\) return empty\(\); if \(next === current\) return; if \(b.type === "num"\) return empty\(\); minimum.set\(b.name, (next|current|lower)\); changed = true;$/);
  assert.ok(parsed,"Review the solver control flow");
  const [,first,second,overflow,write]=parsed;
  const names={lower:"lo",current:"old",gap:"d"};
  const env={lower:names[first],current:names[second],gap:"d"};
  const lines=["from Prim.Native.Nat use ℕ, ◌+◌, ◌<◌, ◌≤◌",""];
  const admissible=["lo ≤ "+cap,"old ≤ "+cap,"d ≤ 1"];
  const solution=["lo ≤ p","old ≤ q","p + d ≤ q","q ≤ "+cap];
  let count=0;
  function claim(kind,path,goals) {
    const name=kind+(count++);
    const assumptions=[...admissible,...path];
    const args=assumptions.map((_,i)=>"h"+i).join(" ");
    lines.push("pub "+name+" : (lo old d p q : ℕ) → "+assumptions.join(" → ")+" → "+
      goals.map(g=>"("+g+")").join(" × "),name+" lo old d p q "+args+" = omega","");
  }
  function term(e) {
    if(e.type==="num")return String(e.value);
    if(e.type==="var") {
      assert.ok(Object.hasOwn(env,e.name));
      return env[e.name];
    }
    assert.equal(e.op,"+");
    return "("+term(e.left)+" + "+term(e.right)+")";
  }
  function explore(node,path){
    if(node.type==="if"){
      const {left,right,op}=node.condition;
      const l=term(left), r=term(right);
      const [a,b]=op==="<"?[l,r]:[r,l];
      explore(node.yes,[...path,a+" < "+b]);
      explore(node.no,[...path,b+" ≤ "+a]);
      return;
    }
    const n=term(node);
    const error=overflow==="<"?n+" < lo":"lo < "+n;
    const normal=[...path,overflow==="<"?"lo ≤ "+n:n+" ≤ lo"];
    claim("overflow",[...path,error,...solution],["0 < 0"]);
    // The equality branch returns without writing. The strict alternatives
    // below are the two ways in which equality can fail.
    claim("stable",[...normal,n+" ≤ old","old ≤ "+n],["lo + d ≤ old"]);
    for(const condition of [n+" < old","old < "+n]){
      const change=[...normal,condition];
      const target=write==="next"?n:names[write];
      claim("literal",[...change,...solution,"q ≤ old"],["0 < 0"]);
      claim("increase",change,["old < "+target,"lo + d ≤ "+target,target+" ≤ "+cap]);
      claim("least",[...change,...solution],[target+" ≤ q"]);
    }
  }
  explore(fn.body,[]);
  return lines.join("\n");
}

export function testSolver() {
  const rt=read("bounds.rt"), ts=read("proof.ts");
  const proof=updateModel(rt,ts);
  checkAnTT(proof);
  prove(rt);
  for(const [file,before,after] of [
    ["rt","lower + 1 } else","lower } else"],
    ["ts","next < lower","next > lower"],
    ["ts","minimum.set(b.name, next)","minimum.set(b.name, current)"]
  ]){
    const edited=(file==="rt"?rt:ts).replace(before,after);
    assert.notEqual(edited,file==="rt"?rt:ts);
    const mutant=updateModel(file==="rt"?edited:rt,file==="ts"?edited:ts);
    assert.throws(()=>checkAnTT(mutant),/TacticRefused: in .(overflow|stable|literal|increase|least)/);
  }
  console.log("PASS edge update, least admissible bound, rejection soundness and three source mutations");

  // A false empty-domain claim cannot be accepted even if the search fails.
  for(const [input,before,after] of [
    ["4294967295 < x", "4294967295 < x0","4294967294 < x0"],
    ["x < 0", "x0 < 0","x0 < 1"],
    ["x < y } requires { y ≤ x", "x0 < x1","x0 ≤ x1"]
  ]){
    const source="pub fn bad(x:u32,y:u32)->u32 requires { "+input+" } { x }";
    assert.throws(()=>prove(source),error=>{
      assert.match(error.message,/no valid u32 inputs/);
      assert.match(error.proof,/pub impossible0 : .* → 0 < 0/);
      const forged=error.proof.replace(before,after);
      assert.notEqual(forged,error.proof);
      assert.throws(()=>checkAnTT(forged),/TacticRefused: in .impossible0/);
      return true;
    });
  }
  const {proof:limit}=prove("pub fn edge(x:u32)->u32 requires { 4294967294 < x } { x }");
  assert.match(limit,/witness0 = \(4294967295, omega\)/);
  console.log("PASS empty-domain certificates, forged rejections and maximum-value witness");
  return proof;
}

if(import.meta.main){
  const out=new URL("../.rattle-proofs/solver/",import.meta.url);
  rmSync(new URL("src/Lib.antt",out),{force:true});
  const proof=testSolver();
  mkdirSync(new URL("src/",out),{recursive:true});
  writeFileSync(new URL("antt-project.json",out),'{"name":"solver","native-extensions":["nat"]}\n');
  writeFileSync(new URL("src/Lib.antt",out),proof);
}
