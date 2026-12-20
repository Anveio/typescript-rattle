// TypeScript checks the lexical references used by these actions. Inputs,
// captured values, closure identities and successor states are opaque.
// The factory returns a nested function, whose execution is outside its scope.
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {API} from "typescript/async";
import * as ts from "typescript/ast";
import {prelude,template,type Bundle,type Check,type Entry} from "./lower.ts";

const file="mapper/interface.ts";
const model=template("state.antt.in");
const info:[number,string,string,string][]=[
  [43,"createScanner","Allocate the two specified sticky regexps and close over the source and a fresh zero cursor.","Normal lexical capture and fresh regexp allocation. Invoking next is a separate obligation."],
  [79,"showTree","Render the complete expression in infix order with exact spaces, parentheses, canonical numerals and argument order.","Finite valid ASTs, ordinary data fields, standard String and string concatenation, adequate stack."],
  [90,"takeTrace","Skip on mismatch, otherwise scan once in the current mode and replace lookahead only upon successful return.","Stable token data, strict string equality and scanner reply shape."],
  [98,"declareTrace","Reject invalid, reserved or duplicate names before writes. Insert a fresh name before scanning in code mode, preserving the insertion if scanning throws.","Stable ordinary token records, standard regex and Set operations with capacity available, fail throws, scanner observations."]
];
const entries:Entry[]=info.map(([line,goal,contract,assumes])=>({file,line,goal,contract,assumes}));

type Wrapper=ts.FunctionDeclaration|ts.ArrowFunction;
async function compile(source:string) {
  const dir=mkdtempSync(join(tmpdir(),"ts-state-"));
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
    function binary(n:ts.Node|undefined,op:ts.SyntaxKind) {
      assert.ok(n && ts.isBinaryExpression(n) && n.operatorToken.kind===op);
      return n;
    }
    function variable(n:ts.Statement|undefined,expected:string,flags=ts.NodeFlags.Const) {
      assert.ok(n && ts.isVariableStatement(n) && !n.modifiers?.length &&
        (n.declarationList.flags&ts.NodeFlags.BlockScoped)===flags && n.declarationList.declarations.length===1);
      const d=n.declarationList.declarations[0]!;
      assert.ok(d.initializer && !d.type && d.name.getText(root)===expected);
      return d.initializer;
    }
    function sticky(n:ts.Node){
      assert.ok(ts.isRegularExpressionLiteral(n));
      const raw=n.getText(root);
      if(raw===String.raw`/[A-Za-z_][A-Za-z_0-9]*|[0-9][0-9_]*|->|[^]/y`) return "code";
      assert.equal(raw,String.raw`/[(){}]|[^(){} \n\r\t]+/y`);
      return "contract";
    }
    const [a,b,p,closure]=fn(43,"scanner","source",4);
    const first=sticky(variable(a,"code")),second=sticky(variable(b,"contract"));
    const cursor=variable(p,"pos",ts.NodeFlags.Let);
    assert.ok(ts.isNumericLiteral(cursor)&&/^[01]$/.test(cursor.getText(root)));
    const initial=cursor.getText(root);
    const child=returned(closure);
    assert.ok(ts.isFunctionExpression(child)&&child.name?.text==="next"&&!child.modifiers?.length &&
      !child.asteriskToken&&!child.typeParameters&&child.parameters.length===1&&child.parameters[0]!.getText(root)==="inClause: boolean");
    // Verify the closure references the factory's bindings. Its body
    // executes only when called and has a separate scanner proof.
    const captures=new Map([["code",44],["contract",46],["source",43],["pos",47]]);
    const used=new Set<string>();
    function capture(n:ts.Node){
      if(ts.isIdentifier(n)&&captures.has(n.text)){
        ref(n,n.text,captures.get(n.text)!);
        used.add(n.text);
      }
      n.forEachChild(capture);
    }
    capture(child.body);
    assert.equal(used.size,captures.size);

    function condition(n:ts.Statement|undefined){
      assert.ok(n&&ts.isIfStatement(n)&&!n.elseStatement);return n;
    }
    function exprStatement(n:ts.Statement|undefined){
      assert.ok(n&&ts.isExpressionStatement(n));return n.expression;
    }
    function bit(t:boolean){return t?"yes":"no";}
    function bool(n:ts.Node|undefined){
      assert.ok(n&&(n.kind===ts.SyntaxKind.TrueKeyword||n.kind===ts.SyntaxKind.FalseKeyword));
      return bit(n.kind===ts.SyntaxKind.TrueKeyword);
    }
    function field(n:ts.Node|undefined){
      assert.ok(n&&ts.isPropertyAccessExpression(n)&&!n.questionDotToken&&ts.isIdentifier(n.name));
      ref(n.expression,"expr",79);return n.name.text;
    }
    const [v,num,out]=fn(79,"show","expr",3);
    function leaf(n:ts.Statement|undefined,tag:string){
      const c=condition(n);
      const test=binary(c.expression,ts.SyntaxKind.EqualsEqualsEqualsToken);
      assert.equal(field(test.left),"type");assert.equal(str(test.right),tag);
      return returned(c.thenStatement);
    }
    const variableName=field(leaf(v,"var"));
    assert.equal(variableName,"name");
    const convert=leaf(num,"num");
    assert.ok(ts.isCallExpression(convert)&&!convert.questionDotToken&&!convert.typeArguments&&convert.arguments.length===1&&
      ts.isIdentifier(convert.expression)&&convert.expression.text==="String");
    // This isolated program has no ambient declarations. A user-provided
    // String must never be interpreted as the built-in conversion.
    assert.ok(!(await checker.getSymbolAtLocation(convert.expression))?.valueDeclaration);
    assert.equal(field(convert.arguments[0]),"value");
    function render(n:ts.Node):string {
      if(ts.isBinaryExpression(n)){
        assert.equal(n.operatorToken.kind,ts.SyntaxKind.PlusToken);
        return "(cat "+render(n.left)+" "+render(n.right)+")";
      }
      if(ts.isStringLiteral(n)){
        assert.ok(["(",")"," "].includes(n.text));
        return n.text==="("?"opening":n.text===")"?"closing":"space";
      }
      if(ts.isCallExpression(n)){
        const which=field(call(n,"show",79,1)[0]);
        assert.ok(which==="left" || which==="right");
        return which==="left"?"(print l)":"(print r)";
      }
      assert.equal(field(n),"op");
      return "(op k)";
    }
    const concat=render(returned(out));

    function advance(n:ts.Statement|undefined){
      const update=binary(exprStatement(n),ts.SyntaxKind.EqualsToken);
      ref(update.left,"token",88);
      const mode=call(update.right,"next",86,1)[0];
      if(mode&&ts.isIdentifier(mode)){ref(mode,"inClause",87);return "mode";}
      return bool(mode);
    }
    const [guard,setToken,success]=fn(90,"take","value",3);
    const early=condition(guard);
    const cmp=early.expression;
    assert.ok(ts.isBinaryExpression(cmp)&&(cmp.operatorToken.kind===ts.SyntaxKind.ExclamationEqualsEqualsToken||
      cmp.operatorToken.kind===ts.SyntaxKind.EqualsEqualsEqualsToken));
    ref(prop(cmp.left,"text"),"token",88);
    ref(cmp.right,"value",90);
    const different=cmp.operatorToken.kind===ts.SyntaxKind.ExclamationEqualsEqualsToken;
    const skip="skipped "+bool(returned(early.thenStatement))+" old";
    const read="applyScan "+advance(setToken)+" "+bool(returned(success))+" old r";

    // Reserve the entry name and start by reference before the token write.
    const [destructure,invalid,duplicate,add,scan,done]=fn(98,"declare","seen",6);
    ref(variable(destructure,"{ text: name, start }"),"token",88);
    function method(n:ts.Node,receiver:string,line:number){
      assert.ok(ts.isCallExpression(n)&&!n.questionDotToken&&!n.typeArguments&&n.arguments.length===1&&
        ts.isPropertyAccessExpression(n.expression)&&!n.expression.questionDotToken&&ts.isIdentifier(n.expression.name));
      ref(n.arguments[0],"name",99);ref(n.expression.expression,receiver,line);
      return n.expression.name.text;
    }
    function predicate(n:ts.Node,receiver:string,line:number,kind:string){
      const negate=ts.isPrefixUnaryExpression(n);
      if(negate)assert.equal(n.operator,ts.SyntaxKind.ExclamationToken);
      assert.equal(method(negate?n.operand:n,receiver,line),kind);
      return (observation:boolean)=>negate?!observation:observation;
    }
    function failure(n:ts.Statement){
      const [at,message]=call(exprStatement(n),"fail",39,2);ref(at,"start",99);
      return message;
    }
    const bad=condition(invalid);
    const either=binary(bad.expression,ts.SyntaxKind.BarBarToken);
    const wrong=predicate(either.left,"identifier",36,"test");
    const reserved=predicate(either.right,"reserved",25,"has");
    assert.equal(str(failure(bad.thenStatement)),"Expected a non-reserved identifier");
    const dup=condition(duplicate);
    const already=predicate(dup.expression,"seen",98,"has");
    const diagnostic=binary(failure(dup.thenStatement),ts.SyntaxKind.PlusToken);
    assert.equal(str(diagnostic.left),"Duplicate declaration of ");ref(diagnostic.right,"name",99);
    const change=method(exprStatement(add),"seen",98);
    assert.ok(change==="add"||change==="delete");
    const mode=advance(scan);assert.notEqual(mode,"mode");
    const result=returned(done);
    assert.ok(ts.isObjectLiteralExpression(result)&&result.properties.length===2);
    for(const [i,field] of result.properties.entries()){
      assert.ok(ts.isShorthandPropertyAssignment(field)&&field.getText(root)===(i?"start":"name"));
      const symbol=await checker.getShorthandAssignmentValueSymbol(field);
      const decl=await symbol?.valueDeclaration?.resolve();
      assert.ok(decl&&at(decl)===99&&ts.isBindingElement(decl));
    }
    const bindings=await checker.getSymbolAtLocation(refs);
    for(const [i,symbol] of bindings.entries()){
      const declaration=await symbol?.valueDeclaration?.resolve();
      assert.ok(declaration && symbol?.declarations.length===1 && at(declaration)===locations[i],"Unresolved or shadowed "+refs[i]!.text);
    }
    await snapshot.dispose();
    const flow=[],cases=[];
    for(const valid of [false,true]) for(const forbidden of [false,true]) for(const seen of [false,true]){
      const key=[bit(valid),bit(forbidden),bit(seen),"n p"].join(" ");
      const impl=wrong(valid)||reserved(forbidden)?"invalid n p":already(seen)?"duplicate n p":
        "writeThenRead "+(change==="add"?"insert":"remove")+" "+mode+" n p r";
      flow.push("declare "+key+" r = "+impl);
      if(!valid||forbidden||seen){
        cases.push("declareTrace "+key+" r = λ i. "+(!valid||forbidden?"invalid n p":"duplicate n p"));
      } else {
        cases.push("declareTrace "+key+" (got fresh s) = λ i. succeeded insert n no fresh s n p",
          "declareTrace "+key+" (raised e s) = λ i. errored insert n no n p e s");
      }
    }
    return prelude+model.replace("$first",first).replace("$second",second).replace("$initial",initial)
      .replace("$name","variable n").replace("$literal","decimal n").replace("$concat",concat)
      .replace("$match",different?read:skip).replace("$mismatch",different?skip:read)
      .replace("-- FLOW",flow.join("\n")).replace("-- CASES",cases.join("\n"));
  } finally {await api.close();rmSync(dir,{recursive:true,force:true});}
}

export async function state(sources:Record<string,string>):Promise<Bundle>{
  const source=sources[file];assert.ok(source);
  return {proof:await compile(source),entries};
}

export async function testState(sources:Record<string,string>,check:Check){
  const source=sources[file]!;
  function change(before:string,after:string){
    assert.equal(source.split(before).length,2);
    return state({...sources,[file]:source.replace(before,after)});
  }
  for(const [before,after,goal] of [
    ["let pos = 0;","let pos = 1;","createScanner"],
    ["show(expr.left)","show(expr.right)","showTree"],
    ['+ " " + expr.op','+ "(" + expr.op',"showTree"],
    ["if (token.text !== value)","if (token.text === value)","takeTrace"],
    ["return false;","return true;","takeTrace"],
    ["if (seen.has(name))","if (!seen.has(name))","declareTrace"],
    ["seen.add(name);","seen.delete(name);","declareTrace"],
    ["!identifier.test(name) || reserved.has(name)","!identifier.test(name) || !reserved.has(name)","declareTrace"],
    ["seen.add(name);\n    token = next(false);","seen.add(name);\n    token = next(true);","declareTrace"]
  ] as const){
    const {proof}=await change(before,after);
    assert.throws(()=>check(proof),new RegExp("in ."+goal+"[^A-Za-z0-9]"));
  }
  for(const [before,after] of [
    ["let pos = 0;","let pos = 0; unknown();"],
    ["return function next(","return async function next("],
    ["function show(expr: Expr): string {","function show(expr: Expr): string { sideEffect();"],
    ["String(expr.value)","custom(expr.value)"],
    ["function show(expr: Expr): string {","const String = (x: unknown) => 'bogus'; function show(expr: Expr): string {"],
    ["if (token.text !== value)","if (token.text !== token.text)"],
    ["seen.add(name);","seen.add(token.text);"],
    ["seen.add(name);\n    token = next(false);","token = next(false);\n    seen.add(name);"]
  ] as const)await assert.rejects(()=>change(before,after),{name:"AssertionError"});
}
