// Compile whole concise arrow bodies, preserving the actual AST shape.
// Only declaratively specified calling contexts are trusted. There is no
// extraction by matching the expected body text. Numeric values are legal
// only when JS performs string concatenation at the enclosing + node.
import assert from "node:assert/strict";
import {API} from "typescript/async";
import * as ts from "typescript/ast";
import {prelude,template,type Bundle,type Check,type Entry} from "./lower.ts";

const generate="mapper/generate.ts",prover="mapper/proof.ts";
type Site = {
  file:string;line:number;receiver:string;goal:string;
  field:"payload"|"ordinal";prefix:string;suffix:string;
};
const sites:Site[]=[
  {file:generate,line:39,receiver:"fn.params",goal:"typeName",field:"ordinal",prefix:"T",suffix:""},
  {file:generate,line:50,receiver:"types",goal:"u32Wrapper",field:"payload",prefix:"U32Arg<",suffix:">"},
  {file:generate,line:61,receiver:"types",goal:"constBinder",field:"payload",prefix:"const ",suffix:" extends number"},
  {file:prover,line:92,receiver:"names",goal:"upperHypothesis",field:"payload",prefix:"",suffix:" ≤ 4294967295"},
  {file:prover,line:96,receiver:"assumptions",goal:"assumptionName",field:"ordinal",prefix:"h",suffix:""},
  {file:prover,line:108,receiver:"claims",goal:"wrappedClaim",field:"payload",prefix:"(",suffix:")"},
  {file:prover,line:133,receiver:"names",goal:"natBinder",field:"payload",prefix:"(",suffix:" : ℕ)"},
  {file:prover,line:134,receiver:"hypotheses",goal:"wrappedHypothesis",field:"payload",prefix:"(",suffix:")"}
];

function word(s:string) {
  // charCodeAt includes both halves of a supplementary character.
  let out="empty";
  for (let i=s.length-1;i>=0;i--) out="(ch "+s.charCodeAt(i)+" "+out+")";
  return out;
}

type Term={ir:string;numeric:boolean};
function numberToken(node:ts.Node,source:ts.SourceFile):Term {
  const raw=node.getText(source);
  assert.ok(ts.isNumericLiteral(node) && /^(?:0|[1-9][0-9]{0,9})$/.test(raw),
    "Expected a canonical decimal integer no longer than ten digits");
  // These integers are exactly representable, with non-exponential spelling.
  return {ir:"(literal "+word(raw)+")",numeric:true};
}

// The only captured binding in these bodies is a module constant. Reject
// extra declarations, parameters, bindings, property lookups and writes
// rather than treating an arbitrary identifier as that global value.
function maximum(source:ts.SourceFile) {
  let value:Term|undefined;
  function walk(node:ts.Node) {
    if(ts.isIdentifier(node) && node.text==="maximum"){
      const parent=node.parent;
      if(ts.isVariableDeclaration(parent) && parent.name===node) {
        const list=parent.parent;
        assert.ok(!value && parent.initializer && ts.isVariableDeclarationList(list)
          && (list.flags & ts.NodeFlags.BlockScoped)===ts.NodeFlags.Const && ts.isVariableStatement(list.parent)
          && list.parent.parent===source,"Expected one unshadowed module constant");
        value=numberToken(parent.initializer,source);
      } else assert.ok(ts.isBinaryExpression(parent) && parent.operatorToken.kind===ts.SyntaxKind.PlusToken
        && parent.right===node,"Unexpected use or shadowing of maximum");
    }
    node.forEachChild(walk);
  }
  walk(source);
  assert.ok(value,"Missing module constant maximum");
  return value;
}

function compile(node:ts.ArrowFunction,site:Site,source:ts.SourceFile,cap?:Term) {
  const map=node.parent;
  assert.ok(ts.isCallExpression(map) && map.arguments.length===1 && map.arguments[0]===node
    && !map.questionDotToken && ts.isPropertyAccessExpression(map.expression)
    && !map.expression.questionDotToken && map.expression.name.text==="map"
    && map.expression.expression.getText(source)===site.receiver,"Unexpected map callback context");
  const position=site.field==="ordinal"?1:0;
  assert.ok(!node.modifiers && !node.typeParameters && !node.type && node.parameters.length===position+1,
    "Only plain synchronous map callbacks are supported");
  const params=node.parameters.map(p=>{
    assert.ok(!p.initializer && !p.dotDotDotToken && !p.type && !p.questionToken && !p.modifiers
      && ts.isIdentifier(p.name),"Only plain parameter bindings are supported");
    return p.name.text;
  });
  assert.equal(new Set(params).size,params.length,"Duplicate parameter");
  function expression(e:ts.Node):Term {
    if(ts.isParenthesizedExpression(e)) return expression(e.expression);
    if(ts.isStringLiteral(e)){
      // Exclude escapes with ambiguous host decoding. Compare the decoded
      // token with the actual lexical spelling through an independent parser.
      const raw=e.getText(source);
      assert.ok(raw.startsWith('"') && JSON.parse(raw)===e.text,"Unsupported string literal");
      return {ir:"(literal "+word(e.text)+")",numeric:false};
    }
    if(ts.isNumericLiteral(e)) return numberToken(e,source);
    if(ts.isIdentifier(e)){
      if(e.text===params[position]) return {ir:site.field,numeric:position===1};
      if(e.text==="maximum" && cap) return cap;
      throw Error("Unmodeled binding "+e.text);
    }
    assert.ok(ts.isBinaryExpression(e) && e.operatorToken.kind===ts.SyntaxKind.PlusToken,"Unsupported concatenation expression");
    const a=expression(e.left), b=expression(e.right);
    assert.ok(!a.numeric || !b.numeric,"Numeric addition is outside the text fragment");
    return {ir:"(plus "+a.ir+" "+b.ir+")",numeric:false};
  }
  const t=expression(node.body);
  assert.ok(!t.numeric,"Expected a string result");
  return t.ir;
}

export async function strings(sources:Record<string,string>):Promise<Bundle> {
  const api=new API();
  const lines=[prelude,template("strings.antt.in")];
  const entries:Entry[]=[];
  try {
    for(const file of [generate,prover]) {
      const text=sources[file]; assert.ok(text,"Missing source "+file);
      const result=await api.transpileModule(text,{fileName:file,reportDiagnostics:true});
      assert.deepEqual(result.diagnostics??[],[],"TypeScript syntax errors in "+file);
      const lease=await api.createSourceFile(file,text);
      try {
        const source=lease.sourceFile;
        const cap=file===prover?maximum(source):undefined;
        const callbacks=new Map<number,ts.ArrowFunction[]>();
        function walk(node:ts.Node) {
          if(ts.isArrowFunction(node)){
            const line=source.getLineAndCharacterOfPosition(node.getStart(source)).line+1;
            callbacks.set(line,[...callbacks.get(line)??[],node]);
          }
          node.forEachChild(walk);
        }
        walk(source);
        for(const site of sites.filter(s=>s.file===file)){
          const {line,goal,prefix,suffix,field}=site;
          const arrows=callbacks.get(line);
          assert.ok(arrows && arrows.length===1,"Expected one callback at "+file+":"+line);
          const ir=compile(arrows[0]!,site,source,cap);
          const expected="cat "+word(prefix)+" (cat "+(field==="ordinal"?"d":"w")+" "+word(suffix)+")";
          lines.push("abbrev code"+goal+" : Text","code"+goal+" = "+ir,
            "pub "+goal+" : (w d : Word) → evaluate code"+goal+" w d ≡ "+expected,
            goal+" w d = exactText code"+goal+" w d");
          entries.push({file,line,goal,
            contract:"For every "+(field==="ordinal"?"decimal array index":"UTF-16 payload")+
              ", emit exactly "+JSON.stringify(prefix)+" followed by it and "+JSON.stringify(suffix)+".",
            assumes:field==="ordinal"?"JS gives a primitive array index and its ordinary decimal conversion.":"The map argument is a primitive JS string."});
        }
      } finally { await lease.dispose(); }
    }
  } finally { await api.close(); }
  return {proof:lines.join("\n"),entries};
}

export async function testStrings(sources:Record<string,string>,check:Check) {
  for(const [site,old,edit] of [
    [0,'"T"','"X"'],[1,'"U32Arg<"','"I32Arg<"'],[2,'" extends number"','" extends bigint"'],
    [3,'" ≤ "','" < "'],[4,'"h"','"g"'],[5,'")"','"]"'],[6,'" : ℕ)"','" : ℤ)"'],[7,'"("','"["']
  ] as const) {
    const {file,line,goal}=sites[site]!;
    const lines=sources[file]!.split("\n");
    assert.equal(lines[line-1]!.split(old).length,2);
    lines[line-1]=lines[line-1]!.replace(old,edit);
    const changed=await strings({...sources,[file]:lines.join("\n")});
    assert.throws(()=>check(changed.proof),new RegExp("\\b"+goal+"\\b"));
  }
  const cap=await strings({...sources,[prover]:sources[prover]!.replace("const maximum = 4294967295","const maximum = 4294967294")});
  assert.throws(()=>check(cap.proof),/upperHypothesis/);
  for(const [edit,why] of [
    ['"T" + (i + 1)',/Numeric addition/],['"T" + String(i)',/Unsupported concatenation/],['"T" + _',/Unmodeled binding/]
  ] as const) {
    await assert.rejects(strings({...sources,[generate]:sources[generate]!.replace('"T" + i',edit)}),why);
  }
}
