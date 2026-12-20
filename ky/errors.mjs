import {readFileSync} from "node:fs";
import {join} from "node:path";
import assert from "node:assert/strict";

const spec=readFileSync(new URL("./errors.antt.in",import.meta.url),"utf8");
const units={
  KyError:[11], TimeoutError:[11], NetworkError:[15], ResponseSizeError:[25],
  SchemaValidationError:[29], HTTPError:[22], NonError:[12,19]
};
const file=name=>"source/errors/"+name+".ts";
const keys={request:"request_key",response:"response_key",maxResponseSize:"limit_key",
  options:"options_key",issues:"issues_key",value:"value_key"};
const vars={request:"r",response:"s",maxResponseSize:"n",options:"o",issues:"issues",value:"v"};
const holes={"request.method":"m","request.url":"u",maxResponseSize:"d",reason:"reason",
  code:"code",title:"caption",status:"w"};
const assumptions=[
  "Ordinary fresh errors and prototypes, standard Error and KyError forwarding, correct imports and normal host construction. Identity tokens represent input values. The model checks the arguments to super and the ordered field writes, excluding stacks and module evaluation.",
  "Stable request fields and standard numeric HTTP response statuses. ToString and trim with its truthiness test are host observations. The model relates their inputs and message assembly.",
  "NonError assumes stable string properties or a trapped access. The isError observation may return either verdict or throw. The model excludes accessors that change values between reads and side effects of host observations."
];

function match(input,re){
  const m=input.match(re);
  assert.ok(m,"Unsupported Ky error source for "+re);
  return m.slice(1);
}

// Only accept unescaped ASCII literals. Dynamic string operands in the
// templates are arbitrary words, including the empty word.
function literal(text) {
  assert.match(text,/^[A-Za-z0-9. :-]*$/);
  return [...text].reduceRight((tail,c)=>"(char "+c.charCodeAt(0)+" "+tail+")","empty");
}
function message(text) {
  const parts=text.split(/\$\{([.a-zA-Z]+)\}/).map((x,i)=>{
    if(i%2===0)return x.length?literal(x):null;
    assert.ok(Object.hasOwn(holes,x),"Unknown interpolation: "+x);
    return holes[x];
  }).filter(Boolean);
  return parts.length?parts.reduceRight((tail,x)=>"(cat "+x+" "+tail+")"):"empty";
}

function writes(lines,args) {
  return lines.reduceRight((tail,line)=>{
    const [key,value]=match(line,/^this\.(\w+) = (\w+);$/);
    assert.ok(Object.hasOwn(keys,key) && Object.hasOwn(vars,value) && args.includes(vars[value]));
    return "(put "+keys[key]+" "+vars[value]+" "+tail+")";
  },"done");
}

function parse(name,source) {
  // A closed extractor for the pinned classes. Strip only standalone
  // documentation blocks, comment lines, and TS-only imports.
  const lines=source.replaceAll("\r\n","\n").replace(/^\s*\/\*\*[\s\S]*?\*\/\s*$/gm,"")
    .split("\n").map(x=>x.trim()).filter(x=>x && !x.startsWith("//") && !/^import type .*;$/.test(x));
  if (lines[0]==="import {KyError} from './KyError.js';") lines.shift();
  if (name==="NonError") assert.equal(lines.shift(),"import {isError, isObject} from '../utils/is.js';");
  const [cls,base]=match(lines.shift(),/^export class (\w+)(?:<T = unknown>)? extends (KyError|Error) \{$/);
  assert.equal(cls,name);
  if(base==="KyError")assert.ok(source.includes("import {KyError} from './KyError.js';"));
  assert.equal(lines.pop(),"}");
  const out=[];
  if(name==="NonError"){
    assert.equal(lines.shift(),"static wrap(value: unknown): Error {");
    const [yes,no]=match(lines.shift(),/^return isError\(value\) \? (value|new NonError\(value\)) : (value|new NonError\(value\));$/);
    const operation=branch=>branch==="value"?"same v":"construct v";
    out.push("abbrev wrap : ℕ → ℕ → Verdict → Wrapped",
      "wrap v e accept = "+operation(yes),"wrap v e reject = "+operation(no),
      "wrap v e raises = propagate e");
    assert.equal(lines.shift(),"}");
  }
  const [brand]=match(lines.shift(),/^override name = '([a-zA-Z]+)';$/);
  if(name==="KyError"){
    assert.equal(base,"Error");
    assert.equal(brand,name);
    const [v]=match(lines.join(" "),/^get isKyError\(\): true \{ return (true|false); \}$/);
    return "abbrev ky_marker : Mark\nky_marker = "+(v==="true"?"marked":"unmarked");
  }
  const kind=base==="KyError"?"ky_marker":"unmarked";
  const build=(msg,options,args)=>"built "+kind+" "+literal(brand)+" "+msg+" "+options+" "+writes(lines,args);
  const fields=[];
  while(!lines[0]?.startsWith("constructor(")){
    const [key]=match(lines.shift()??"",/^(?:readonly )?(\w+): [A-Za-z0-9_ |<>\[\]]+;$/);
    fields.push(key);
  }
  const [params]=match(lines.shift(),/^constructor\((.+)\) \{$/);
  const names=params.split(", ").map(arg=>match(arg,/^(\w+)\??: [A-Za-z0-9_ |<>\[\]{}?:]+$/)[0]);
  assert.equal(lines.pop(),"}");
  const ordinary={
    NetworkError:["network_ctor",["request","options"],["request"],"ℕ → ℕ → Word → Word","r o m u"],
    TimeoutError:["timeout_ctor",["request"],["request"],"ℕ → Word → Word","r m u"],
    ResponseSizeError:["limit_ctor",["request","maxResponseSize"],["request","maxResponseSize"],"ℕ → ℕ → Word → Word → Word","r n d m u"],
    SchemaValidationError:["schema_ctor",["issues"],["issues"],"ℕ","issues"]
  };
  if(Object.hasOwn(ordinary,name)){
    const [ctor,expectedArgs,expectedFields,types,args]=ordinary[name];
    assert.deepEqual(fields,expectedFields);
    assert.deepEqual(names,expectedArgs);
    const [quoted,template,second]=match(lines.shift(),/^super\((?:'([^']*)'|`([^`]*)`)(?:, (\w+))?\);$/);
    const msg=quoted===undefined?message(template):literal(quoted);
    if(second)assert.ok(names.includes(second));
    const options=second?"(forwarded "+vars[second]+")":"absent";
    out.push("abbrev "+ctor+" : "+types+" → Output",
      ctor+" "+args+" = "+build(msg,options,args.split(" ")));
  }else if(name==="HTTPError"){
    assert.deepEqual(names,["response","request","options"]);
    assert.deepEqual(fields,["response","request","options","data"]);
    const [op,cmp]=match(lines.shift(),/^const code = \(response\.status (\|\||&&) response\.status (===|!==) 0\) \? response\.status : '';$/);
    const keep=truthy=>{
      const test=cmp==="==="? !truthy:truthy;
      return op==="||"?truthy||test:truthy&&test;
    };
    const [fallback]=match(lines.shift(),/^const title = response\.statusText \?\? '([^']*)';$/);
    const [status]=match(lines.shift(),/^const status = `([^`]+)`\.trim\(\);$/);
    const [known,unknown]=match(lines.shift(),/^const reason = status \? `([^`]+)` : '([^']*)';$/);
    const [msg]=match(lines.shift(),/^super\(`([^`]+)`\);$/);
    out.push("abbrev printed_code : Code → Word",
      "printed_code code_zero = "+(keep(false)?literal("0"):"empty"),
      "printed_code (code_positive w) = "+(keep(true)?"w":"empty"),
      "abbrev selected_title : Title → Word",
      "selected_title no_title = "+literal(fallback),"selected_title (title w) = w",
      "abbrev selected_reason : Trimmed → Word",
      "selected_reason blank = "+literal(unknown),"selected_reason (nonblank w) = "+message(known),
      "abbrev status_text : Word → Word → Word","status_text code caption = "+message(status),
      "abbrev make_http : ℕ → ℕ → ℕ → Word → Word → Word → Output",
      "make_http s r o m u reason = "+build(message(msg),"absent",["s","r","o"]),
      "abbrev http_ctor : ℕ → ℕ → ℕ → Word → Word → Code → Title → (Word → Trimmed) → Output",
      "http_ctor s r o m u c t trim = make_http s r o m u (selected_reason (trim (status_text (printed_code c) (selected_title t))))");
  }else{
    assert.equal(name,"NonError");
    assert.deepEqual(names,["value"]);
    assert.deepEqual(fields,["value"]);
    const [fallback]=match(lines.shift(),/^let message = '([^']*)';$/);
    assert.equal(lines.shift(),"try {");
    assert.equal(lines.shift(),"if (typeof value === 'string') {");
    const [direct]=match(lines.shift(),/^message = (value|'');$/);
    assert.equal(lines.shift(),"} else if (isObject(value) && 'message' in value && typeof value.message === 'string') {");
    const [property]=match(lines.shift(),/^message = (value\.message|'');$/);
    assert.deepEqual(lines.splice(0,4),["}","} catch {","}","super(message);"]);
    out.push("abbrev read_message : MessageSource → Word",
      "read_message (direct w) = "+(direct==="value"?"w":"empty"),
      "read_message (property w) = "+(property==="value.message"?"w":"empty"),
      "read_message other = "+literal(fallback),"read_message trapped = "+literal(fallback),
      "abbrev nonerror_ctor : ℕ → MessageSource → Output",
      "nonerror_ctor v src = "+build("(read_message src)","absent",["v"]));
  }
  return out.join("\n");
}

function generate(sources) {
  const declarations=Object.entries(sources).map(([name,text])=>parse(name,text));
  return spec.replace(/\[\[([^\]]+)\]\]/g,(_,s)=>literal(s))
    .replace("-- EXTRACTED",declarations.join("\n\n"));
}

export function testErrors(root,checkAnTT) {
  const sources=Object.fromEntries(Object.keys(units).map(name=>[name,readFileSync(join(root,file(name)),"utf8")]));
  const ids=Object.entries(units).flatMap(([name,lines])=>{
    const found=sources[name].split(/\r?\n/).flatMap((line,i)=>
      /^\t(?:constructor\(|static wrap\(|get isKyError\()/.test(line)?[i+1]:[]);
    assert.deepEqual(found,lines,"Error source spans drifted for "+name);
    return found.map(n=>file(name)+":"+n+":2");
  });
  const proof=generate(sources);
  checkAnTT(proof);
  for(const [name,before,after,target] of [
    ["KyError","return true;","return false;",/ky_getter/],
    ["NetworkError","`, options);","`);",/network_preserved/],
    ["ResponseSizeError","this.maxResponseSize = maxResponseSize;","this.maxResponseSize = request;",/limit_preserved/],
    ["TimeoutError","Request timed out:","Request failed:",/timeout_preserved/],
    ["TimeoutError","name = 'TimeoutError'","name = 'NetworkError'",/timeout_preserved/],
    ["SchemaValidationError","this.issues = issues;","",/schema_preserved/],
    ["HTTPError","response.status === 0","response.status !== 0",/keep_http_status/],
    ["HTTPError","this.response = response;","this.response = request;",/http_preserved/],
    ["NonError","? value :","? new NonError(value) :",/wrap_identity/],
    ["NonError","message = value.message;","message = '';",/property_message/]
  ]){
    const changed=sources[name].replace(before,after);
    assert.notEqual(changed,sources[name]);
    const mutant=generate({...sources,[name]:changed});
    assert.throws(()=>checkAnTT(mutant),new RegExp("BoundaryMismatch: in ."+target.source+".:"));
  }
  return {proof,ids,assumptions};
}
