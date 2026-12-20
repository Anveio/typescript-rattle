// Closed compiler for expression-bodied record readers and array emptiness.
// The independent contracts select a call site and its desired observation.
// The AST supplies the implementation. A second parser reads back the
// emitted target before building the AnTT translation obligations.
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import * as ts from "typescript/ast";
import {API} from "typescript/async";
import {template,type Check,type Entry} from "./lower.ts";

type Field = "name" | "text";
type Source = Field | "empty" | "nonempty";
type Contract = {
  file:string; line:number; owner:string; operation:string;
  fn:string; expected:Field | "empty"; goal:string;
};
const sites:readonly Contract[]=[
  {file:"mapper/proof.ts",line:144,owner:"prove",operation:"functions.map",fn:"export_name",expected:"name",goal:"exportName"},
  {file:"mapper/generate.ts",line:70,owner:"transform",operation:"fn.requires.map",fn:"requirement_text",expected:"text",goal:"requirementText"},
  {file:"mapper/interface.ts",line:178,owner:"clause",operation:"[...when,goal].map",fn:"clause_text",expected:"text",goal:"clauseText"},
  {file:"mapper/runtime.ts",line:87,owner:"bind",operation:"fn.requires.map",fn:"runtime_text",expected:"text",goal:"runtimeText"},
  {file:"mapper/proof.ts",line:121,owner:"visit",operation:"fn.ensures.filter",fn:"unconditional",expected:"empty",goal:"unconditional"}
];

function readArrow(arrow:ts.ArrowFunction):Source {
  // A default initializer, extra parameter, optional chain, free variable,
  // block or even a side effect in a comma expression is outside the IR.
  assert.ok(!arrow.modifiers?.length && !arrow.typeParameters && !arrow.type && !arrow.asteriskToken);
  assert.equal(arrow.parameters.length,1);
  const binding=arrow.parameters[0]!;
  assert.ok(ts.isIdentifier(binding.name) && !binding.initializer && !binding.dotDotDotToken &&
    !binding.modifiers?.length && !binding.questionToken && !binding.type);
  const fields:string[]=[];
  let node:ts.Node=arrow.body,negations=0;
  while(ts.isPrefixUnaryExpression(node)){
    assert.ok(node.operator===ts.SyntaxKind.ExclamationToken && negations<2,"Unsupported prefix");
    ++negations;
    node=node.operand;
  }
  while(ts.isPropertyAccessExpression(node)){
    assert.ok(!node.questionDotToken && ts.isIdentifier(node.name),"Unsupported access");
    fields.unshift(node.name.text);
    node=node.expression;
  }
  assert.ok(ts.isIdentifier(node) && node.text===binding.name.text,"Expected a direct read from the bound parameter");
  const [key]=fields;
  if(!negations && fields.length===1 && (key==="name" || key==="text")) return key;
  assert.ok(negations>0 && fields.length===2 && key==="when" && fields[1]==="length","Unsupported expression");
  return negations===1?"empty":"nonempty";
}

function select(file:ts.SourceFile,site:Contract):Source {
  const matches:ts.ArrowFunction[]=[];
  function visit(node:ts.Node){
    if(ts.isArrowFunction(node) && file.getLineAndCharacterOfPosition(node.getStart(file)).line+1===site.line){
      matches.push(node);
    }
    node.forEachChild(visit);
  }
  visit(file);
  assert.equal(matches.length,1,site.fn);
  const arrow=matches[0]!;
  const call=arrow.parent;
  assert.ok(ts.isCallExpression(call) && call.arguments.length===1 && call.arguments[0]===arrow &&
    !call.questionDotToken && !call.typeArguments && call.expression.getText(file)===site.operation);
  let owner:ts.Node=call.parent;
  while(!ts.isFunctionLikeDeclaration(owner) && !ts.isSourceFile(owner)) owner=owner.parent;
  assert.ok(ts.isFunctionDeclaration(owner) && owner.name?.text===site.owner);
  const body=readArrow(arrow);
  assert.equal(site.expected==="empty",body==="empty" || body==="nonempty","Result type changed");
  return body;
}

async function extract(sources:Record<string,string>):Promise<Source[]> {
  assert.equal(createRequire(import.meta.url)("typescript/package.json").version,"7.1.2");
  const api=new API();
  const result:Source[]=[];
  try {
    for(const file of new Set(sites.map(s=>s.file))){
      const source=sources[file];
      assert.ok(source,"Missing source "+file);
      const syntax=await api.transpileModule(source,{fileName:file,reportDiagnostics:true});
      assert.deepEqual(syntax.diagnostics??[],[],"Invalid syntax "+file);
      const lease=await api.createSourceFile(file,source);
      try {
        for(const [i,site] of sites.entries()) if(site.file===file) result[i]=select(lease.sourceFile,site);
      } finally {await lease.dispose();}
    }
  } finally {await api.close();}
  return result;
}

const labels={name:"Named",text:"Printed"};
function emit(bodies:Source[]):string {
  const schemas={name:new Set<Field>(),text:new Set<Field>()};
  const headers=[
    "// Generated from the complete arrow expressions in the production mapper.",
    "// Type parameters carry the field payload unchanged."
  ];
  const functions=sites.map(({fn,expected},i)=>{
    const body=bodies[i]!;
    if(expected==="empty"){
      assert.ok(body==="empty"||body==="nonempty");
      const op=body==="empty"?"==":"!=";
      return `#[total]
pub fn ${fn}(count: u32) -> bool
    ensures { result ≡ true ↔ count ≡ 0 }
{
    count ${op} 0
}`;
    }
    assert.ok(body==="name"||body==="text");
    // The input must have every field read by the function or its spec.
    schemas[expected].add(expected).add(body);
    const type=labels[expected];
    return `#[total]
pub fn ${fn}<T>(item: ${type}<T>) -> T
    ensures { result ≡ item.${expected} }
{
    let ${type} { @fields@ } = item;
    ${body}
}`;
  });
  for(const key of ["name","text"] as const){
    const fields=[...schemas[key]];
    const type=labels[key];
    headers.push("pub struct "+type+"<T> { "+fields.map(field=>"pub "+field+": T").join(", ")+" }");
    for(const [i,site] of sites.entries()) if(site.expected===key){
      functions[i]=functions[i]!.replace("@fields@",fields.join(", "));
    }
  }
  return headers.join("\n")+"\n\n"+functions.join("\n\n")+"\n";
}

// Independently recover the selectors and comparison from the emitted
// program, rejecting unrelated code, missing contracts or extra actions.
type Target=Field|"zero"|"positive";
function decode(rattle:string):Target[] {
  const [types,...blocks]=rattle.split("\n\n");
  const decls=types!.split("\n").filter(line=>!line.startsWith("//"));
  assert.equal(decls.length,2);
  const schemas=new Map<string,string[]>();
  for(const declaration of decls){
    const match=/^pub struct (Named|Printed)<T> \{ (pub (?:name|text): T(?:, pub (?:name|text): T)?) \}$/.exec(declaration);
    assert.ok(match,"Unsupported record");
    const keys=match[2]!.split(", ").map(pair=>pair.slice(4,-3));
    assert.equal(keys.length,new Set(keys).size);
    schemas.set(match[1]!,keys);
  }
  assert.equal(blocks.length,sites.length,"Unexpected native declaration count");
  return blocks.map((block,i)=>{
    const site=sites[i]!;
    if(site.expected==="empty"){
      const empty=/^#\[total\]\npub fn ([a-z_]+)\(count: u32\) -> bool\n    ensures \{ result ≡ true ↔ count ≡ 0 \}\n\{\n    count (==|!=) 0\n\}\n$/.exec(block);
      assert.ok(empty && empty[1]===site.fn,"Expected verified length test");
      return empty[2]==="=="?"zero":"positive";
    }
    const getter=/^#\[total\]\npub fn ([a-z_]+)<T>\(item: (Named|Printed)<T>\) -> T\n    ensures \{ result ≡ item\.(name|text) \}\n\{\n    let \2 \{ ([a-z, ]+) \} = item;\n    (name|text)\n\}$/.exec(block);
    assert.ok(getter && getter[1]===site.fn && getter[3]===site.expected,"Expected verified field read");
    const keys=schemas.get(getter[2]!);
    assert.deepEqual(keys,getter[4]!.split(", "));
    const result=getter[5];
    assert.ok((result==="name"||result==="text") && keys?.includes(result) && keys.includes(site.expected));
    return result;
  });
}

// A record is presented by the values of its observable fields. Quantifying
// over *both* arbitrary payloads means that no equality between omitted and
// selected fields can be assumed. For a single-field record the unused
// argument can have any value. Ordinary reads must preserve the payload.
const semantics=`from Prim.Native.Nat use ℕ, zero, suc, ◌-◌, ◌≤◌
infix 4 ◌≈◌
abbrev ◌≈◌ : {A : Type 0} → A → A → Type 0
◌≈◌ {A = A} x y = Path A x y
infix 4 ◌≡◌
abbrev ◌≡◌ : ℕ → ℕ → Type 0
x ≡ y = Path ℕ x y

pub data Select : Type 0 where
  getName getText : Select
pub data Destructure : Type 0 where
  useName useText : Destructure
abbrev readTS : (A : Type 0) → Select → A → A → A
readTS A getName n t = n
readTS A getText n t = t
abbrev bindRT : (A : Type 0) → Destructure → A → A → A
bindRT A useName n t = n
bindRT A useText n t = t
abbrev lowerField : Select → Destructure
lowerField getName = useName
lowerField getText = useText
pub fieldPreservation : (A : Type 0) (s : Select) (n t : A) →
  readTS A s n t ≈ bindRT A (lowerField s) n t
fieldPreservation A getName n t = λ i. n
fieldPreservation A getText n t = λ i. t

-- Integer truthiness on nonnegative array lengths. Encode false as zero
-- and true as one. No coercion of other values is in this language.
pub data Prefix : Type 0 where
  once twice : Prefix
pub data Test : Type 0 where
  eqZero neZero : Test
abbrev truth : ℕ → ℕ
truth zero = 0
truth (suc k) = 1
abbrev booleanTS : Prefix → ℕ → ℕ
booleanTS once n = 1 - truth n
booleanTS twice n = 1 - (1 - truth n)
abbrev compareRT : Test → ℕ → ℕ
compareRT eqZero zero = 1
compareRT eqZero (suc k) = 0
compareRT neZero zero = 0
compareRT neZero (suc k) = 1
abbrev lowerPrefix : Prefix → Test
lowerPrefix once = eqZero
lowerPrefix twice = neZero
pub truthPreservation : (s : Prefix) (n : ℕ) →
  booleanTS s n ≡ compareRT (lowerPrefix s) n
truthPreservation once zero = omega
truthPreservation once (suc k) = omega
truthPreservation twice zero = omega
truthPreservation twice (suc k) = omega

abbrev EmptyExactly : ℕ → ℕ → Type 0
EmptyExactly value n = ((value ≡ 1) → n ≡ 0) × ((n ≡ 0) → value ≡ 1)
exact : (n : ℕ) → EmptyExactly (compareRT eqZero n) n
exact zero = (λ h. omega, λ h. omega)
exact (suc k) = (λ h. omega, λ h. omega)
`;

function verify(source:Source[],rattle:string):string {
  const target=decode(rattle);
  const modules=sites.map(({expected,goal},i)=>{
    const from=source[i],to=target[i];
    if(expected==="empty"){
      assert.ok((from==="empty"||from==="nonempty")&&(to==="zero"||to==="positive"));
      const prefix=from==="empty"?"once":"twice",test=to==="zero"?"eqZero":"neZero";
      return `pub ${goal} : (n count : ℕ) → n ≤ 4294967295 → n ≡ count →
  (count ≤ 4294967295) × (booleanTS ${prefix} n ≡ compareRT ${test} count) ×
  EmptyExactly (compareRT ${test} count) n
${goal} n count bounded same =
  (omega, coe 0 1 (i. booleanTS ${prefix} n ≡ compareRT ${test} (same i)) (truthPreservation ${prefix} n),
   coe 0 1 (i. EmptyExactly (compareRT ${test} (same i)) n) (exact n))
`;
    }
    assert.ok((from==="name"||from==="text")&&(to==="name"||to==="text"));
    const selector=from==="name"?"getName":"getText";
    const field=to==="name"?"useName":"useText";
    const spec=expected==="name"?"n":"t";
    return `pub ${goal} : (A : Type 0) (n t : A) →
  (readTS A ${selector} n t ≈ bindRT A ${field} n t) ×
  (bindRT A ${field} n t ≈ ${spec})
${goal} A n t = (fieldPreservation A ${selector} n t, λ i. ${spec})
`;
  });
  return [semantics,...modules].join("\n");
}

export async function native(sources:Record<string,string>){
  const source=await extract(sources);
  const rattle=emit(source);
  const proof=verify(source,rattle);
  const entries:Entry[]=sites.map(({file,line,goal,expected})=>({
    file,line,goal,
    contract:expected==="empty"?"The TS guard and native predicate are true exactly for an empty list.":
      "Both TS and native return the original "+expected+" field for every payload.",
    assumes:expected==="empty"?"An ordinary array length represented exactly as an unsigned 32-bit integer.":
      "Stable plain data fields with no accessors or proxies. The boundary passes the same payload."
  }));
  return {proof,rattle,entries};
}

export async function testNative(sources:Record<string,string>, check:Check){
  const original=await extract(sources);
  const output=emit(original);
  assert.equal(output,template("../native/projections.rt"),"Native artifact differs from AST lowering");
  const mutations=[
    ["fn=>fn.name","fn=>fn.text"],
    ["r => r.text","r => r.name"],
    ["c=>c.text","c=>c.name"],
    ["c => c.text","c => c.name"],
    ["c=>!c.when.length","c=>!!c.when.length"]
  ] as const;
  for(const [i,{file,goal}] of sites.entries()){
    const [before,after]=mutations[i]!;
    const input=sources[file]!;
    assert.equal(input.split(before).length,2);
    const changed=await extract({...sources,[file]:input.replace(before,after)});
    const badTarget=emit(changed);
    assert.notEqual(changed[i],original[i]);
    assert.notEqual(output,badTarget);
    // A wrong selector compiled faithfully must violate the independent
    // specification. A miscompiled original must violate preservation.
    const rejected=new RegExp("in ."+goal+"[^A-Za-z0-9]");
    assert.throws(()=>check(verify(changed,badTarget)),rejected);
    assert.throws(()=>check(verify(original,badTarget)),rejected);
  }
  const first=sites[0]!.file;
  for(const replacement of [
    "fn=>other.name","async fn=>fn.name","fn=>fn?.name",
    "fn=>{ consume(fn); return fn.name; }","(fn=other)=>fn.name",
    "fn=>(consume(fn), fn.name)","fn=>fn.name()"
  ]){
    await assert.rejects(()=>extract({...sources,[first]:sources[first]!.replace("fn=>fn.name", replacement)}),
      {name:"AssertionError"});
  }
  const renamed=await extract({...sources,[first]:sources[first]!.replace("fn=>fn.name","item=>item.name")});
  assert.deepEqual(renamed,original);
  assert.throws(()=>verify(original,output.replace("result ≡ item.name","result ≡ item.text")),/Expected verified field read/);
  assert.throws(()=>verify(original,output+"\nunknown();"),/Unexpected native declaration count/);
}
