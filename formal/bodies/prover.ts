// A narrow source grammar, not a general JavaScript semantics. Only complete
// programs matching the grammar are translated. Every alternation selects
// actual operator, operand, branch, binder or effect data for theorems below.
import assert from "node:assert/strict";
import {readModule,type Expr} from "../../mapper/interface.ts";
import {lower,template,type Bundle,type Check} from "./lower.ts";

const grammar=template("prover.syntax");
const choices:Record<string,readonly string[]>={
  cap:["4294967295", "4294967294"],
  location:["{start}", "{start:0}"],
  key:["table.get(name)", "table.get(\"result\")"],
  missing:["===", "!=="],
  forward:["[\"<\",\"≤\",\"≡\"]", "[\"<\"]", "[\"<\",\"≡\"]"],
  forwardPair:["a,b", "b,a"],
  forwardGap:["1 : 0", "0 : 0", "0 : 1"],
  reverse:["[\">\",\"≥\",\"≡\"]", "[\">\"]", "[\">\",\"≡\"]"],
  reversePair:["b,a", "a,b"],
  reverseGap:["1 : 0", "0 : 0", "0 : 1"],
  gt:["b + \" < \" + a", "a + \" < \" + b", "b + \" ≤ \" + a"],
  ge:["b + \" ≤ \" + a", "a + \" ≤ \" + b", "b + \" < \" + a"],
  direct:["a + \" \" + op + \" \" + b", "b + \" \" + op + \" \" + a"],
  seed:["p.name, 0", "p.name, 1"],
  literal:["===", "!=="],
  round:["<=", "<"],
  relax:["lower, current", "current, lower"],
  overflow:["<", ">"],
  write:["next", "current", "lower"],
  changed:["true", "false"],
  dispatch:["left,right,op,bound", "right,left,op,bound"],
  stop:["!changed", "changed"],
  assigned:["p.name", "fn.name"],
  varname:["\"x\" + i", "\"h\" + i", "\"x\" + 0"],
  recurse:["e.right,body", "e.right,false", "e.left,body"],
  term:["a + \" \" + e.op + \" \" + b", "b + \" \" + e.op + \" \" + a"],
  floor:["b + \" ≤ \" + a", "a + \" ≤ \" + b"],
  ceiling:["term + \" ≤ \" + maximum", "a + \" ≤ \" + maximum"],
  arguments:["expr(c.left),expr(c.right)", "expr(c.right),expr(c.left)"],
  u32:["\" ≤ \"", "\" < \""],
  arrow:["join(\" → \")", "join(\" × \")"],
  hypname:["\"h\"+i", "\"x\"+i", "\"h\"+0"],
  false:["\"0 < 0\"", "\"0 ≤ 0\""],
  refute:["checkAnTT(proof,[fn]);", "void proof;"],
  wrapGoal:["\"(\"+g+\")\"", "g", "\"(\"+g+g+\")\""],
  and:["\" × \"", "\" → \""],
  yes:["node.yes", "node.no"],
  no:["node.no", "node.yes"],
  complement:["\"≥\":\"≤\"", "\">\":\"≤\"", "\"≥\":\"<\""],
  checked:["true", "false"],
  unconditional:["!c.when.length", "c.when.length", "false"],
  guarded:["if (c.when.length)", "if (false)"],
  root:["fn.body,hypotheses", "fn.body,[]", "fn.body,goals"],
  binder:["\"(\" + n + \" : ℕ)\"", "\"(\" + n + \" : Type 0)\"", "\"(\" + n + \" : ℕ\""],
  wrapHyp:["\"(\" + h + \")\"", "h", "\"(\" + h + h + \")\""],
  witness:["\" × (\"", "\" → (\""],
  pieces:["pieces.join(\"\")", "\"\""],
  compile:["functions.map(theorem).join(\"\")", "\"\""],
  verify:["checkAnTT(proof,functions);", "void proof;"],
  reported:["fn.name", "fn.start"],
  reuse:["\"check\",\"--no-cache\",\"src\"", "\"check\",\"src\""],
  status:["r.status !== 0", "r.status !== 1"],
  equal:["checked[1] !== summary[1]", "false"],
  artifact:["proof","project"],
  directory:["dir","tmpdir()"],
  rejected:["0","1"],
  holes:["0","1"],
  omitted:["0","1"],
  detail:["Refused|Mismatch|Error|error:", "Refused|Mismatch|Error", "Mismatch|Error|error:"],
  cleanup:["rmSync(dir,{recursive:true,force:true});", "void dir;"]
};

type Slot=(key:string)=>string;
const relations=[["lt","<"],["le","≤"],["eq","≡"],["ge","≥"],["gt",">"]] as const;
function operators(get:Slot) {
  const output:string[]=[];
  for(const [target,name] of [["Edges","edgesExact"],["Predicate","predicateExact"]] as const){
    output.push("abbrev "+target+" : Relation → ℕ → ℕ → Type 0");
    const proofs:string[]=[];
    for(const [r,op] of relations){
      const formulas:string[]=[];
      if(target==="Edges"){
        for(const dir of ["forward","reverse"]){
          if(!get(dir).includes('"'+op+'"'))continue;
          const [a,b]=get(dir+"Pair").split(",");
          const gap=get(dir+"Gap").split(" : ")[op===(dir==="forward"?"<":">")?0:1];
          formulas.push("("+a+" + "+gap+" ≤ "+b+")");
        }
      } else {
        const code=get(r==="gt"||r==="ge"?r:"direct");
        const operator=code.match(/" ([<≤]) "/)?.[1]??op;
        formulas.push(code[0]+" "+operator+" "+code.at(-1));
      }
      output.push(target+" "+r+" a b = "+(formulas.join(" × ")||"0 ≤ 0"));
      proofs.push(name+" "+r+" a b = (λ "+(formulas.length===2?"(h,k)":"h")+". omega, λ h. omega)");
    }
    output.push("pub "+name+" : (r : Relation) (a b : ℕ) →",
      "  ("+target+" r a b → Holds r a b) × (Holds r a b → "+target+" r a b)",...proofs);
  }
  return output.join("\n");
}

function paths(get:Slot) {
  const [lt,gt]=get("complement").replaceAll('"',"").split(":");
  const relation=(op:string|undefined)=>op==="≥"?"y ≤ x":op===">"?"y < x":op==="≤"?"x ≤ y":"x < y";
  const cases=[
    "abbrev Yes : Op → ℕ → ℕ → Type 0","Yes less x y = x < y","Yes more x y = y < x",
    "abbrev No : Op → ℕ → ℕ → Type 0","No less x y = "+relation(lt),"No more x y = "+relation(gt)
  ];
  const arm=(edge:string)=>get(edge)==="node.yes"?"l":"r";
  const post=get("guarded")==="if (false)"?"(0 ≤ 0)":"Printed H cs";
  const rules=[
    "Emitted (leaf S U cs) H = (H → (S × U)) × "+post,
    "Emitted (branch o x y l r) H = Emitted "+arm("yes")+" (H × Yes o x y) × Emitted "+arm("no")+" (H × No o x y)"
  ];
  return template("../paths.antt.in").replace(/^from Prim.*$/m,"").replace("-- BRANCH",cases.join("\n")).replace("-- EMIT",rules.join("\n"));
}

function updateCases(){
  // Exhaustive split on the guards from relax_bound's contract. n is the
  // actual result, constrained solely by its checked postconditions.
  const lines:string[]=[];
  for(const [cases,eq] of [
    ["(left h) dd aa","u h"],
    ["(right h) (right z) aa","v h (omega)"],
    ["(right h) (left pos) (left small)","w h pos small"],
    ["(right h) (left pos) (right cap)","overflowing (omega) pos"]
  ]){
    lines.push("updateCases a b d n p q x y gap (u,v,w,overflowing) "+cases+" =",
      "  (λ err lo old valid capped. omega ("+eq+"),",
      "   λ ok same. omega ("+eq+"),",
      "   λ ok rise. omega ("+eq+"),",
      "   λ ok fall. omega ("+eq+"),",
      "   λ ok lo old valid. omega ("+eq+"),",
      "   λ ok rise lo valid. omega ("+eq+"))");
  }
  return lines.join("\n");
}

// Symbolic string evaluation on arbitrary payloads. Fixed fragments become
// UTF-16 lists; dynamic operands remain free Text variables.
function textExpression(fragment:string){
  const parts=fragment.split(/\s*\+\s*/);
  const append=(a:string,b:string)=>b==="empty"?a:"(append "+a+" "+b+")";
  return parts.reduceRight((tail,part)=>{
    if(!part.startsWith('"')) {
      assert.match(part,/^[ghn]$/);
      return append(part,tail);
    }
    return (JSON.parse(part) as string).split("").reduceRight((t,c)=>"(char "+c.charCodeAt(0)+" "+t+")",tail);
  },"empty");
}

// Connect the solver argument to the same postconditions consumed by AnTT.
// Only the names and incoming precondition are fixed. Changing e.g. which
// side of the comparison is returned must change the theorem hypotheses.
const bounds=template("../../mapper/bounds.rt");
function relaxation(source:string){
  const [fn]=readModule(source);
  assert.ok(fn?.name==="relax_bound"&&fn.total);
  assert.deepEqual(fn.params.map(p=>p.name),["lower","current","gap"]);
  assert.deepEqual(fn.requires.map(c=>c.text),["gap ≤ 1"]);
  assert.equal(fn.ensures.length,4);
  const env:Record<string,string>={lower:"a",current:"b",gap:"d",result:"n"};
  function term(e:Expr):string{
    if(e.type==="num")return String(e.value);
    if(e.type==="var") {
      const x=env[e.name];
      assert.ok(Object.hasOwn(env,e.name)&&x);
      return x;
    }
    assert.match(e.op,/^[+*-]$/);
    return "("+term(e.left)+" "+e.op+" "+term(e.right)+")";
  }
  return fn.ensures.map(c=>"("+[...c.when,c].map(test=>{
    assert.match(test.op,/^[<≤≡]$/);
    return term(test.left)+" "+test.op+" "+term(test.right);
  }).join(" → ")+")").join(" ×\n  ");
}

function model(get:Slot,rtSource:string) {
  const same=(field:string,value:string)=>get(field)===value;
  const opArgs=(first:string,last:string)=>same("term",'a + " " + e.op + " " + b')?
    first+" "+last:last+" "+first;
  const right=same("recurse","e.left,body")?"x":"y";
  const ceiling=(op:string)=>same("ceiling",'term + " ≤ " + maximum')?"a "+op+" b":"a";
  const binder=(field:string)=> (get(field).startsWith('"x"')?"arg ":"hyp ")+(get(field).endsWith("i")?"i":"0");
  const root=same("root","fn.body,hypotheses")?"(H x)":same("root","fn.body,[]")?"(0 ≤ 0)":"(0 < 0)";
  const fields:Record<string,string>={
    location:same("location","{start}")?"s":"0",
    key:same("key","table.get(name)")?"name":"other",
    missing:same("missing","===")?"abort T s":"unbound",
    present:same("missing","===")?"returned v":"abort T s",
    operators:operators(get),
    dispatch:get("dispatch").startsWith("left")?"a b":"b a",
    stop:same("stop","!changed")?"changed ≡ 0":"0 < changed",
    round:same("round","<=")?"≤":"<",
    seed:get("seed").slice(-1),
    literal:same("literal","===")?"returned n":"unbound",
    variable:same("literal","===")?"returned (f k)":"unbound",
    overflow:same("overflow","<")?"n < a":"a < n",
    normal:same("overflow","<")?"a ≤ n":"n ≤ a",
    write:same("write","lower")?"a":same("write","current")?"b":"n",
    changed:same("changed","true")?"1":"0",
    relax:same("relax","lower, current")?"a b":"b a",
    updates:updateCases(),contract:relaxation(rtSource),
    assigned:same("assigned","p.name")?"key":"other",
    varname:binder("varname"),hypname:binder("hypname"),
    operands:opArgs("(rendered x)","(rendered "+right+")"),
    floor:get("floor").startsWith("b")?"b ≤ a":"a ≤ b",
    plus:ceiling("+"),minus:ceiling("-"),times:ceiling("*"),cap:get("cap"),
    right:get("recurse").endsWith("false")?"(0 ≤ 0)":"Checks "+right,
    checked:same("checked","true")?"Checks t":"(0 ≤ 0)",
    comparison:get("arguments").startsWith("expr(c.left)")?"(rendered x) (rendered y)":"(rendered y) (rendered x)",
    u32:get("u32").includes("≤")?"≤":"<",
    arrow:get("arrow").includes("→")?"→":"×",
    and:get("and").includes("×")?"×":"→",
    refute:get("refute").startsWith("check")?"((x : A) → H x → "+JSON.parse(get("false"))+")":"(0 ≤ 0)",
    wrapGoal:textExpression(get("wrapGoal")),wrapHyp:textExpression(get("wrapHyp")),binder:textExpression(get("binder")),
    unconditional:same("unconditional","!c.when.length")?"n ≡ 0":same("unconditional","false")?"0 < 0":"0 < n",
    paths:paths(get),
    witness:get("witness").includes("×")?"((x : A) × H x)":"((x : A) → H x)",
    pieces:get("pieces").startsWith("pieces")?"((x : A) → Emitted (t x) "+root+")":"(0 ≤ 0)",
    verify:get("verify").startsWith("check")&&get("compile").startsWith("functions")?"AllChecked fs":"(0 ≤ 0)",
    reported:same("reported","fn.name")?"name":"start",
    reuse:get("reuse").includes("--no-cache")?"1":"0",
    status:get("status").slice(-1),
    equal:get("equal").includes("!==")?"result ≡ summary":"0 ≤ 0",
    rejected:get("rejected"),holes:get("holes"),omitted:get("omitted"),
    artifact:get("artifact"),directory:same("directory","dir")?"dir":"tmp",
    cleanup:get("cleanup").startsWith("rmSync")?"1":"0",
    refusal:get("detail").includes("Refused")?"push refusal xs":"find xs",
    lower:get("detail").includes("error:")?"push lower xs":"find xs"
  };
  return template("prover.antt.in").replace(/\$(\w+)/g,(_,key:string)=>{
    const value=fields[key];
    assert.ok(value,"Missing proof template parameter "+key);
    return value;
  });
}

// Each slot mutation changes recognized TypeScript in this very body.
// A countermodel, type mismatch or path endpoint mismatch must appear in
// the specified theorem, never merely a failed parse of the TypeScript.
const algebra="Natural-number interpretation of parsed operands. Only the five supported relations occur.";
const symbols="Distinct legal names, ordered array iteration and exact decimal string conversion of indices.";
const host="Regular files and trusted executable, ordinary synchronous process semantics, exact regex observations and finally execution.";
const rendering="Standard text concatenation and the indicated interpretation of generated AnTT grammar.";
const rows:readonly [number,string,string,string,string,string?,number?][]=[
  [20,"errorLocation","Failure throws with the original source offset.","Error construction and Object.assign preserve the supplied fields.","location"],
  [24,"lookupExact","Missing keys fail at the caller's offset. Present keys return their original value.","Standard Map.get. Undefined is reserved for a miss.","key"],
  [34,"edgesExact","For each operator, all emitted difference bounds hold exactly when the input relation holds.",algebra,"forwardGap"],
  [39,"predicateExact","Each normalized relation preserves and reflects truth, including operand reversal.",algebra,"gt"],
  [48,"fixedPoint","A returning pass establishes every comparison. The loop permits a final pass after n iterations.","Complete edge traversal with ordered stable reads, writes recorded by changed and no silent mutation. No claim of search completeness.","stop"],
  [49,"seedBelow","The initial lower bound for each coordinate is below every possible solution.",algebra,"seed"],
  [50,"atomExact","The solver uses the literal itself or the current minimum at the variable's own key.","Well-formed atoms with every variable in the map.","literal"],
  [53,"boundUpdate","Stability satisfies the edge. Updates increase the target minimally. Overflow and literal conflicts exclude extending solutions.","The four checked relax_bound postconditions, u32 endpoints, gap at most one and standard Map.set.","write","updateCases"],
  [66,"witnessAt","The witness vector projects the chosen minima in exact parameter order.",symbols,"assigned"],
  [72,"certified","A checked witness and generated obligations imply a nonempty domain and the selected leaf's properties for every valid tuple.","Identical interpretation of hypotheses for the witness and all paths. Parsed leaves denote the required safety and postconditions.","witness"],
  [73,"parameterUnique","Names generated for distinct parameter indices cannot collide.",symbols,"varname","parameterUnique",2],
  [76,"arithmeticSafe","Expression translation preserves natural values and bounds every intermediate body result, including subtraction safety.","Finite trees, bounded body leaves and correct valuation of variable and literal tokens.","floor","legalOp"],
  [89,"comparisonExact","Comparing the translated expressions is equivalent to comparing the originals.",algebra,"arguments"],
  [92,"u32Exact","Each generated parameter ceiling includes precisely the natural numbers up to UINT32_MAX.",algebra,"u32"],
  [93,"applyGoal","A checked curried goal implies its conclusion whenever all the supplied assumptions hold.",rendering,"arrow"],
  [96,"assumptionUnique","Assumption indices are injective and their names disjoint from parameter names.",symbols,"hypname"],
  [100,"noTuple","A certified impossible-domain diagnostic contradicts the existence of any satisfying tuple.","AnTT soundness for the generated refutation, with the same hypotheses as the positive proof.","false"],
  [106,"allClaims","A checked obligation implies every claim under the supplied assumptions.",rendering,"and","unpack"],
  [108,"preserveClaim","Claim parentheses enclose the entire original UTF-16 payload exactly once.",rendering,"wrapGoal"],
  [110,"pathsSound","Both branch directions cover every assignment. The chosen leaf has safety, unconditional claims and every guarded implication.","Finite parsed branches and correct interpretation of leaf claims and their guards.","yes"],
  [121,"filterExact","The unconditional list selects exactly clauses with zero guards.","Standard array length and JavaScript number truthiness.","unconditional"],
  [133,"naturalBinder","Each dependent binder contains its original name, natural-number type and matching parentheses.",rendering,"binder"],
  [134,"preserveHypothesis","Each domain conjunct retains its complete payload inside one pair of parentheses.",rendering,"wrapHyp"],
  [140,"moduleSound","A successful module check supplies a nonempty domain and universal selected-path guarantees for each function.","Trusted AnTT success on the exact emitted module, correspondence of parsed functions to certificates and normal Array.map.","verify"],
  [144,"reportedName","The result contains exactly the original function names in their original order.",symbols,"reported"],
  [148,"checkedFresh","Zero exit and matching positive, clean declaration counts are mandatory. The request trace submits the original proof without cache and requests cleanup on every exit.",host,"status"],
  [167,"firstDiagnostic","The log search finds the first line matching any of the four diagnostic markers, or none.","Standard regex classification, newline splitting and Array.find.","detail"]
];

export function prover(source:string,rtSource=bounds):Bundle {
  const slots=lower(grammar,source,choices);
  const proof=model(name=>{
    const field=slots[name];
    assert.ok(field,"Missing prover source field "+name);
    return field;
  },rtSource);
  const entries=rows.map(([line,goal,contract,assumes])=>({line,goal,contract,assumes}));
  return {proof,entries};
}

export function testProverBodies(source:string,check:Check) {
  const fields=lower(grammar,source,choices);
  const original=prover(source).proof;
  for(const [line,primary,,,slot,goal=primary,index=1] of rows){
    const replacement=choices[slot]?.[index];
    assert.ok(replacement,slot);
    const changed=grammar.replace(/@(\w+)@/g,(_,name:string)=>name===slot?replacement:fields[name]!);
    const originalLines=source.replaceAll("\r\n","\n").split("\n");
    const edits=changed.split("\n").flatMap((s,i)=>s===originalLines[i]?[]:[i+1]);
    assert.ok(edits.length===1 && edits[0]!>=line,"Expected one edit inside "+primary);
    const mutant=prover(changed).proof;
    assert.notEqual(mutant,original,slot);
    assert.throws(()=>check(mutant),new RegExp("\\b"+goal+"\\b"),"Mutation accepted or failed at wrong theorem for "+slot);
  }
  for(const [slot,goal] of [
    ["holes","checkedFresh"],["rejected","checkedFresh"],["omitted","checkedFresh"],["equal","checkedFresh"],
    ["artifact","proofSubmitted"],["directory","proofSubmitted"],["reuse","proofSubmitted"],["cleanup","alwaysCleanup"]
  ] as const){
    const changed=grammar.replace(/@(\w+)@/g,(_,name:string)=>name===slot?choices[name]![1]!:fields[name]!);
    const mutant=prover(changed).proof;
    assert.notEqual(mutant,original,slot);
    assert.throws(()=>check(mutant),new RegExp("\\b"+goal+"\\b"),slot);
  }
  const wrong=prover(source,bounds.replace("gap ≡ 0 → result ≡ lower","gap ≡ 0 → result ≡ current")).proof;
  assert.notEqual(wrong,original);
  assert.throws(()=>check(wrong),/updateCases/);
  assert.throws(()=>prover(source+"\nunknownCall();"),/Unexpected source/);
  console.log("PASS checked negative source edits for all "+rows.length+" proof-generator bodies");
}
