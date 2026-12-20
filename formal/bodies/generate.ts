import {lower,mutants,template,prelude,type Bundle,type Check} from "./lower.ts";
const grammar=template("generate.syntax");
const positions=["start","text.length","name.length","0"];
const index=["i","0"];
const equality=["===","!=="];
const choices={
  min:[">=",">"],max:["<=","<"],valid:["raw","0"],invalid:["0","1"],room:["start","0"],
  code:["code","code:101","code:102"],source:["source","rules"],parseCode:["101","102"],
  features:["1 | 2 | 8 | 64","1 | 2 | 8"],output:positions,input:positions,outWidth:positions,inWidth:positions,
  offset:positions,append:["name","text"],letter:["T","X"],typeIndex:index,key:["name","start"],keyIndex:index,
  isNum:equality,literal:["value","start"],found:equality,domain:["U32Arg","U32"],arg:["t","types[0]"],
  left:["left","right"],right:["left","right"],equal:equality,pair:["0, 0","0, 1"],lhs:["left","right"],
  rhs:["left","right"],checkTarget:["checks","types"],precondition:["Requirement","AllowedOrders"],
  const:["const "," "],typeArg:["t","types[0]"],extension:["number","string"],typeSeparator:[", "," & "],
  comma:["i","!i"],delimiter:[", ","; "],param:["param","fn"],index,intersection:["&","|"],
  tests:["checks","types"],checks:[" & "," | "],requirement:["text","start"],join:[" && "," || "],
  call:["signature","String"],check:["signature","String"],result:["number","string"],
  modifier:["readonly","mutable"],tuple:["types","checks"],text:["text","text:rules"]
};
// A free algebra of output operations. ℕ codes stand for arbitrary payloads,
// including names and target types. No numeric constraint is placed on them.
// Prefixes and delimiters under test have different constructors or codes.
export function generation(source:string):Bundle {
  const p=lower(grammar,source,choices);
  const lines=[prelude,template("generate.antt.in")];
  const pos=(s:string)=>({"text.length":"out","name.length":"width",start:"src","0":"0"})[s];
  const ix=(s:string)=>s==="i"?"i":"0";
  const ref=(s:string)=>s==="t"?"t":"first";
  const side=(s:string)=>s==="left"?"l":"r";
  const mask=p.features.split(" | ").reduce((n,x)=>n|Number(x),0);
  lines.push(`
-- The two postconditions from spans.rt bound the diagnostic even if the
-- exception has a bogus start. No assumption that a match fits is needed.
pub diagnosticInside : (size start room width code : ℕ) →
  start ≤ size → ${p.room} + room ≡ size → width ≤ room →
  (start + width ≤ size) × (${p.code==="code"?"code":p.code.slice(5)} ≡ code) × (${p.invalid} ≡ 0)
diagnosticInside size start room width code h k t = omega
pub acceptsPositions : (raw : ℕ) → raw ≤ 4294967295 →
  (${p.valid} ≡ raw) × (0 ${p.min===">="?"≤":"<"} raw) × (raw ${p.max==="<="?"≤":"<"} 4294967295)
acceptsPositions raw h = omega

pub identifierMapping : (src width out size : ℕ) → src + width ≤ size →
  (${pos(p.output)} ≡ out) × (${pos(p.input)} ≡ src) × (${pos(p.outWidth)} ≡ width) ×
  (${pos(p.inWidth)} ≡ width) × (${pos(p.offset)} ≡ 0) × (${mask} ≡ 75) ×
  (${pos(p.input)} + ${pos(p.inWidth)} ≤ size) ×
  (${pos(p.output)} + ${pos(p.outWidth)} ≡ out + ${p.append==="name"?"width":"out"})
identifierMapping src width out size h = omega

pub typeVariable : (i : ℕ) → (${p.letter.charCodeAt(0)} ≡ 84) × (${ix(p.typeIndex)} ≡ i)
typeVariable i = omega
pub keyBinding : (name start i : ℕ) (types : ℕ → ℕ) →
  pair ${p.key} (types ${ix(p.keyIndex)}) ≡ pair name (types i)
keyBinding name start i types = λ k. pair name (types i)

abbrev lookupTerm : Atom → Target
lookupTerm (lit n start) = ${p.isNum==="==="?"literal "+(p.literal==="value"?"n":"start"):"reject"}
lookupTerm (param t) = ${p.isNum==="==="&&p.found==="!=="?"reference t":"reject"}
lookupTerm unknown = ${p.found==="!=="?"reject":"reference 0"}
pub operandResolution : (x : Atom) → lookupTerm x ≡ resolved x
operandResolution (lit n start) = λ k. literal n
operandResolution (param t) = λ k. reference t
operandResolution unknown = λ k. reject

pub typeBound : (t first : ℕ) → typeCheck ${+(p.domain==="U32Arg")} ${ref(p.arg)} ≡ typeCheck 1 t
typeBound t first = λ k. typeCheck 1 t
pub genericBinder : (t first : ℕ) → binder ${+(p.const==="const ")} ${ref(p.typeArg)} ${+(p.extension==="number")} ≡ binder 1 t 1
genericBinder t first = λ k. binder 1 t 1
pub requirementField : (text start : ℕ) → ${p.requirement} ≡ text
requirementField text start = omega

-- Empty prefix is unique to the first parameter. Recursive calls advance
-- the type index in lockstep with the name stream.
abbrev step : ℕ → ℕ → ℕ → Field
step i x fn = field (${p.comma==="i"?"separator":"inverted"} i) ${+(p.delimiter===", ")} ${p.param==="param"?"x":"fn"} ${ix(p.index)}
pub parameterSpan : (i x fn : ℕ) → step i x fn ≡ field (separator i) 1 x i
parameterSpan zero x fn = λ k. field 0 1 x zero
parameterSpan (suc i) x fn = λ k. field 1 1 x (suc i)
abbrev fields : ℕ → Names → ℕ → Fields
fields i empty fn = end
fields i (cons x xs) fn = push (step i x fn) (fields (suc i) xs fn)
pub signatureFields : (i : ℕ) (xs : Names) (fn : ℕ) → fields i xs fn ≡ expected i xs
signatureFields i empty fn = λ k. end
signatureFields i (cons x xs) fn = λ k. push (parameterSpan i x fn k) (signatureFields (suc i) xs fn k)
pub signatureChecks : (args guards : ℕ) →
  signature ${+(p.typeSeparator===", ")} ${+(p.intersection==="&")} ${+(p.checks===" & ")} ${p.tests==="checks"?"guards":"args"} ≡ signature 1 1 1 guards
signatureChecks args guards = λ k. signature 1 1 1 guards

-- Extract the exact choice of operands used by the Requirement call.
-- Repeated arguments use a constant diagonal. Different arguments retain
-- their original order, including on noncommutative relations.
pub distinctSides : (l r : ℕ) →
  (pair ${side(p.left)} ${side(p.right)} ≡ pair l r) × (pair ${side(p.lhs)} ${side(p.rhs)} ≡ pair l r)
distinctSides l r = (λ i. pair l r, λ i. pair l r)
pub checkDispatch : (${+(p.equal==="===")} ≡ 1) × (${+(p.pair==="0, 0")} ≡ 1) ×
  (${+(p.precondition==="Requirement")} ≡ 1) × (${+(p.checkTarget==="checks")} ≡ 1)
checkDispatch = omega

-- Emit the declaration trace of each parsed function. Each node records
-- the name, two signature emissions, result kind and readonly tuple source.
abbrev emit : Names → Declarations
emit empty = done
emit (cons f fs) = declare f ${+(p.call==="signature")} ${+(p.result==="number")} ${+(p.check==="signature")} ${+(p.modifier==="readonly")} ${+(p.tuple==="types")} ${+(p.join===" && ")} (emit fs)
pub transformOrder : (fs : Names) → emit fs ≡ declarations fs
transformOrder empty = λ k. done
transformOrder (cons f fs) = λ k. declare f 1 1 1 1 1 1 (transformOrder fs k)
pub transformOutput : (src rules text : ℕ) → (${p.source==="source"?"src":"rules"} ≡ src) ×
  (${p.parseCode} ≡ 101) × (${p.text==="text"?"text":"rules"} ≡ text)
transformOutput src rules text = omega
`);
  const arrays="Stable parsed records, unique names, standard ordered array and map operations.";
  const rendering="The recognized declaration syntax and standard concatenation, escaping and decimal formatting.";
  return {proof:lines.join("\n").replace(/\b(\d+) ≡ (\d+)\b/g,"$1 ≐ $2"),entries:[
    {line:11,goal:"diagnosticInside",contract:"A diagnostic fits in its source, preserves the error code and defaults invalid starts to zero.",assumes:"The clamp and remaining postconditions. Lengths fit u32."},
    {line:23,goal:"transformOrder",contract:"Every function emits both signatures and the readonly result tuple in order. Parse errors use 101.",assumes:arrays+" "+rendering},
    {line:33,goal:"identifierMapping",contract:"Exact source and output offsets, widths, appended width and editor feature mask.",assumes:"Lexer supplies a valid identifier span in UTF-16 code units."},
    {line:39,goal:"typeVariable",contract:"Uses the T prefix and original parameter index.",assumes:rendering},
    {line:40,goal:"keyBinding",contract:"Maps each parameter name to the type at the same index.",assumes:arrays},
    {line:41,goal:"operandResolution",contract:"Renders a decimal literal or a bound type variable and rejects missing bindings.",assumes:arrays+" "+rendering},
    {line:50,goal:"typeBound",contract:"Applies U32Arg to the current parameter even if the others are dynamic.",assumes:rendering},
    {line:60,goal:"signatureFields",contract:"Preserves field order and indices for every length. Intersects all argument checks.",assumes:arrays+" "+rendering},
    {line:61,goal:"genericBinder",contract:"Emits a const numeric generic for the current type parameter.",assumes:rendering},
    {line:62,goal:"parameterSpan",contract:"Maps the current name with the matching type index and a separator only after the first field.",assumes:arrays},
    {line:70,goal:"requirementField",contract:"Selects the requirement text in declaration order.",assumes:arrays}
  ]};
}
export function testGenerationBodies(source:string,check:Check) {
  mutants(source,generation,check,[
    ["remaining(source.length,start)","remaining(source.length,0)","diagnosticInside"],
    ['text.length, name.length','start, name.length',"identifierMapping"],
    ['"T" + i','"T" + 0',"typeVariable"],["[p.name, types[i]]","[p.name, types[0]]","keyBinding"],
    ["variable !== undefined","variable === undefined","operandResolution"],
    ['"U32Arg<" + t','"U32<" + t',"typeBound"],
    ['"const " + t','"const " + types[0]',"genericBinder"],["r => r.text","r => r.start","requirementField"],
    ['if (i) text','if (!i) text',"parameterSpan"],['checks.join(" & ")','checks.join(" | ")',"signatureChecks"],
    ['operand(condition.left)','operand(condition.right)',"distinctSides"],
    ['": number;','": string;',"transformOrder"],
    ["error,101","error,102","transformOutput"]
  ]);
}
