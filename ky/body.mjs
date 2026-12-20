import {readFileSync} from "node:fs";
import assert from "node:assert/strict";

const template=readFileSync(new URL("./body.antt.in",import.meta.url),"utf8");
const selectors=new Map([["\\r","cr"],["\\n","lf"],['"',"quote"]]);

function declaration(text,id,arg) {
  const lines=text.split(/\r?\n/).filter(line=>line.startsWith("const "+id+" = "));
  assert.equal(lines.length,1,"Expected one declaration for "+id);
  const prefix="const "+id+" = ("+arg+": string): string => "+arg;
  assert.ok(lines[0].startsWith(prefix) && lines[0].endsWith(";"),"Unsupported declaration for "+id);
  return lines[0].slice(prefix.length,-1);
}

// Only replacement strings consisting of CR/LF escapes or plain ASCII
// letters, numbers and '%' are supported. No substitutions or callbacks.
function prefix(replacement,tail) {
  assert.match(replacement,/^(?:\\[rn]|[a-zA-Z0-9%]){0,16}$/);
  return [...replacement.matchAll(/\\[rn]|[a-zA-Z0-9%]/g)].reduceRight((rest,[unit])=>{
    const tag=selectors.get(unit)??"plain "+unit.charCodeAt(0);
    return tag+" ("+rest+")";
  },tail);
}

// For a CR the first successful alternative wins. Consume a following LF
// only if CRLF precedes CR. LF elsewhere always consumes a single unit.
function normalize(text) {
  const chain=declaration(text,"normalizeLineBreaks","value");
  const m=chain.match(/^\.replaceAll\(\/([\\rn|]+)\/g, '([^']*)'\)$/);
  assert.ok(m,"Unsupported normalizeLineBreaks expression");
  const choices=m[1].split("|");
  assert.deepEqual(choices.slice().sort(),["\\n","\\r","\\r\\n"]);
  const next=choices.indexOf("\\r\\n")<choices.indexOf("\\r")?"after_cr":"start";
  return [
    "abbrev scan : State → Word → Word",
    "scan s end = end",
    "scan s (cr xs) = "+prefix(m[2],"scan "+next+" xs"),
    "scan start (lf xs) = "+prefix(m[2],"scan start xs"),
    "scan after_cr (lf xs) = scan start xs",
    "scan s (quote xs) = quote (scan start xs)",
    "scan s (plain n xs) = plain n (scan start xs)"
  ].join("\n");
}

function escape(text) {
  const chain=declaration(text,"escapeFormDataName","name");
  const calls=[...chain.matchAll(/\.replaceAll\('(\\r|\\n|")', '([^']*)'\)/g)];
  assert.equal(calls.length,3,"Expected three replaceAll calls");
  assert.equal(calls.map(m=>m[0]).join(""),chain,"Unexpected extra operation");
  return calls.map(([,selector,replacement],i)=>{
    const name="stage"+(i+1);
    return [
      "abbrev "+name+" : Word → Word",
      name+" end = end",
      ...[...selectors.values()].map(unit=>{
        const tail=name+" xs";
        const result=unit===selectors.get(selector)?prefix(replacement,tail):unit+" ("+tail+")";
        return name+" ("+unit+" xs) = "+result;
      }),
      name+" (plain n xs) = plain n ("+name+" xs)"
    ].join("\n");
  }).join("\n\n");
}

export function bodyModel(text) {
  return template.replace("-- NORMALIZER",normalize(text)).replace("-- ESCAPER",escape(text));
}

export function testBody(source,checkAnTT) {
  const proof=bodyModel(source);
  checkAnTT(proof);
  for(const [before,after,target] of [
    ["\\r\\n|\\r|\\n","\\r|\\r\\n|\\n",/one_break/],
    ["%0D","%0A",/exact_encoding/],
    ["%22","\\n",/exact_encoding|no_raw_delimiters/]
  ]) {
    const changed=source.replace(before,after);
    assert.notEqual(source,changed);
    const mutant=bodyModel(changed);
    assert.throws(()=>checkAnTT(mutant),target);
  }
  return proof;
}
