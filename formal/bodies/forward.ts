// TypeScript's checker resolves every lexical reference. Caller inputs,
// captured values, closure identities and successor states are opaque.
// The lowering consumes every statement and allows no unchecked tail.
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {API} from "typescript/async";
import * as ts from "typescript/ast";
import {prelude,template,type Bundle,type Check,type Entry} from "./lower.ts";

const file="mapper/interface.ts";
const model=template("forward.antt.in");
const info:[number,string,string][]=[
  [143,"callProduct","Delegate once to chain with this expression's atom closure and product level."],
  [144,"callSum","Delegate once to chain with this expression's product closure and sum level."],
  [226,"callRequires","Pass the captured parameter set unchanged to operand, preserving the value or exception."],
  [227,"callEnsures","Pass the captured parameter set and ensures mode to expression, preserving the value or exception."],
  [148,"checkOperand","Read a precondition expression once. Return the same leaf or fail at the binary node's start, propagating earlier throws."],
  [95,"checkExpect","Call take with the expected token, propagate its exception and fail only on mismatch with the post-call position and expected token."]
];
const entries:Entry[]=info.map(([line,goal,contract])=>({
  file,line,goal,contract,
  assumes:"Stable ordinary parser records, declared child reply shapes and lexical bindings, syntax failure throws and template messages concatenate exactly."
}));

type Wrapper=ts.FunctionDeclaration|ts.ArrowFunction;
async function compile(source:string) {
  const dir=mkdtempSync(join(tmpdir(),"ts-forward-"));
  const api=new API();
  try{
    const path=join(dir,"interface.ts");
    writeFileSync(path,source);
    const snapshot=await api.createSnapshot({createPrograms:[{rootFiles:[path],compilerOptions:{noLib:true,types:[],strict:true}}]});
    const program=snapshot.operation.createdPrograms[0]!;
    const checker=snapshot.getProject(program.id)!.checker;
    assert.deepEqual(await program.getSyntacticDiagnostics(),[]);
    const root=await program.getSourceFile(path);
    assert.ok(root && root.text===source);
    const at=(node:ts.Node)=>root.getLineAndCharacterOfPosition(node.getStart(root)).line+1;
    const funcs=new Map<number,Wrapper>();
    const refs:ts.Identifier[]=[],locations:number[]=[];
    function visit(n:ts.Node) {
      if((ts.isFunctionDeclaration(n)||ts.isArrowFunction(n)) && entries.some(e=>e.line===at(n))){
        assert.ok(!funcs.has(at(n)));funcs.set(at(n),n);
      }
      n.forEachChild(visit);
    }
    visit(root);
    function ref(n:ts.Node|undefined,name:string,line:number){
      assert.ok(n && ts.isIdentifier(n) && n.text===name,"Expected reference "+name);
      refs.push(n); locations.push(line);
    }
    function str(n:ts.Node|undefined){
      assert.ok(n && ts.isStringLiteral(n),"Expected a literal string");return n.text;
    }
    function call(n:ts.Node|undefined,name:string,line:number,count:number){
      assert.ok(n && ts.isCallExpression(n) && !n.questionDotToken && !n.typeArguments && n.arguments.length===count);
      ref(n.expression,name,line);return n.arguments;
    }
    function prop(n:ts.Node|undefined,key:string){
      assert.ok(n && ts.isPropertyAccessExpression(n) && !n.questionDotToken && ts.isIdentifier(n.name) && n.name.text===key);
      return n.expression;
    }
    function fn(n:number,name:string,param:string,count:number) {
      const f=funcs.get(n);
      assert.ok(f && ts.isFunctionDeclaration(f) && f.name?.text===name && f.body && !f.typeParameters && !f.asteriskToken && !f.modifiers?.length);
      assert.equal(f.body.statements.length,count);
      assert.equal(f.parameters.length,param?1:0);
      if(param){
        const p=f.parameters[0]!;
        assert.ok(ts.isIdentifier(p.name) && p.name.text===param && !p.initializer && !p.questionToken && !p.dotDotDotToken && !p.modifiers?.length);
      }
      return f.body.statements;
    }
    function returned(n:ts.Statement|undefined){
      assert.ok(n && ts.isReturnStatement(n) && n.expression);return n.expression;
    }
    function stage(n:ts.Node|undefined){
      const value=str(n);
      assert.ok(value==="requires"||value==="ensures"||value==="body");
      return value==="requires"?"pre":value==="ensures"?"post":"body";
    }
    function chain(n:number,name:string){
      const [child,level]=call(returned(fn(n,name,"",1)[0]),"chain",133,2);
      assert.ok(child && ts.isIdentifier(child) && (child.text==="atom" || child.text==="product"));
      ref(child,child.text,child.text==="atom"?110:143);
      const kind=str(level);
      assert.ok(kind==="sum"||kind==="product");
      return "chain "+child.text+"Reader "+(kind==="sum"?"sums":"products")+" env";
    }
    function callback(n:number,kind:string) {
      const f=funcs.get(n);
      assert.ok(f && ts.isArrowFunction(f) && !f.modifiers?.length && !f.parameters.length && !f.typeParameters && !f.type);
      const outer=call(f.parent,"clause",155,2);
      assert.ok(str(outer[0])===kind && outer[1]===f);
      const inner=f.body;
      assert.ok(ts.isCallExpression(inner)&&ts.isIdentifier(inner.expression));
      if(inner.expression.text==="operand"){
        ref(call(inner,"operand",148,1)[0],"names",213);
        return "operand env";
      }
      const [arg,mode]=call(inner,"expression",107,2);
      ref(arg,"names",213);
      return "expression env "+stage(mode);
    }
    function fail(n:ts.Statement,variable:string,line:number){
      assert.ok(ts.isExpressionStatement(n));
      const [offset,message]=call(n.expression,"fail",39,2);
      ref(prop(offset,"start"),variable,line);
      return message;
    }
    function binary(n:ts.Node|undefined,op:ts.SyntaxKind) {
      assert.ok(n && ts.isBinaryExpression(n) && n.operatorToken.kind===op);
      return n;
    }
    const [init,guard,exit]=fn(148,"operand","names",3);
    assert.ok(init && ts.isVariableStatement(init) && !init.modifiers?.length &&
      (init.declarationList.flags&ts.NodeFlags.BlockScoped)===ts.NodeFlags.Const && init.declarationList.declarations.length===1);
    const local=init.declarationList.declarations[0]!;
    assert.ok(ts.isIdentifier(local.name)&&local.name.text==="expr");
    const [set,mode]=call(local.initializer,"expression",107,2);
    ref(set,"names",148);
    assert.ok(guard && ts.isIfStatement(guard) && !guard.elseStatement);
    const cond=binary(guard.expression,ts.SyntaxKind.EqualsEqualsEqualsToken);
    ref(prop(cond.left,"type"),"expr",149);
    const rejected=str(cond.right);
    assert.ok(["binary","var","num"].includes(rejected));
    assert.equal(str(fail(guard.thenStatement,"expr",149)),"Preconditions only support comparisons of parameters and u32 literals");
    ref(returned(exit),"expr",149);
    const single=fn(95,"expect","value",1)[0];
    assert.ok(single && ts.isIfStatement(single) && !single.elseStatement);
    const test=single.expression;
    const negated=ts.isPrefixUnaryExpression(test);
    if(negated)assert.equal(test.operator,ts.SyntaxKind.ExclamationToken);
    ref(call(negated?test.operand:test,"take",90,1)[0],"value",95);
    const message=binary(fail(single.thenStatement,"token",88),ts.SyntaxKind.PlusToken);
    const prefix=binary(message.left,ts.SyntaxKind.PlusToken);
    assert.equal(str(prefix.left),'Expected "');ref(prefix.right,"value",95);
    assert.equal(str(message.right),'" in the supported Rattle subset');
    const adapters=[chain(143,"product"),chain(144,"sum"),callback(226,"requires"),callback(227,"ensures")];
    const bindings=await checker.getSymbolAtLocation(refs);
    for(const [i,symbol] of bindings.entries()){
      const declaration=await symbol?.valueDeclaration?.resolve();
      assert.ok(declaration && symbol?.declarations.length===1 && at(declaration)===locations[i],"Unresolved or shadowed "+refs[i]!.text);
    }
    await snapshot.dispose();
    return {adapters,rejected,mode:stage(mode),negated};
  } finally {await api.close();rmSync(dir,{recursive:true,force:true});}
}

export async function forward(sources:Record<string,string>):Promise<Bundle>{
  const source=sources[file];
  assert.ok(source);
  const {adapters,rejected,mode,negated}=await compile(source);
  const desired=["chain atomReader products env","chain productReader sums env","operand env","expression env post"];
  const wrappers=adapters.map((invocation,i)=>{
    const goal=entries[i]!.goal;
    return "pub "+goal+" : (env : ℕ) (r : Reply) →\n"+
      "  step ("+invocation+") r (passthrough r) ≡ step ("+desired[i]+") r (forwarded r)\n"+
      goal+" env (thrown e s) = λ i. step ("+desired[i]+") (thrown e s) (propagated e)\n"+
      goal+" env (value tag obj p s) = λ i. step ("+desired[i]+") (value tag obj p s) (returned obj)";
  });
  const result=(tag:string)=>rejected===tag?"failed p literalOnly":"returned obj";
  const error="failed p (expected wanted)";
  const proof=prelude+model.replace("-- WRAPPERS",wrappers.join("\n"))
    .replace("$number",result("num")).replace("$variable",result("var")).replace("$binary",result("binary"))
    .replace("$operandMode",mode).replace("$hit",negated?"unit":error).replace("$miss",negated?error:"unit");
  return {proof,entries};
}

export async function testForward(sources:Record<string,string>,check:Check){
  const source=sources[file]!;
  const change=(before:string,after:string)=>{
    assert.equal(source.split(before).length,2);
    return forward({...sources,[file]:source.replace(before,after)});
  };
  for(const [a,b,goal] of [
    ['chain(atom, "product")','chain(atom, "sum")',"callProduct"],
    ['chain(product, "sum")','chain(atom, "sum")',"callSum"],
    ['() => operand(names)','() => expression(names,"requires")',"callRequires"],
    ['() => expression(names,"ensures")','() => expression(names,"body")',"callEnsures"],
    ['expr.type === "binary"','expr.type === "num"',"checkOperand"],
    ['if (!take(value))','if (take(value))',"checkExpect"]
  ] as const){
    const {proof}=await change(a,b);
    assert.throws(()=>check(proof),new RegExp("in ."+goal+"[^A-Za-z0-9]"));
  }
  for(const [a,b] of [
    ['() => operand(names)','() => operand(exports)'],
    ['if (!take(value))','if (!take(token.text))'],
    ['return chain(atom,','touch(); return chain(atom,'],
    ['if (!take(value))','if (!take(value)) { work(); } else'],
    ['expression(names, "requires");','expression(names, "requires"); sideEffect();'],
    ['function product()','async function product()']
  ] as const)await assert.rejects(()=>change(a,b),{name:"AssertionError"});
  await assert.rejects(()=>change('|| token.text === "ensures") {','|| token.text === "ensures") { const names=exports;'),
    /Unresolved or shadowed names/);
}
