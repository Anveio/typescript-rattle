import {readFileSync} from "node:fs";
import assert from "node:assert/strict";

const template=readFileSync(new URL("./guards.antt.in",import.meta.url),"utf8");
const values=["nil","prim","html_dda","callable","ordinary","array","revoked",
  "nan","neg_inf","negative","neg_zero","pos_zero","positive","pos_inf"];

// Short-circuit evaluation must rule out coercion on non-number inputs.
// A revoked object proxy has typeof object but Array.isArray throws.
function table(name,accepts,raises=[],coerces=[]) {
  return ["abbrev "+name+" : Value → Result",
    ...values.map(x=>name+" "+x+" = "+(raises.includes(x)?"raised":
      coerces.includes(x)?"coercion":accepts.includes(x)?"accept":"reject"))].join("\n");
}
const nonNumbers=values.slice(0,7);
const primitives=[
  table("is_null",["nil"]),
  table("type_object",["nil","ordinary","array","revoked"]),
  table("type_number",values.slice(7)),
  table("is_array",["array"],["revoked"]),
  table("ge_zero",["neg_zero","pos_zero","positive","pos_inf"],[],nonNumbers),
  table("gt_zero",["positive","pos_inf"],[],nonNumbers)
].join("\n\n");

function agreement(fn,accepts,raises=[]) {
  const policy="expected_"+fn;
  const goal="correct_"+fn;
  return [
    table(policy,accepts,raises),
    "pub "+goal+" : (x : Value) → "+fn+" x ≡ "+policy+" x",
    ...values.map(x=>goal+" "+x+" = λ i. "+policy+" "+x)
  ].join("\n");
}

const spec=[
  agreement("isObject",["ordinary","array","revoked"]),
  agreement("isNonArrayObject",["ordinary"],["revoked"]),
  agreement("isNonNegativeNumber",["neg_zero","pos_zero","positive","pos_inf"])
].join("\n\n");

function unique(text,pattern) {
  const matches=[...text.matchAll(pattern)];
  assert.equal(matches.length,1,"Expected one match for "+pattern);
  return matches[0].slice(1);
}

function pureGuards(text) {
  const [nullOp,type]=unique(text,/^export const isObject = \(value: unknown\): value is object => value (!==|===) null && typeof value === '(object|number)';$/gm);
  const [bang]=unique(text,/^export const isNonArrayObject = \(value: unknown\): value is object => isObject\(value\) && (!?)Array\.isArray\(value\);$/gm);
  const [numberType,op]=unique(text,/^export const isNonNegativeNumber = \(value: unknown\): value is number => typeof value === '(number|object)' && value (>=|>) 0;$/gm);
  const flip=(negated,p)=>negated?"negate ("+p+")":p;
  return [
    "abbrev isObject : Value → Result",
    "isObject x = both ("+flip(nullOp==="!==","is_null x")+") (type_"+type+" x)",
    "abbrev isNonArrayObject : Value → Result",
    "isNonArrayObject x = both (isObject x) ("+flip(bang,"is_array x")+")",
    "abbrev isNonNegativeNumber : Value → Result",
    "isNonNegativeNumber x = both (type_"+numberType+" x) ("+(op===">="?"ge_zero":"gt_zero")+" x)"
  ].join("\n");
}

const classNames={Error:"js_error",Request:"request",Response:"response"};
const kyNames={HTTPError:"http",NetworkError:"network",TimeoutError:"timeout",ForceRetryError:"force_retry",ResponseSizeError:"response_size"};
const boolean=op=>op==="&&"?"and_then":"or_else";

function observations(isText,guardsText) {
  const result=[];
  unique(isText,/^const objectToString = Object\.prototype\.toString;$/gm);
  for(const id of Object.keys(classNames)) {
    const declaration="^export const is"+id+" = \\(value: unknown\\): value is "+id+" =>\\n\\t";
    const [ctor,op,tag]=unique(isText,new RegExp(declaration+String.raw`value instanceof (Error|globalThis\.Request|globalThis\.Response) (\|\||&&) objectToString\.call\(value\) === '\[object (Error|Request|Response)\]';$`,"gm"));
    result.push("abbrev is"+id+" : Decision",
      "is"+id+" = "+boolean(op)+" (check (instance "+classNames[ctor.split(".").at(-1)]+")) (check (string_tag "+classNames[tag]+"))");
  }
  const [marker]=unique(guardsText,/^export function isKyError\(error: unknown\): error is KyError \{\n(?:\t\/\/[^\n]*\n)*\treturn \(error as any\)\?\.isKyError === (true|false);\n\}$/gm);
  const [outer,inner]=unique(guardsText,/^const isErrorType = \(error: unknown, errorType: \{name: string\}\): boolean =>\n\terror instanceof \(errorType as any\) (\|\||&&) \(isKyError\(error\) (\|\||&&) error\.name === errorType\.name\);$/gm);
  result.push("abbrev isKyError : Decision","isKyError = and_then is_present (check marker_"+marker+")",
    "abbrev isErrorType : Brand → Decision",
    "isErrorType b = "+boolean(outer)+" (check (instance b)) ("+boolean(inner)+" isKyError (check (same_name b)))");
  for(const id of Object.keys(kyNames)) {
    const generic=id==="HTTPError";
    const declaration="^export function is"+id+(generic?"<T = unknown>":"")+"\\(error: unknown\\): error is "+id+(generic?"<T>":"")+" \\{\\n\\t";
    const [ctor]=unique(guardsText,new RegExp(declaration+String.raw`return isErrorType\(error, ([A-Za-z]+)\);\n\}$`,"gm"));
    assert.ok(Object.hasOwn(kyNames,ctor));
    assert.ok(guardsText.split("\n").includes("import {"+ctor+"} from '../errors/"+ctor+".js';"));
    result.push("abbrev is"+id+" : Decision","is"+id+" = isErrorType "+kyNames[ctor]);
  }
  return result.join("\n");
}

export function guardModel(isText,guardsText) {
  isText=isText.replaceAll("\r\n","\n");
  guardsText=guardsText.replaceAll("\r\n","\n");
  return template.replace("-- VALUE PRIMITIVES",primitives)
    .replace("-- PURE SOURCE",pureGuards(isText))
    .replace("-- VALUE SPEC",spec)
    .replace("-- OBSERVATION SOURCE",observations(isText,guardsText));
}

export function testGuards(isText,guardsText,checkAnTT) {
  const proof=guardModel(isText,guardsText);
  checkAnTT(proof);
  for (const [file,before,after,target] of [
    [0,"value !== null","value === null",/correct_isObject/],
    [0,"!Array.isArray(value)","Array.isArray(value)",/correct_isNonArrayObject/],
    [0,"value >= 0","value > 0",/correct_isNonNegativeNumber/],
    [0,"'[object Request]'","'[object Response]'",/request_trace/],
    [1,"?.isKyError === true","?.isKyError === false",/marker_trace/],
    [1,"isKyError(error) && error.name","isKyError(error) || error.name",/error_type_trace/],
    [1,"isErrorType(error, HTTPError)","isErrorType(error, NetworkError)",/http_trace/]
  ]) {
    const texts=[isText,guardsText];
    const changed=texts[file].replace(before,after);
    assert.notEqual(texts[file],changed);
    texts[file]=changed;
    const mutation=guardModel(...texts);
    assert.throws(()=>checkAnTT(mutation),target);
  }
  return proof;
}
