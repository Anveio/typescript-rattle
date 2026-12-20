import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";

const template = readFileSync(new URL("./options.antt.in",import.meta.url),"utf8");

function one(text,pattern) {
  const hits = [...text.matchAll(pattern)];
  assert.equal(hits.length,1,"Unsupported source or duplicate match for "+pattern);
  return hits[0].slice(1);
}

function forward(text) {
  const [a,left,op,b,right,w,e,c] = one(text,/^export const findUnknownOptions = \( options: Record<string, unknown>, \): Record<string, unknown> => \{ const unknownOptions: Record<string, unknown> = \{\}; for \(const key of Object\.keys\(options\)\) \{ if \((!?)Object\.hasOwn\((requestOptionsRegistry|kyOptionKeys), key\) (&&|\|\|) (!?)Object\.hasOwn\((requestOptionsRegistry|kyOptionKeys), key\)\) \{ Object\.defineProperty\(unknownOptions, key, \{ value: options\[key\], writable: (true|false), enumerable: (true|false), configurable: (true|false), \}\); \} \} return unknownOptions; \};$/g);
  const member = key=>key==="requestOptionsRegistry"?"r":"k";
  const test = (not,key)=>not?"(negate "+member(key)+")":member(key);
  const condition = (op==="&&"?"both":"either")+" "+test(a,left)+" "+test(b,right);
  const flags = [w,e,c].map(x=>x==="true"?"yes":"no").join(" ");
  return [
    "abbrev select : Flag → ℕ → ℕ → Definitions → Definitions",
    "select no key value xs = xs",
    "select yes key value xs = define key value "+flags+" xs",
    "abbrev forward : Entries → Definitions",
    "forward done = empty",
    "forward (entry r k key value xs) = select ("+condition+") key value (forward xs)"
  ].join("\n");
}

function search(text) {
  const [absent,op,trim] = one(text,/^export const hasSearchParameters = \(search: SearchParamsOption\): boolean => \{ if \(search === undefined\) \{ return (false|true); \} if \(search === null\) \{ throw new TypeError\('The `searchParams` option must not be `null`\. Use `undefined` to clear it\.'\); \} if \(Array\.isArray\(search\)\) \{ return search\.length > 0; \} if \(search instanceof URLSearchParams\) \{ return search\.size > 0 (\|\||&&) Boolean\(\(search as MarkedSearchParameters\)\[deletedParametersSymbol\]\?\.size\); \} if \(typeof search === 'object'\) \{ return Object\.keys\(search\)\.length > 0; \} if \(typeof search === 'string'\) \{ return search(\.trim\(\))?\.length > 0; \} return Boolean\(search\); \};$/g);
  return [
    "abbrev search : Decision",
    "search =",
    "  observe is_undefined (stop "+(absent==="true"?"accept":"reject")+")",
    "  (observe is_null (stop type_error)",
    "  (observe is_array (check array_count)",
    "  (observe is_url ("+(op==="||"?"or_else":"and_then")+" url_count (check deleted_count))",
    "  (observe is_record (check key_count)",
    "  (observe is_string (check "+(trim?"trimmed_count":"untrimmed_count")+") (check truthy))))))"
  ].join("\n");
}

const requestSpec = ["get","post","put","patch","head","delete","query"];
const retrySpec = [...requestSpec,"options","trace"];
const cases = [...retrySpec.map(x=>"m_"+x),"custom"];
function methods(constants,source) {
  const [base] = one(constants,/^export const requestMethods = \[('[a-z]+'(?:, '[a-z]+')*)\] as const;$/gm);
  const [extra] = one(source,/^const caseInsensitiveMethods = new Set<string>\(\[\.\.\.requestMethods, ('[a-z]+'(?:, '[a-z]+')*)\]\);$/gm);
  const parse = s=>s.split(", ").map(x=>x.slice(1,-1));
  const request = parse(base);
  const retry = [...request,...parse(extra)];
  assert.ok(retry.every(m=>retrySpec.includes(m)),"Unknown method class");
  const [send] = one(source,/^export const normalizeRequestMethod = \(input: string\): string =>\n\trequestMethods\.includes\(input\.toLowerCase\(\) as RequestHttpMethod\) \? input\.(toUpperCase|toLowerCase)\(\) : input;$/gm);
  const [match] = one(source,/^export const normalizeRetryMethod = \(method: string\): string =>\n\tcaseInsensitiveMethods\.has\(method\.toLowerCase\(\)\) \? method\.(toUpperCase|toLowerCase)\(\) : method;$/gm);
  const [mapper] = one(source,/^\tnormalizedRetry\.methods = normalizedRetry\.methods\.map\(method => (normalizeRetryMethod|normalizeRequestMethod)\(method\)\);$/gm);
  const table = (name,actual,expected,operation)=>[
    "abbrev "+name+"_member : Method → Flag",
    ...cases.map(x=>name+"_member "+x+" = "+(actual.includes(x.slice(2))?"yes":"no")),
    "abbrev "+name+" : Method → ℕ → ℕ → ℕ → ℕ",
    name+" m s l u = choose ("+name+"_member m) "+(operation==="toUpperCase"?"u":"l")+" s",
    "abbrev "+name+"_expected : Method → ℕ → ℕ → ℕ",
    ...cases.map(x=>name+"_expected "+x+" s replacement = "+(expected.includes(x.slice(2))?"replacement":"s"))
  ];
  return [
    ...table("request",request,requestSpec,send),
    ...table("retry",retry,retrySpec,match),
    "abbrev mapped : Method → ℕ → ℕ → ℕ → ℕ",
    "mapped m s l u = "+(mapper==="normalizeRetryMethod"?"retry":"request")+" m s l u"
  ].join("\n");
}

function callbacks(source) {
  const [entry] = one(source,/^\t\t\.\.\.Object\.fromEntries\(Object\.entries\(retry\)\.filter\(\(\[, value\]\) => value (!==|===) undefined\)\),$/gm);
  const [type] = one(source,/^\t\t\['methods', \(value: unknown\) => typeof value (===|!==) 'string'\],$/gm);
  const [bang] = one(source,/^\t\tif \(normalizedRetry\[key\]\.some\(value => (!?)isValid\(value\)\)\) \{$/gm);
  return [
    "abbrev include_entry : Value → Flag",
    "include_entry x = "+(entry==="!=="?"negate (absent x)":"absent x"),
    "abbrev valid_method : Value → Flag",
    "valid_method x = "+(type==="==="?"string_test x":"negate (string_test x)"),
    "abbrev invalid : Outcome → Outcome",
    "invalid x = "+(bang?"opposite x":"x")
  ].join("\n");
}

function model({options,normalize,constants}) {
  const parts = options.split("\n").filter(l=>!l.trim().startsWith("//")).join("\n")
    .split("\nexport const ").slice(1).map(s=>"export const "+s.trim().replace(/\s+/g," "));
  assert.equal(parts.length,2);
  const casesFor = (name,replacement)=>cases.map(x=>
    name+"_case "+x+" s l u = λ i. "+name+"_expected "+x+" s "+replacement).join("\n");
  return template.replace("-- FORWARD SOURCE",forward(parts[0]))
    .replace("-- SEARCH SOURCE",search(parts[1]))
    .replace("-- METHOD SOURCE",methods(constants,normalize))
    .replace("-- REQUEST CASES",casesFor("request","u"))
    .replace("-- RETRY CASES",casesFor("retry","l"))
    .replace("-- CALLBACK SOURCE",callbacks(normalize));
}

export function testOptions(root,checkAnTT) {
  const load = file=>readFileSync(join(root,"source",file),"utf8").replaceAll("\r\n","\n");
  const input = {options:load("utils/options.ts"),normalize:load("utils/normalize.ts"),constants:load("core/constants.ts")};
  const proof = model(input);
  checkAnTT(proof);
  for (const [key,before,after,goal] of [
    ["options","&& !Object.hasOwn","|| !Object.hasOwn",/exact_forwarding/],
    ["options","enumerable: true","enumerable: false",/exact_forwarding/],
    ["options","search.size > 0 ||","search.size > 0 &&",/parameter_trace/],
    ["options","search.trim().length","search.length",/parameter_trace/],
    ["constants","'delete', 'query'","'delete'",/request_case/],
    ["normalize","'options', 'trace'","'options'",/retry_case/],
    ["normalize","? input.toUpperCase()","? input.toLowerCase()",/request_case/],
    ["normalize","value !== undefined)),","value === undefined)),",/filter_missing/],
    ["normalize","typeof value === 'string'","typeof value !== 'string'",/reject_missing/],
    ["normalize","value => !isValid(value)","value => isValid(value)",/validation_pass/],
    ["normalize","method => normalizeRetryMethod(method)","method => normalizeRequestMethod(method)",/retry_map/]
  ]) {
    const changed = input[key].replace(before,after);
    assert.notEqual(changed,input[key]);
    const mutant = model({...input,[key]:changed});
    assert.throws(()=>checkAnTT(mutant),goal);
  }
  return {proof,ids:[
    "source/utils/options.ts:5:35","source/utils/options.ts:32:36",
    ...["6:39","14:37","42:54","58:15","62:33","89:56"].map(p=>"source/utils/normalize.ts:"+p)
  ],assumptions:[
    "Forwarding assumes stable ordinary option and registry objects, standard own-key enumeration, stable reads and successful own data-property definitions. No mutating accessors or proxies.",
    "Search parameter checks prove the order and branches of host observations including propagated exceptions. The host implements URLSearchParams, array checks, optional reads, trim and Boolean conversion.",
    "Primitive method strings, standard stable case conversion and unchanged method registries. Opaque input, uppercase and lowercase identities are supplied by the host.",
    "Callbacks assume ordinary Object.entries pairs and standard array iteration. The validator observation supplies its Boolean result or exception. The enclosing retry normalizer is outside these proofs."
  ]};
}
