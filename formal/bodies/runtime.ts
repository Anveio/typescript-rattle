// A deliberately closed source language. Match the entire runtime and both
// loader paths before lowering any expressions. Every metavariable is a
// finite choice, a natural or a quoted UTF-16 word. Nothing from a JS file
// is pasted into AnTT as program text. Other edits require a new rule.
import assert from "node:assert/strict";
import {template as read, mutants, type Bundle, type Check} from "./lower.ts";

const syntax=read("runtime.syntax");
const terms=read("../runtime.antt.in");
const api=read("runtime.antt.in");
const slots=/«([A-Za-z]+):([^»]+)»/g;
const escape=(s:string)=>s.replace(/[.*+?^\${}()|[\]\\]/g,"\\$&");
function recognize(source:string, register:string) {
  let at=0,pattern="^";
  for(const slot of syntax.matchAll(slots)) {
    const [all,key,kind]=slot;
    assert.ok(all && key && kind);
    const choices=kind==="#"?"(?:0|[1-9][0-9]{0,9})":
      kind==="@"?String.raw`"(?:[ -!#-[\]-~]|\\n)*"`:
      kind.split("|").map(x=>escape(x==="OR"?"||":x)).join("|");
    pattern+=escape(syntax.slice(at,slot.index))+"(?<"+key+">"+choices+")";
    at=slot.index+all.length;
  }
  const text=(source+"\n======\n"+register).replaceAll("\r\n","\n");
  const hit=new RegExp(pattern+escape(syntax.slice(at))+"$").exec(text);
  assert.ok(hit?.groups && hit[0]===text,"Unexpected source in runtime or loader. Review the lowered semantics.");
  const values=hit.groups;
  return (k:string)=>{
    const v=values[k];
    assert.ok(v!==undefined,"Missing source binding "+k);
    return v;
  };
}
function word(s:string) {
  return s.split("").reduceRight((rest,c)=>"(ch "+c.charCodeAt(0)+" "+rest+")","empty");
}
function relation(op:string,x="a",y="b") {
  switch(op){
    case "<":return x+" < "+y;
    case "<=":return x+" ≤ "+y;
    case ">":return y+" < "+x;
    case ">=":return y+" ≤ "+x;
    case "===":return x+" ≡ "+y;
    default:throw Error("Unrecognized relation");
  }
}
function negate(op:string) {
  const complement:Record<string,string>={"<":">=","<=":">",">":"<=",">=":"<","!==":"==="};
  const negated=complement[op];assert.ok(negated);
  return negated;
}
function translate(source:string,register:string) {
  const get=recognize(source,register);
  const op=[
    "abbrev compute : Arith → ℕ → ℕ → ℕ",
    "compute plus a b = a "+get("add")+" b",
    "compute minus a b = a - b",
    "compute times a b = a "+get("mul")+" b",
    "abbrev Ceiling : Mode → ℕ → Type 0",
    "Ceiling body z = "+relation(negate(get("upper")),"z",get("max")),
    "Ceiling spec z = 0 ≤ 0",
    "abbrev Floor : Mode → Arith → ℕ → ℕ → Type 0",
    "Floor body minus a b = "+relation(negate(get("lower"))),
    "Floor body plus a b = 0 ≤ 0",
    "Floor body times a b = 0 ≤ 0",
    "Floor spec op a b = 0 ≤ 0"
  ];
  const arm=(s:string)=>get(s)==="yes"?"x":"y";
  const dispatch=[
    "Returns m (branch yes x y) z = Returns m "+arm("then")+" z",
    "Returns m (branch no x y) z = Returns m "+arm("else")+" z"
  ];
  const expected={Lt:"<",Le:"<=",Gt:">",Ge:">=",Eq:"==="};
  const tests=Object.entries(expected);
  const cmp=[
    "pub data Comparison : Type 0 where",
    "  "+Object.keys(expected).join(" ")+" : Comparison",
    "abbrev Wants : Comparison → ℕ → ℕ → Type 0",
    ...tests.map(([key,spec])=>"Wants "+key+" a b = "+relation(spec)),
    "abbrev Decides : Comparison → ℕ → ℕ → Type 0",
    ...tests.map(([key])=>"Decides "+key+" a b = "+relation(get(key))),
    "pub comparisonIff : (op : Comparison) (a b : ℕ) →",
    "  (Decides op a b → Wants op a b) × (Wants op a b → Decides op a b)",
    ...tests.map(([key])=>"comparisonIff "+key+" a b = (λ p. omega, λ p. omega)")
  ];
  const routing:string[]=[];
  const bit=(b:boolean)=>b?"yes":"no";
  for(const file of [false,true])for(const rt of [false,true]){
    const a=get("rejectScheme")?!file:file;
    const b=get("rejectSuffix")?!rt:rt;
    routing.push("delegates "+bit(file)+" "+bit(rt)+" = "+bit(get("join")==="||"?a||b:a&&b));
  }
  const quoted=(name:string)=>word(JSON.parse(get(name)));
  const strip=["strip","u",quoted("bootstrapEncoding"),get("origin")==="url"?"u":"empty",
    quoted("bootstrapFormat"),bit(get("stop")==="true")].join(" ");
  const substitutions:Record<string,string>={
    argmax:get("argmax"),argop:get("argop")==="<"?"<":"≤",
    arity:relation(negate(get("arity")),"n","m"),
    sign:relation(get("nonnegative"),"n","0"),
    fraction:get("isInt")==="true"?"0 ≤ 0":"0 < 0",
    onTrue:get("guard")?"skip xs":"yes",onFalse:get("guard")?"yes":"skip xs",
    positive:get("clause")?"yes":"no", negative:get("clause")?"no":"yes",
    guard:get("guard")?"complement b":"b",
    key:get("key")==="param.name"?"k":word("result"),
    val:get("val")==="arg"?"(num v)":"0",
    pre:get("pre")==="requires"?"P":"Q",
    mode:get("mode")==="true"?"body":"spec",
    answer:get("answer")==="answer"?"n":"0",
    ret:get("ret")==="answer"?"n":"0",
    post:get("post")==="ensures"?"Q":"P",
    checkFail:get("validate")?"reject":"checked yes xs",
    checkFreeze:get("checkFreeze")==="freeze"?"yes":"no",
    text:get("text")==="c.text"?"w":"empty",
    binding:get("binding")==="fn.name"?"k":"empty",suffix:word("."+get("suffix")),
    idx:get("idx")==="i"?"n":"0",short:bit(get("short")==="true"),
    outside:get("deny")?"defer u c":strip,inside:get("deny")?strip:"defer u c",
    bindFreeze:get("bindFreeze")==="freeze"?"yes":"no"
  };
  const template=terms.replace("-- OPERATION",op.join("\n")).replace("-- BRANCH",dispatch.join("\n"))
    .replace("-- TESTS",cmp.join("\n"))+api;
  return template.replace("-- DELEGATE",routing.join("\n")).replace(/\[\[([^\]]*)\]\]/g,(_,s:string)=>word(s.replaceAll("\\n","\n")))
    .replace(/\$(\w+)/g,(_,key:string)=>{
      if(Object.hasOwn(substitutions,key)) return substitutions[key]!;
      const raw=get(key);
      assert.ok(raw.startsWith('"'),"Unrecognized program word "+key);
      return word(JSON.parse(raw));
    });
}

const arithmetic="Well-formed finite parser trees with in-range substituted leaves, observed branch tests and exact BigInt operations.";
const clauses="Pure guard and goal evaluations in specification mode using the comparison theorem.";
const argumentsModel="Dense argument list, ordinary JS number classification, parameter order from entries(), distinct names, exact Map and BigInt operations.";
const bun="The host implements Bun hook dispatch and provides a successful UTF-8 read and parse with unique function names.";
const node="Ordinary URL and string operations. Successful host reads, serialization, parsing and hook execution. Observable instructions are modeled, not engine internals.";

export function runtime(source:string,register:string):Bundle {
  const proof=translate(source,register);
  return {proof,entries:[
    {line:11,goal:"evaluation",contract:"Evaluation succeeds on safe terms. Each normal return is safe and equals the mathematical value of the selected path.",assumes:arithmetic},
    {line:38,goal:"comparisonIff",contract:"Every supported comparison holds exactly when its independent arithmetic relation holds.",assumes:arithmetic},
    {line:51,goal:"enforceFirst",contract:"Enforcement identifies the first unsatisfied guarded implication in any list, or succeeds if all hold.",assumes:clauses},
    {line:53,goal:"guardComplement",contract:"The short-circuit guard predicate selects precisely failed comparisons.",assumes:clauses},
    {line:64,goal:"bindingAPI",contract:"Binding exposes the frozen call and validation interfaces with all requirement texts in order and the exact separator.",assumes:"Stable clause fields, standard JS objects, array mapping, string concatenation and freezing."},
    {line:65,goal:"inputAgreement",contract:"Acceptance requires and suffices for matching arity, in-range values and the preconditions. The environment contains the original name/value pairs in order.",assumes:argumentsModel},
    {line:67,goal:"inputRange",contract:"Integer and numeric tests admit exactly the u32 range and exclude fractions and nonfinite values.",assumes:argumentsModel},
    {line:79,goal:"callAgreement",contract:"A call returns exactly the mathematical body value iff inputs, checked evaluation and postconditions on that result succeed.",assumes:arithmetic+" The input, guard and binding contracts hold. Conversion of a u32 to Number is exact."},
    {line:87,goal:"textProjection",contract:"The metadata callback preserves every UTF-16 code unit in a clause text.",assumes:"Stable parser clause fields."},
    {line:88,goal:"checkAgreement",contract:"Failed inputs reject. Successful checks return the original arguments frozen.",assumes:"The input contract holds and Object.freeze follows its JS semantics."},
    {line:95,goal:"registration",contract:"The registered load hook targets the file namespace and the anchored .rt suffix.",assumes:"Standard RegExp semantics and Bun plugin registration."},
    {line:96,goal:"bunLoads",contract:"The callback reads the requested path as UTF-8 and returns the object loader with exactly the parsed exports in order.",assumes:bun},
    {line:98,goal:"bindingName",contract:"Each export entry associates the original name with a binding to that same definition.",assumes:bun},
    {line:104,goal:"nodeLoads",contract:"The Node hook delegates non-file or non-.rt URLs unchanged. Otherwise it emits a short-circuit module with one matching declaration/export pair per definition.",assumes:node},
    {line:8,file:"register.ts",goal:"pathAgreement",contract:"Each allowlisted name resolves the corresponding mapper TypeScript file against the adapter URL.",assumes:"Ordinary URL resolution and href retrieval."},
    {line:10,file:"register.ts",goal:"stripAgreement",contract:"The adapter delegates outside the allowlist. Inside, it strips the UTF-8 source with the requested URL as origin and short-circuits as a module.",assumes:node+" Membership reflects the fixed five-entry source allowlist."}
  ]};
}

export function testRuntimeBodies(source:string,register:string,check:Check) {
  mutants(source,s=>runtime(s,register),check,[
    ["expr.yes : expr.no","expr.no : expr.yes","totalOnSafe"],
    ["return a === b;","return a <= b;","comparisonIff"],
    ["if (!holds(clause","if (holds(clause","plain"],
    ["guard => !holds","guard => holds","guardsCorrect"],
    ['.join(" && ")','.join(" || ")',"tailSound"],
    ["BigInt(arg)","BigInt(0)","binding"],
    ["Number.isInteger(n)","true","inputRange"],
    ['env.set("result", answer)','env.set("result", 0n)',"runSound"],
    ["c => c.text",'c => ""',"textProjection"],
    ["inputs(args); return Object.freeze(args);","return Object.freeze(args);","checkAgreement"],
    ['namespace: "file"','namespace: "http"',"registration"],
    ['loader: "object"','loader: "file"',"bunLoads"],
    ["[fn.name, bind(fn)]",'["", bind(fn)]',"bindingName"],
    ['!url.startsWith("file:")','url.startsWith("file:")',"nodeLoads"],
    ['"export { f" + i','"export { f" + 0',"lineAgreement"]
  ]);
  mutants(register,r=>runtime(source,r),check,[
    ['+name+".ts"','+name+".js"',"pathAgreement"],
    ["!files.has(url)","files.has(url)","stripAgreement"]
  ]);
}
