import {lower,mutants,template,prelude,type Bundle,type Check} from "./lower.ts";

// Quotient of JSON values by the exact tests used in request() and handle().
// Input payloads themselves remain arbitrary, separate from their type tags.
const shapes=["missing","nil","number","string","invalid"];
const methods=["initialize","openProject","closeProject","transform"];
const roles=["method","id","params"];
const guarded=["!==","==="];
const grammar=template("dispatch.syntax");
const choices={
  enable:guarded,logic:["&&","||"],negate:["!","!!"],action:["prove","transform"],
  failure:["101","102"],method:["number","string"],fallback:["null","undefined"],allowNull:guarded,
  first:["number","string"],second:["number","string"],idValue:["id","id:null"],
  methodValue:roles,paramsValue:roles,init:methods,open:methods,close:methods,transform:methods,
  encoding:["utf-8","utf-16"],label:["rattle","other"],kind:["number","string"],
  delegate:["mappedSource","transform"],anchor:["^","."],header:["Content-Length:","Content-Type:","Content-Length"],
  flags:["i","u"]
};
const host="Ordinary JSON values with stable properties, standard typeof and no inherited protocol fields.";
export function dispatch(source:string):Bundle {
  const p=lower(grammar,source,choices);
  const lines=[prelude,`
pub data Bit : Type 0 where
  no yes : Bit
pub data Shape : Type 0 where
  missing nil num txt invalid : Shape
pub data Route : Type 0 where
  init opened closed transform unknown : Route
pub data Delivery : Type 0 where
  pass : ℕ → Delivery
  checked : ℕ → Delivery
  failed : ℕ → ℕ → Delivery
  discarded : Delivery
pub data Envelope : Type 0 where
  badMethod badId : Envelope
  accepted : ℕ → ℕ → ℕ → Envelope
pub data Reply : Type 0 where
  hello : ℕ → ℕ → Reply
  ready bye badContent badRoute : Reply
  mapped raw : ℕ → Reply
`];
  // The action trace distinguishes a skipped proof from a successful one.
  const bits=["no","yes"];
  const clauses:string[]=[];
  lines.push("abbrev run : Bit → Bit → Bit → ℕ → Delivery");
  for (const mode of bits) for(const syntax of bits) for(const success of bits){
    const on=(mode==="yes")===(p.enable==="===");
    const clean=(syntax==="no")===(p.negate==="!");
    const attempt=p.logic==="&&"?on&&clean:on||clean;
    const result=!attempt?"pass src":p.action!=="prove"?"discarded":
      success==="yes"?"checked src":"failed src "+p.failure;
    const spec=mode==="no"||syntax==="yes"?"pass src":success==="yes"?"checked src":"failed src 102";
    const key=mode+" "+syntax+" "+success;
    lines.push("run "+key+" src = "+result);
    clauses.push("proofGate "+key+" src = λ i. "+spec);
  }
  lines.push(`abbrev desired : Bit → Bit → Bit → ℕ → Delivery
desired no syntax ok x = pass x
desired yes yes ok x = pass x
desired yes no yes x = checked x
desired yes no no x = failed x 102
pub proofGate : (on syntax ok : Bit) (src : ℕ) → run on syntax ok src ≡ desired on syntax ok src`,...clauses);

  const tag=(s:string)=>s==="number"?"num":s==="string"?"txt":s;
  const envelope:string[]=[];
  lines.push("abbrev parseRequest : Shape → Shape → ℕ → ℕ → ℕ → Envelope");
  for(const method of shapes) for(const id of shapes) {
    // nil and invalid method cover nonobjects and malformed payloads.
    const actual=id==="missing"?(p.fallback==="null"?"nil":"missing"):id;
    const reject=(p.allowNull==="!=="?actual!=="nil":actual==="nil")&&actual!==p.first&&actual!==p.second;
    const payload=(field:string)=>field==="method"?"m":field==="params"?"q":"v";
    const result=method!==p.method?"badMethod":reject?"badId":
      "accepted "+(p.idValue==="id"&&actual!=="nil"?"v":"0")+" "+payload(p.methodValue)+" "+payload(p.paramsValue);
    const spec=method!=="string"?"badMethod":id==="invalid"?"badId":
      "accepted "+(id==="missing"||id==="nil"?"0":"v")+" m q";
    const key=tag(method)+" "+tag(id);
    lines.push("parseRequest "+key+" v m q = "+result);
    envelope.push("requestFields "+key+" v m q = λ i. "+spec);
  }
  lines.push(`abbrev requested : Shape → ℕ → ℕ → ℕ → Envelope
requested invalid v m q = badId
requested num v m q = accepted v m q
requested txt v m q = accepted v m q
requested nil v m q = accepted 0 m q
requested missing v m q = accepted 0 m q
abbrev allowed : Shape → Shape → ℕ → ℕ → ℕ → Envelope
allowed txt d v m q = requested d v m q
allowed num d v m q = badMethod
allowed nil d v m q = badMethod
allowed missing d v m q = badMethod
allowed invalid d v m q = badMethod
pub requestFields : (s d : Shape) (v m q : ℕ) → parseRequest s d v m q ≡ allowed s d v m q`,...envelope);

  const replies:string[]=[];
  const labels=[p.init,p.open,p.close,p.transform];
  lines.push("abbrev route : Route → Shape → ℕ → Reply");
  for(const [i,name] of [...methods,"other"].entries())for(const shape of shapes) {
    const k=labels.indexOf(name);
    const key=["init","opened","closed","transform","unknown"][i]+" "+tag(shape);
    const hello="hello "+(p.encoding==="utf-16"?16:8)+" "+(p.label==="rattle"?1:0);
    const mapped=p.delegate==="mappedSource"?"mapped x":"raw x";
    const result=k<0?"badRoute":[hello,"ready","bye",shape===p.kind?mapped:"badContent"][k];
    const spec=["hello 16 1","ready","bye",shape==="string"?"mapped x":"badContent","badRoute"][i];
    lines.push("route "+key+" x = "+result);
    replies.push("routeCorrect "+key+" x = λ i. "+spec);
  }
  lines.push(`abbrev routeSpec : Route → Shape → ℕ → Reply
routeSpec init s x = hello 16 1
routeSpec opened s x = ready
routeSpec closed s x = bye
routeSpec unknown s x = badRoute
routeSpec transform txt x = mapped x
routeSpec transform num x = badContent
routeSpec transform missing x = badContent
routeSpec transform nil x = badContent
routeSpec transform invalid x = badContent
pub routeCorrect : (r : Route) (s : Shape) (x : ℕ) → route r s x ≡ routeSpec r s x`,...replies);
  // Parametric host operation. Inputs are (anchor, ignore case, header, line).
  // Argument equality implies identical decisions for arbitrary host behavior.
  const args=[+(p.anchor==="^"),+(p.flags==="i"),choices.header.indexOf(p.header)].join(" ");
  lines.push("pub headerPredicate : (test : ℕ → ℕ → ℕ → ℕ → ℕ) (line : ℕ) → test "+args+" line ≡ test 1 1 0 line",
             "headerPredicate test line = λ i. test 1 1 0 line");
  return {proof:lines.join("\n")+"\n",entries:[
    {line:7,goal:"proofGate",contract:"Attempts proof on exactly clean transforms in proof mode, keeps the same input and reports 102 on failure.",assumes:"The transform, prover and diagnostic contracts. The delivery trace records the original input."},
    {line:18,goal:"requestFields",contract:"Rejects invalid IDs and non-string methods. Preserves all three payload fields and defaults missing IDs to null.",assumes:host},
    {line:27,goal:"routeCorrect",contract:"Dispatches all four methods, announces UTF-16, maps only string content and rejects other methods.",assumes:host},
    {line:49,goal:"headerPredicate",contract:"Applies the anchored case-insensitive Content-Length colon test to the original line.",assumes:"ECMAScript regular expression matching for header strings."}
  ]};
}
export function testDispatchBodies(source:string,check:Check) {
  mutants(source,dispatch,check,[
    ['"1" && !','"1" || !',"proofGate"],["error,102","error,101","proofGate"],
    ['id !== null','id === null',"requestFields"],['value ? value.params','value ? value.id',"requestFields"],
    ['return mappedSource(params','return transform(params',"routeCorrect"],
    ['"utf-16"','"utf-8"',"routeCorrect"],['/^Content-Length:/i.test','/^Content-Type:/i.test',"headerPredicate"]
  ]);
}
