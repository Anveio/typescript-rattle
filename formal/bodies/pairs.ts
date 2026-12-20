import assert from "node:assert/strict";
import {API} from "typescript/async";
import * as ts from "typescript/ast";
import {template,prelude,type Check,type Bundle,type Entry} from "./lower.ts";

const sites=[
  ["mapper/generate.ts",40,"fn.params","parameterType","tuple k (types i)","Reads the name and matching index of the type vector."],
  ["mapper/proof.ts",49,"fn.params","seedPair","tuple k (integer 0)","Initializes the parameter's own name to zero."],
  ["mapper/proof.ts",73,"fn.params","variablePair","tuple k (prefix 120 i)","Pairs the name with x followed by the decimal parameter index."],
  ["mapper/runtime.ts",98,"functions","boundPair","make k (f d)","Returns the name paired with the binding of its own definition or propagates its failure."]
] as const;

// A0 is the callback argument. A1 is the actual ordinal passed by Array.map.
// 'types' and 'bind' are captured from the two enclosing templates checked
// in the same build. Everything else must be local, typed and side-effect free.
function lowerPair(body:ts.ArrowFunction,source:ts.SourceFile,receiver:string) {
  assert.ok(!body.modifiers?.length&&!body.typeParameters&&!body.type&&!body.asteriskToken);
  const call=body.parent;
  assert.ok(ts.isCallExpression(call)&&call.arguments.length===1&&call.arguments[0]===body&&
    call.expression.getText(source)===receiver+".map"&&!call.questionDotToken&&!call.typeArguments);
  const names=body.parameters.map(arg=>{
    assert.ok(ts.isIdentifier(arg.name)&&!arg.dotDotDotToken&&!arg.initializer&&!arg.questionToken&&!arg.type&&!arg.modifiers);
    return arg.name.text;
  });
  assert.ok((names.length===1||names.length===2)&&new Set(names).size===names.length);
  assert.ok(!names.some(n=>["types","bind"].includes(n)));
  const items=body.body;
  assert.ok(ts.isArrayLiteralExpression(items)&&items.elements.length===2);
  const a=items.elements[0]!,b=items.elements[1]!;
  assert.ok(ts.isPropertyAccessExpression(a)&&!a.questionDotToken&&ts.isIdentifier(a.expression)&&a.expression.text===names[0]);
  const key=a.name.getText(source);
  assert.ok(key==="name"||key==="start");
  function ordinal(e:ts.Expression) {
    if(ts.isNumericLiteral(e)&&e.getText(source)==="0")return "fixed";
    assert.ok(ts.isIdentifier(e)&&e.text===names[1]);
    return "current";
  }
  function rhs() {
    if(ts.isElementAccessExpression(b)){
      assert.ok(!b.questionDotToken&&ts.isIdentifier(b.expression)&&b.expression.text==="types"&&receiver==="fn.params");
      return "readAt "+ordinal(b.argumentExpression);
    }
    if(ts.isNumericLiteral(b)){
      assert.match(b.getText(source),/^[0-9]$/);
      return "constant "+b.getText(source);
    }
    if(ts.isBinaryExpression(b)){
      assert.ok(b.operatorToken.kind===ts.SyntaxKind.PlusToken&&ts.isStringLiteral(b.left));
      assert.match(b.left.getText(source),/^"[a-z]"$/);
      return "tagged "+b.left.text.charCodeAt(0)+" "+ordinal(b.right);
    }
    assert.ok(ts.isCallExpression(b)&&b.expression.getText(source)==="bind"&&receiver==="functions"&&
      !b.questionDotToken&&!b.typeArguments&&b.arguments.length===1);
    const arg=b.arguments[0]!;
    assert.ok(ts.isIdentifier(arg)&&arg.text===names[0],"Only bind of the original callback argument");
    return "bind own";
  }
  return (key==="name"?"own":"offset")+" ("+rhs()+")";
}

export async function pairs(sources:Record<string,string>):Promise<Bundle>{
  const api=new API();
  const lines=[prelude,template("pairs.antt.in")];
  const entries:Entry[]=[];
  try{
    for(const [file,line,receiver,goal,spec,contract] of sites){
      const lease=await api.createSourceFile(file,sources[file]!);
      try {
        const src=lease.sourceFile;
        const found:ts.ArrowFunction[]=[];
        function visit(n:ts.Node) {
          if(ts.isArrowFunction(n)&&src.getLineAndCharacterOfPosition(n.getStart(src)).line+1===line)found.push(n);
          n.forEachChild(visit);
        }
        visit(src);
        assert.equal(found.length,1);
        const step=lowerPair(found[0]!,src,receiver);
        lines.push("pub "+goal+" : (i : ℕ) (types : ℕ → Value) (f : Value → Output) (k s d p : Value) →",
          "  mapStep "+step+" i types f k s d p ≡ "+spec,
          goal+" i types f k s d p = λ j. "+spec);
        entries.push({file,line,goal,contract,assumes:"Ordinary dense ordered arrays, records with stable fields, primitive index conversion, the enclosing types or bind capture and tuple allocation."});
      } finally {await lease.dispose();}
    }
  } finally {await api.close();}
  return {proof:lines.join("\n"),entries};
}
export async function testPairs(sources:Record<string,string>,check:Check) {
  for(const [i,before,after] of [[0,"types[i]","types[0]"],[1,"p.name","p.start"],[2,'"x"','"y"'],[3,"fn.name","fn.start"]] as const) {
    const [file,line,,goal]=sites[i];
    const changed=sources[file]!.split("\n");
    changed[line-1]=changed[line-1]!.replace(before,after);
    const bad=await pairs({...sources,[file]:changed.join("\n")});
    assert.throws(()=>check(bad.proof),new RegExp("\\b"+goal+"\\b"));
  }
  const file="mapper/runtime.ts";
  await assert.rejects(pairs({...sources,[file]:sources[file]!.replace("bind(fn)]","bind(other)]")}),/original callback argument/);
}
