// AST lowering for the solver, predicate calls, complete theorem text and
// a finite-alternative regex fragment. No arbitrary regex or source runs.
import assert from "node:assert/strict";
import * as ts from "typescript/ast";
import {API} from "typescript/async";
import {prelude,template,type Bundle,type Check,type Entry} from "./lower.ts";

const file="mapper/proof.ts";
const fixed=["lookup","minimum","proposition","expr","names"];
function word(s:string){
  let w="empty";
  for(let i=s.length-1;i>=0;i--)w="(ch "+s.charCodeAt(i)+" "+w+")";
  return w;
}
function words(xs:string[]){
  return xs.reduceRight((rest,x)=>"(cons "+word(x)+" "+rest+")","nil");
}
function unwrap(x:ts.Node):ts.Node {
  while(ts.isParenthesizedExpression(x))x=x.expression;
  return x;
}
function id(x:ts.Node) {
  const e=unwrap(x);
  assert.ok(ts.isIdentifier(e),"Expected an identifier");
  return e.text;
}
function str(x:ts.Node) {
  const e=unwrap(x);
  assert.ok(ts.isStringLiteral(e),"Expected a string literal");
  const s=e.getText(e.getSourceFile());
  assert.ok(s.startsWith('"') && JSON.parse(s)===e.text,"Unsupported string escape");
  return e.text;
}
function call(x:ts.Node,...arities:number[]) {
  const e=unwrap(x);
  assert.ok(ts.isCallExpression(e)&&!e.questionDotToken&&!e.typeArguments&&arities.includes(e.arguments.length)&&
    e.arguments.every(a=>!ts.isSpreadElement(a)),"Unexpected call");
  return e;
}
function prop(x:ts.Node) {
  const e=unwrap(x);
  assert.ok(ts.isPropertyAccessExpression(e)&&!e.questionDotToken&&ts.isIdentifier(e.name),"Unsafe or unknown access");
  return e;
}
function field(x:ts.Node,param:string) {
  const p=prop(x);
  assert.equal(id(p.expression),param);
  return p.name.text;
}
function args(fn:ts.FunctionDeclaration|ts.ArrowFunction,n:number){
  assert.ok(!fn.modifiers&&!fn.typeParameters&&!fn.asteriskToken&&fn.parameters.length===n,"Unexpected signature");
  const result=fn.parameters.map(p=>{
    assert.ok(ts.isIdentifier(p.name)&&!fixed.includes(p.name.text)&&!p.modifiers&&
      !p.questionToken&&!p.dotDotDotToken&&!p.initializer,"Unexpected parameter");
    return p.name.text;
  });
  assert.equal(new Set(result).size,n);
  return result;
}
function returned(fn:ts.FunctionDeclaration) {
  assert.ok(fn.body?.statements.length===1,"Expected a single statement");
  const stmt=fn.body.statements[0]!;
  assert.ok(ts.isReturnStatement(stmt)&&stmt.expression);
  return unwrap(stmt.expression);
}
function lookup(node:ts.Node,param:string){
  const c=call(node,3);
  assert.equal(id(c.expression),"lookup");
  assert.equal(id(c.arguments[0]!),"minimum");
  const key=unwrap(c.arguments[1]!),pos=unwrap(c.arguments[2]!);
  let name="own",offset="start";
  if(ts.isStringLiteral(key))name="(fixed "+word(str(key))+")";
  else assert.equal(field(key,param),"name");
  if(ts.isNumericLiteral(pos)){
    const raw=pos.getText(pos.getSourceFile());
    assert.match(raw,/^[0-9]$/);
    offset="(index "+raw+")";
  }else assert.equal(field(pos,param),"start");
  return "(lookup "+name+" "+offset+")";
}
function atom(fn:ts.ArrowFunction){
  const x=args(fn,1)[0]!;
  assert.ok(ts.isVariableDeclaration(fn.parent)&&id(fn.parent.name)==="value"&&fn.parent.initializer===fn);
  const ternary=unwrap(fn.body);
  assert.ok(ts.isConditionalExpression(ternary));
  const guard=unwrap(ternary.condition);
  assert.ok(ts.isBinaryExpression(guard)&&guard.operatorToken.kind===ts.SyntaxKind.EqualsEqualsEqualsToken);
  assert.equal(field(guard.left,x),"type");
  const tag=str(guard.right);
  assert.ok(tag==="num"||tag==="var");
  const what=field(tag==="num"?ternary.whenTrue:ternary.whenFalse,x);
  assert.ok(what==="value"||what==="start");
  return {value:what==="value"?"readValue":"readStart",variable:lookup(tag==="num"?ternary.whenFalse:ternary.whenTrue,x)};
}
function comparison(fn:ts.FunctionDeclaration){
  const c=args(fn,1)[0]!;
  const combine=call(returned(fn),3);
  assert.equal(id(combine.expression),"proposition");
  function subterm(x:ts.Node){
    const inner=call(x,1,2);
    assert.equal(id(inner.expression),"expr");
    const side=field(inner.arguments[0]!,c);
    assert.ok(side==="left"||side==="right");
    const flag=inner.arguments[1];
    assert.ok(!flag||flag.kind===ts.SyntaxKind.TrueKeyword||flag.kind===ts.SyntaxKind.FalseKeyword);
    return (side==="left"?"l":"r")+" "+(flag?.kind===ts.SyntaxKind.TrueKeyword?"yes":"no");
  }
  const token=unwrap(combine.arguments[2]!);
  const op=ts.isStringLiteral(token)?"(fixed "+word(str(token))+")":"own";
  if(op==="own")assert.equal(field(token,c),"op");
  return "(cmp "+subterm(combine.arguments[0]!)+" "+subterm(combine.arguments[1]!)+" "+op+")";
}

function regex(fn:ts.ArrowFunction) {
  const line=args(fn,1)[0]!;
  const use=call(fn.body,1);
  assert.equal(id(use.arguments[0]!),line);
  const test=prop(use.expression);
  assert.equal(test.name.text,"test");
  const pattern=unwrap(test.expression);
  assert.ok(ts.isRegularExpressionLiteral(pattern));
  const raw=pattern.getText(pattern.getSourceFile());
  assert.match(raw,/^\/[a-zA-Z:]+(?:\|[a-zA-Z:]+)*\/$/,"Only literal alternatives, no flags or metacharacters");
  return words(raw.slice(1,-1).split("|"));
}

function goal(fn:ts.FunctionDeclaration){
  const [name,hypotheses,conclusion]=args(fn,3);
  function vector(node:ts.Node):string{
    const x=unwrap(node);
    if(ts.isIdentifier(x)){
      assert.ok(x.text==="names"||x.text===hypotheses);
      return x.text==="names"?"names":"assumptions";
    }
    if(ts.isCallExpression(x)){
      const map=call(x,1),array=prop(map.expression);
      assert.equal(array.name.text,"map");
      const cb=map.arguments[0]!;
      assert.ok(ts.isArrowFunction(cb));
      const keys=args(cb,2);
      const body=unwrap(cb.body);
      assert.ok(ts.isBinaryExpression(body)&&body.operatorToken.kind===ts.SyntaxKind.PlusToken);
      assert.equal(id(body.right),keys[1]);
      return "(enumerate "+word(str(body.left))+" digits 0 "+vector(array.expression)+")";
    }
    assert.ok(ts.isArrayLiteralExpression(x));
    return x.elements.reduceRight<string>((rest,e)=>{
      if(ts.isSpreadElement(e))return rest==="nil"?vector(e.expression):"(append "+vector(e.expression)+" "+rest+")";
      assert.equal(id(e),name);
      return "(cons name "+rest+")";
    },"nil");
  }
  function doc(node:ts.Node):string{
    const x=unwrap(node);
    if(ts.isBinaryExpression(x)){
      assert.equal(x.operatorToken.kind,ts.SyntaxKind.PlusToken);
      return "(add "+doc(x.left)+" "+doc(x.right)+")";
    }
    if(ts.isStringLiteral(x))return "(leaf "+word(str(x))+")";
    if(ts.isIdentifier(x)){
      assert.ok(x.text===name||x.text===conclusion);
      return x.text===name?"(leaf name)":"(leaf conclusion)";
    }
    const join=call(x,1),array=prop(join.expression);
    assert.equal(array.name.text,"join");
    return "(leaf (join "+word(str(join.arguments[0]!))+" "+vector(array.expression)+"))";
  }
  return doc(returned(fn));
}

function expectedGoal(){
  const space=word(" ");
  const signature="(join "+space+" names)";
  const hyps="(join "+word(" → ")+" assumptions)";
  const bindings="(join "+space+" (cons name (append names (enumerate "+word("h")+" digits 0 assumptions))))";
  return [word("\npub "),"name",word(" : ("),signature,word(" : ℕ) → "),hyps,word(" → "),
    "conclusion",word("\n"),bindings,word(" = omega\n")].reduceRight((tail,w)=>"(cat "+w+" "+tail+")","empty");
}

type Selected=ts.FunctionDeclaration|ts.ArrowFunction;
function select(src:ts.SourceFile,line:number,owner:string):Selected {
  const found:Selected[]=[];
  function walk(node:ts.Node){
    if((ts.isFunctionDeclaration(node)||ts.isArrowFunction(node))&&
      src.getLineAndCharacterOfPosition(node.getStart(src)).line+1===line)found.push(node);
    node.forEachChild(walk);
  }
  walk(src);
  assert.equal(found.length,1);
  const fn=found[0]!;
  let context=fn.parent;
  while(!ts.isSourceFile(context)&&!ts.isFunctionLikeDeclaration(context))context=context.parent;
  assert.ok(ts.isFunctionDeclaration(context)&&context.name?.text===owner,"Wrong lexical owner");
  return fn;
}
function nested(src:ts.SourceFile,line:number,name:string){
  const fn=select(src,line,"theorem");
  assert.ok(ts.isFunctionDeclaration(fn)&&fn.name?.text===name);
  return fn;
}
function arrow(src:ts.SourceFile,line:number,owner:string,method?:string){
  const fn=select(src,line,owner);
  assert.ok(ts.isArrowFunction(fn));
  if(method){
    const use=call(fn.parent,1);
    assert.ok(use.arguments[0]===fn&&prop(use.expression).name.text===method);
  }
  return fn;
}
const stable="Stable plain data and a fixed minimum map. The lookup operation may return or throw.";
const entries:Entry[]=[
  {file,line:50,goal:"atomBehavior",contract:"Return the numeric payload directly or invoke lookup with the exact variable name and offset, forwarding its outcome.",assumes:stable},
  {file,line:66,goal:"projectionExact",contract:"Make one lookup with the original key and position and preserve both success and exception outcomes.",assumes:stable},
  {file,line:89,goal:"comparisonTrace",contract:"Call expr on the left then the right in contract mode and combine their results under the original operator. Any exception short-circuits.",assumes:"Stable fields and synchronous, stateful expr and proposition operations, with expr defaulting to false."},
  {file,line:93,goal:"goalText",contract:"Produce the exact complete AnTT declaration and omega equation for arbitrary variable and assumption lists, including their indexed names.",assumes:"Dense immutable arrays of primitive strings, built-in map, iteration and join, decimal conversion of indices and available memory."},
  {file,line:167,goal:"diagnosticMatch",contract:"A line matches exactly when it contains Refused, Mismatch, Error or error: as a case-sensitive contiguous substring.",assumes:"Primitive JS strings and standard regex search over UTF-16 without flags."}
];
export async function atoms(sources:Record<string,string>):Promise<Bundle>{
  const input=sources[file];assert.ok(input);
  const api=new API();
  try{
    const result=await api.transpileModule(input,{fileName:file,reportDiagnostics:true});
    assert.deepEqual(result.diagnostics??[],[]);
    const lease=await api.createSourceFile(file,input);
    try{
      const src=lease.sourceFile;
      const projection=arrow(src,66,"checkDomain","map");
      const parts:Record<string,string>={
        ...atom(arrow(src,50,"checkDomain")),
        projection:lookup(projection.body,args(projection,1)[0]!),
        compare:comparison(nested(src,89,"comparison")),
        regex:regex(arrow(src,167,"checkAnTT","find")),
        tokens:words(["Refused","Mismatch","Error","error:"]),
        doc:goal(nested(src,93,"goal")),format:expectedGoal()
      };
      const terms=template("atoms.antt.in").replace(/\$(\w+)/g,(_,key:string)=>{
        const term=parts[key];assert.ok(term);return term;
      });
      return {proof:[prelude,template("strings.antt.in"),terms].join("\n"),entries};
    }finally{await lease.dispose();}
  }finally{await api.close();}
}

export async function testAtoms(sources:Record<string,string>,check:Check) {
  const original=await atoms(sources);
  const src=sources[file]!;
  const edit=(a:string,b:string)=>{
    assert.equal(src.split(a).length,2,a);
    return {...sources,[file]:src.replace(a,b)};
  };
  for(const [a,b,goal] of [
    ['? x.value : lookup','? x.start : lookup',"atomBehavior"],
    ['lookup(minimum,x.name,x.start)','lookup(minimum,x.name,0)',"atomBehavior"],
    ['lookup(minimum,p.name,p.start)','lookup(minimum,"p",p.start)',"projectionExact"],
    ['expr(c.left),expr(c.right)','expr(c.right),expr(c.left)',"comparisonTrace"],
    ['expr(c.left),expr(c.right)','expr(c.left,true),expr(c.right)',"comparisonTrace"],
    ['expr(c.right),c.op','expr(c.right),"≡"',"comparisonTrace"],
    ['assumptions.join(" → ")','assumptions.join(" × ")',"goalText"],
    ['...names,...assumptions.map','...assumptions,...assumptions.map',"goalText"],
    ['"h"+i','"k"+i',"goalText"],
    ['" = omega\\n"','" = other\\n"',"goalText"],
    ['Refused|Mismatch|Error|error:','Refused|Error|error:',"diagnosticMatch"]
  ] as const){
    const changed=await atoms(edit(a,b));
    assert.notEqual(original.proof,changed.proof);
    assert.throws(()=>check(changed.proof),new RegExp("\\b"+goal+"\\b"),goal);
  }
  for(const [a,b] of [
    ["lookup(minimum,p.name,p.start)","lookup(minimum,p?.name,p.start)"],
    ["x.value : lookup","(sideEffect(),x.value) : lookup"],
    ["return proposition(","log(); return proposition("],
    ['"h"+i','"h"+(i+1)'],
    ['names.join(" ")','names.sort().join(" ")'],
    ['error:/.test(line)','error:/i.test(line)'],
    ["Refused|Mismatch|Error|error:","Ref.*|Mismatch|Error|error:"]
  ] as const)await assert.rejects(atoms(edit(a,b)),{name:"AssertionError"});
}
