// The transition proofs are about this reviewed TS subset. They rely on
// sticky regexp, String and UTF-16 indexing semantics and the source link
// below. Changing an unmodeled part of the parser forces review.
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
import {readModule} from "../mapper/interface.ts";

const template=readFileSync(new URL("parser.antt.in",import.meta.url),"utf8");
const source=readFileSync(new URL("../mapper/interface.ts",import.meta.url),"utf8").replaceAll("\r\n","\n");

function model(text) {
  function extract(pattern,tag) {
    const hits=[...text.matchAll(pattern)];
    assert.equal(hits.length,1,"Expected one "+tag+" transition");
    text=text.replace(pattern,"@"+tag);
    return hits[0].slice(1);
  }
  const delta=operator=>operator==="++"?"+ 1":"- 1";
  const cursor=operator=>operator==="++"?"1":"0";
  const [space]=extract(/^        pos(\+\+| \+= 0);$/gm,"space");
  const [newline]=extract(/pos = end < 0 \? source\.length : end \+ (\d+);/g,"line");
  const [begin,initial]=extract(/pos \+= (\d+);\n        let depth = (\d+);/g,"begin");
  const [up,open]=extract(/if \(source\.startsWith\("\/\*", pos\)\) \{ depth(\+\+|--); pos \+= (\d+); \}/g,"open");
  const [down,close]=extract(/if \(source\.startsWith\("\*\/", pos\)\) \{ depth(\+\+|--); pos \+= (\d+); \}/g,"close");
  const [body]=extract(/else pos(\+\+| \+= 0);/g,"inside");
  const [check]=extract(/!match \|\| pattern\.lastIndex (<=|<) pos/g,"match");
  const [maximum]=extract(/if \(value > (\d+)\)/g,"maximum");
  const [atoms]=extract(/if \(\+\+nodes > (\d+)\)/g,"atoms");
  const [implications]=extract(/if \(when\.length === (\d+)\)/g,"implications");
  const [branches]=extract(/block\(names,\{remaining:(\d+)\}\)/g,"branches");
  const [level,operator]=extract(/if \(\(level === "(product|sum)"\) !== \(op === "([*+-])"\)\) return left;/g,"operator");
  const hash=createHash("sha256").update(text).digest("hex");
  assert.equal(hash,"83518f5672400b044f6610745673308ff887d73c0b4950b88a30ed7b1d011adc","Review changes to the parser against parser.antt.in");

  // The left-folding operator loop exits on a mismatched level.
  const rows=[];
  for (const [i,stage] of ["sum","product"].entries()) {
    for(const [j,op] of ["+","-","*"].entries()){
      const label="precedence"+i+j;
      const consumes=(stage===level)===(op===operator);
      const expected=stage==="sum"?op!=="*":op==="*";
      rows.push("pub "+label+" : "+Number(consumes)+" ≡ "+Number(expected),label+" = omega");
    }
  }
  const terms={white:cursor(space),newline,begin,initial,open,close,inside:cursor(body),
    deeper:"d "+delta(up),shallower:"d "+delta(down),guard:check==="<="?"p < e":"p ≤ e",
    maximum,atoms,implications,branches};
  return template.replace(/\$(\w+)/g,(_,name)=>{
    assert.ok(Object.hasOwn(terms,name));
    return terms[name];
  }).replace("-- OPERATOR TABLE",rows.join("\n"));
}

function boundaries() {
  const fn=body=>"pub fn sample(x: u32) -> u32 { "+body+" }";
  const chain=n=>Array(n).fill("x").join(" + ");
  const branch=n=>"if x < 1 { 0 } else { ".repeat(n)+"x"+" }".repeat(n);
  const conditions=n=>"pub fn t(x: u32) -> u32 ensures { "+"x ≡ 0 → ".repeat(n)+"result ≡ x } { x }";
  for(const [good,bad,expected] of [
    [fn(chain(128)),fn(chain(129)),/128-atom/],
    [fn(branch(32)),fn(branch(33)),/Too many branches/],
    [conditions(16),conditions(17),/Too many implications/],
    [fn("4_294_967_295"),fn("4_294_967_296"),/32-bit/]
  ]){
    assert.equal(readModule(good).length,1);
    assert.throws(()=>readModule(bad),expected);
  }
  const comments=" \t// 🧩\n/* /* nested */ */ ";
  const [decl]=readModule(comments+fn("1 + x * x - 1"));
  assert.equal(decl.start,comments.length+"pub fn ".length);
  assert.equal(decl.body.op,"-");
  assert.equal(decl.body.left.op,"+");
  assert.equal(decl.body.left.right.op,"*");
  assert.throws(()=>readModule("/* /* */"),/Unterminated/);
}

// Called by the repository verifier. Mutate only the in-memory source
// supplied to the model generator, never the installed parser.
export function testParser(checkAnTT) {
  const proof=model(source);
  checkAnTT(proof);
  for (const [before,after,goal] of [
    ["end + 1;","end + 0;","lineEnd"],
    ["depth--;","depth++;","closeComment"],
    ["depth++; pos += 2","depth++; pos += 3","openComment"],
    ["pattern.lastIndex <= pos","pattern.lastIndex < pos","matched"],
    ["value > 4294967295","value > 4294967296","literalFits"],
    ["nodes > 128","nodes > 129","atomFits"],
    ["when.length === 16","when.length === 17","guardFits"],
    ["remaining:32","remaining:31","branchLimit"],
    ['!== (op === "*")','!== (op === "+")',"precedence00"]
  ]){
    const changed=source.replace(before,after);
    assert.notEqual(changed,source);
    const mutant=model(changed);
    assert.throws(()=>checkAnTT(mutant),new RegExp("TacticRefused: in ."+goal));
  }
  assert.throws(()=>model(source.replace("--budget.remaining","++budget.remaining")),/Review changes/);
  boundaries();
  console.log("PASS AnTT scanner steps, comment depth, parser budgets, operator levels and nine rejected mutations");
  return proof;
}
