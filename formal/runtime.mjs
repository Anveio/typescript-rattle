// Extraction deliberately accepts only the reviewed evaluator syntax.
// The theorem assumes ordinary JS Map and BigInt operations, a parser-formed
// AST, and substitution of in-range values. Host plugins are not modeled.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";

const source=readFileSync(new URL("../mapper/runtime.ts",import.meta.url),"utf8").replaceAll("\r\n","\n");
const template=readFileSync(new URL("runtime.antt.in",import.meta.url),"utf8");
const prop=(op,x="a",y="b")=>({
  "<":x+" < "+y,">":y+" < "+x,"<=":x+" ≤ "+y,">=":y+" ≤ "+x,"===":x+" ≡ "+y
})[op];

export function runtimeModel(text) {
  const end=text.indexOf('if (typeof Bun !== "undefined")');
  assert.ok(end>0,"Review changes to the runtime entry point");
  text=text.slice(0,end);
  function extract(pattern,label){
    const matches=[...text.matchAll(pattern)];
    assert.equal(matches.length,1,"Expected one "+label+" case");
    text=text.replace(pattern,"#"+label);
    return matches[0].slice(1);
  }
  const [max]=extract(/const MAX = (\d+)n;/g,"max");
  const [sum]=extract(/case "\+": result = a ([+*]) b;/g,"sum");
  const [product]=extract(/case "\*": result = a ([+*]) b;/g,"product");
  const [underflow]=extract(/if \(checked && a (<|<=|>|>=) b\)/g,"floor");
  const [overflow]=extract(/if \(checked && result (>|>=) MAX\)/g,"ceiling");
  const [left,right]=extract(/holds\(expr.condition, env, checked\) \? expr\.(yes|no) : expr\.(yes|no)/g,"branch");
  const [failGuard]=extract(/some\(guard => (!?)holds\(guard, env, false\)\)/g,"guard");
  const [failGoal]=extract(/if \((!?)holds\(clause, env, false\)\)/g,"goal");
  const [argTest,argmax]=extract(/n (<=|<) (\d+)\)\)/g,"input");
  const [arity]=extract(/args.length (!==|>|<) fn.params.length/g,"arity");
  const tests=[];
  for(const [label,op,want] of [
    ["Lt","<","<"],["Le","≤","<="],["Gt",">",">"],["Ge","≥",">="],["Eq","≡","==="]
  ]) {
    const [actual]=extract(new RegExp('case "'+op+'": return a (===|<=|<|>=|>) b;', "g"),label);
    tests.push("pub compare"+label+" : (a b : ℕ) → ("+prop(actual)+" → "+prop(want)+") × ("+
      prop(want)+" → "+prop(actual)+")","compare"+label+" a b = (λ h. omega, λ h. omega)");
  }
  // This guards the rest of the translation, including the fixed BigInt
  // truncation arm for minus, recursive operands and pipeline wiring.
  assert.equal(createHash("sha256").update(text).digest("hex"),
    "39e47978a6974ad6460bc6bdc4f88a4d2dd692a9f5e58cd523ae8157bd49ae62","Review changes to the interpreter against runtime.antt.in");
  const complement={"<":">=","<=":">",">":"<=",">=":"<","!==":"==="};
  const operations=[
    "abbrev compute : Arith → ℕ → ℕ → ℕ",
    "compute plus a b = a "+sum+" b",
    "compute minus a b = a - b",
    "compute times a b = a "+product+" b",
    "abbrev Ceiling : Mode → ℕ → Type 0",
    "Ceiling body z = z "+(overflow===">"?"≤":"<")+" "+max,
    "Ceiling spec z = 0 ≤ 0",
    "abbrev Floor : Mode → Arith → ℕ → ℕ → Type 0",
    "Floor body minus a b = "+prop(complement[underflow]),
    "Floor body plus a b = 0 ≤ 0",
    "Floor body times a b = 0 ≤ 0",
    "Floor spec op a b = 0 ≤ 0"
  ];
  const branch=arm=>arm==="yes"?"x":"y";
  const branches=[
    "Returns m (branch yes x y) z = Returns m "+branch(left)+" z",
    "Returns m (branch no x y) z = Returns m "+branch(right)+" z"
  ];
  const terms={
    onTrue:failGuard?"skip xs":"yes",onFalse:failGuard?"yes":"skip xs",
    positive:failGoal?"yes":"no",negative:failGoal?"no":"yes",
    argmax,argop:argTest==="<="?"≤":"<",arity:prop(complement[arity],"n","m")
  };
  return template.replace("-- OPERATION",operations.join("\n")).replace("-- BRANCH",branches.join("\n"))
    .replace("-- TESTS",tests.join("\n")).replace(/\$(\w+)/g,(_,key)=>{
      assert.ok(Object.hasOwn(terms,key));return terms[key];
    });
}

// Mutate the extracted program, leave the independent obligations fixed.
export function testRuntime(checkAnTT) {
  const proof=runtimeModel(source);
  checkAnTT(proof);
  for(const [before,after,goal] of [
    ["a + b;","a * b;",/equalOp/],
    ["a * b;","a + b;",/equalOp/],
    ["checked && a < b","checked && a <= b",/permit/],
    ["result > MAX","result >= MAX",/permit/],
    ["4294967295n","4294967296n",/legal/],
    ["expr.yes : expr.no","expr.no : expr.yes",/totalOnSafe/],
    ["return a === b","return a <= b",/compareEq/],
    ["guard => !holds","guard => holds",/guardsCorrect/],
    ["if (!holds(clause","if (holds(clause",/plain/],
    ["n <= 4294967295","n < 4294967295",/admits/],
    ["args.length !==","args.length >",/arity/]
  ]) {
    const changed=source.replace(before,after);
    assert.notEqual(changed,source);
    const mutation=runtimeModel(changed);
    assert.throws(()=>checkAnTT(mutation),goal);
  }
  assert.throws(()=>runtimeModel(source.replace("a - b;","b - a;")),/Review changes/);
  console.log("PASS AnTT arithmetic and conditional evaluation, argument bounds, guards and 11 rejected mutations");
  return proof;
}
