// Translate complete, synchronous top-level function ASTs. Reject any effect,
// branch, binding, initializer, spread or call outside the supported grammar.
// Only selected IR constructors, natural literals and UTF-16 units enter AnTT.
import assert from "node:assert/strict";
import * as ts from "typescript/ast";
import {API} from "typescript/async";
import {prelude,template,type Bundle,type Check,type Entry} from "./lower.ts";

const prover="mapper/proof.ts",parser="mapper/interface.ts";
const names=new Map([["<","lt"],["≤","le"],["≡","eq"],["≥","ge"],[">","gt"]]);
const forbidden=new Set(["Object","Error","SyntaxError","undefined","fail"]);
const kind=ts.SyntaxKind;
function word(raw:string) {
  let out="empty";
  for(let i=raw.length-1;i>=0;i--)out="(ch "+raw.charCodeAt(i)+" "+out+")";
  return out;
}

function declaration(source:ts.SourceFile,name:string,arity:number){
  const matches=source.statements.filter(ts.isFunctionDeclaration).filter(s=>s.name?.text===name);
  const fn=matches[0];
  assert.ok(matches.length===1 && fn?.body && !fn.asteriskToken &&
    (!fn.modifiers || fn.modifiers.every(m=>m.kind===kind.ExportKeyword)),"Expected ordinary top-level function "+name);
  assert.equal(fn.parameters.length,arity,name);
  const args=fn.parameters.map(p=>{
    assert.ok(ts.isIdentifier(p.name) && !forbidden.has(p.name.text) && !p.initializer &&
      !p.dotDotDotToken && !p.modifiers && !p.questionToken,"Unexpected parameter");
    return p.name.text;
  });
  assert.equal(new Set(args).size,arity);
  return {args,body:fn.body.statements,line:source.getLineAndCharacterOfPosition(fn.getStart(source)).line+1};
}
type Fn=ReturnType<typeof declaration>;
function unwrap(node:ts.Node):ts.Node {
  while(ts.isParenthesizedExpression(node))node=node.expression;
  return node;
}
function identifier(node:ts.Node):string {
  const e=unwrap(node);
  assert.ok(ts.isIdentifier(e),"Expected identifier");
  return e.text;
}
function call(node:ts.Node,arity:number){
  const e=unwrap(node);
  assert.ok(ts.isCallExpression(e) && !e.questionDotToken && !e.typeArguments &&
    e.arguments.length===arity && e.arguments.every(a=>!ts.isSpreadElement(a)),"Unexpected call");
  return e;
}
function receiver(node:ts.Node,method:string):ts.Node {
  const e=unwrap(node);
  assert.ok(ts.isPropertyAccessExpression(e) && !e.questionDotToken && ts.isIdentifier(e.name) &&
    e.name.text===method,"Expected method "+method);
  return e.expression;
}
function literal(node:ts.Node) {
  const e=unwrap(node);
  assert.ok(ts.isStringLiteral(e),"Expected primitive string literal");
  const raw=e.getText(e.getSourceFile());
  assert.ok(raw.startsWith('"') && JSON.parse(raw)===e.text,"Unsupported string escape");
  return e.text;
}
function op(node:ts.Node) {
  const code=names.get(literal(node));
  assert.ok(code,"Unknown operator");
  return code;
}
function condition(node:ts.Node,param:string):string {
  const e=unwrap(node);
  if(ts.isCallExpression(e)){
    const c=call(e,1);
    const tests=unwrap(receiver(c.expression,"includes"));
    assert.ok(ts.isArrayLiteralExpression(tests) && identifier(c.arguments[0]!)===param);
    return tests.elements.reduceRight<string>((rest,n)=>"(either (is "+op(n)+") "+rest+")","never");
  }
  assert.ok(ts.isBinaryExpression(e) && (e.operatorToken.kind===kind.EqualsEqualsEqualsToken ||
    e.operatorToken.kind===kind.ExclamationEqualsEqualsToken),"Unsupported condition");
  assert.equal(identifier(e.left),param);
  const test="(is "+op(e.right)+")";
  return e.operatorToken.kind===kind.EqualsEqualsEqualsToken?test:"(negate "+test+")";
}
function integer(node:ts.Node,position?:string,operator?:string):string {
  const e=unwrap(node);
  if(ts.isIdentifier(e) && e.text===position)return "offset";
  if(ts.isConditionalExpression(e) && operator){
    return "(conditional "+condition(e.condition,operator)+" "+integer(e.whenTrue,position,operator)+" "+
      integer(e.whenFalse,position,operator)+")";
  }
  assert.ok(ts.isNumericLiteral(e),"Expected a literal integer");
  const raw=e.getText(e.getSourceFile());
  assert.match(raw,/^(?:0|[1-9][0-9]{0,9})$/);
  return "(int "+raw+")";
}

// Failure messages and table keys use one string argument. Proposition
// returns additionally have the second argument and the operator token.
function text(node:ts.Node,[a,b,operator]:readonly string[]):string {
  const e=unwrap(node);
  if(ts.isBinaryExpression(e)){
    assert.equal(e.operatorToken.kind,kind.PlusToken,"Expected concatenation");
    const arg=(x:ts.Node)=>text(x,operator?[a!,b!,operator]:[a!]);
    return "("+(operator?"concat":"plus")+" "+arg(e.left)+" "+arg(e.right)+")";
  }
  if(ts.isIdentifier(e)&&e.text===operator)return "inputOp";
  const part=ts.isStringLiteral(e)?"(literal "+word(literal(e))+")":
    ts.isIdentifier(e)&&e.text===a?"payload":ts.isIdentifier(e)&&e.text===b?"ordinal":undefined;
  assert.ok(part,"Unbound text expression");
  return operator?"(text "+part+")":part;
}

function failure({args,body}:Fn) {
  const stmt=body[0];
  assert.ok(body.length===1 && stmt && ts.isThrowStatement(stmt),"Expected a single throw");
  const assign=call(stmt.expression,2);
  assert.equal(identifier(receiver(assign.expression,"assign")),"Object");
  const ctor=unwrap(assign.arguments[0]!);
  assert.ok(ts.isNewExpression(ctor) && !ctor.typeArguments && ctor.arguments?.length===1);
  const constructor=identifier(ctor.expression);
  assert.ok(constructor==="Error"||constructor==="SyntaxError");
  const error=constructor==="Error"?"error":"syntaxError";
  const msg=text(ctor.arguments[0]!,[args[1]!]);
  const fields=unwrap(assign.arguments[1]!);
  assert.ok(ts.isObjectLiteralExpression(fields) && fields.properties.length===1);
  const field=fields.properties[0]!;
  assert.ok(ts.isPropertyAssignment(field) || ts.isShorthandPropertyAssignment(field));
  assert.equal(identifier(field.name),"start");
  if(ts.isShorthandPropertyAssignment(field))assert.ok(!field.objectAssignmentInitializer);
  const pos=integer(ts.isPropertyAssignment(field)?field.initializer:field.name,args[0]);
  return "(construct "+error+" "+msg+" "+pos+")";
}

function lookup({args,body}:Fn) {
  const [declaration,guard,ret]=body;
  assert.ok(body.length===3 && declaration && ts.isVariableStatement(declaration) && !declaration.modifiers);
  const list=declaration.declarationList;
  assert.ok((list.flags&ts.NodeFlags.BlockScoped)===ts.NodeFlags.Const && list.declarations.length===1);
  const local=list.declarations[0]!;
  assert.ok(ts.isIdentifier(local.name) && !forbidden.has(local.name.text) && !args.includes(local.name.text)
    && local.initializer && !local.exclamationToken);
  const read=call(local.initializer,1);
  assert.equal(identifier(receiver(read.expression,"get")),args[0]);
  const key=text(read.arguments[0]!,[args[1]!]);
  assert.ok(guard && ts.isIfStatement(guard) && !guard.elseStatement && ts.isExpressionStatement(guard.thenStatement));
  const test=unwrap(guard.expression);
  assert.ok(ts.isBinaryExpression(test) && identifier(test.left)===local.name.text && identifier(test.right)==="undefined");
  const token=test.operatorToken.kind;
  assert.ok(token===kind.EqualsEqualsEqualsToken || token===kind.ExclamationEqualsEqualsToken);
  const fail=call(guard.thenStatement.expression,2);
  assert.equal(identifier(fail.expression),"fail");
  const pos=integer(fail.arguments[0]!,args[2]);
  const message=text(fail.arguments[1]!,[args[1]!]);
  assert.ok(ret && ts.isReturnStatement(ret) && ret.expression && identifier(ret.expression)===local.name.text);
  return "(readThen "+key+" "+(token===kind.EqualsEqualsEqualsToken?"yes":"no")+" "+pos+" "+message+")";
}

// Sequence lowering preserves both continuation and order. A callback
// exception terminates this continuation in the trace interpreter.
function bounds({args,body}:Fn) {
  const side=(n:ts.Node)=>{
    const name=identifier(n);
    assert.ok(name===args[0]||name===args[1],"Not an endpoint");
    return name===args[0]?"first":"second";
  };
  function step(stmt:ts.Statement,rest:string):string{
    if(ts.isIfStatement(stmt)){
      const when=condition(stmt.expression,args[2]!);
      const yes=step(stmt.thenStatement,rest);
      const no=stmt.elseStatement?step(stmt.elseStatement,rest):rest;
      return "(when "+when+" "+yes+" "+no+")";
    }
    if(ts.isBlock(stmt))return stmt.statements.reduceRight((tail,s)=>step(s,tail),rest);
    assert.ok(ts.isExpressionStatement(stmt),"Unsupported action");
    const c=call(stmt.expression,3);
    assert.equal(identifier(c.expression),args[3]);
    const gap=integer(c.arguments[2]!,undefined,args[2]);
    return "(send "+side(c.arguments[0]!)+" "+side(c.arguments[1]!)+" "+gap+" "+rest+")";
  }
  return body.reduceRight<string>((rest,s)=>step(s,rest),"stop");
}
function proposition({args,body}:Fn) {
  function result(stmt:ts.Statement) {
    assert.ok(ts.isReturnStatement(stmt) && stmt.expression,"Expected a direct return");
    return text(stmt.expression,args);
  }
  const last=body.at(-1);
  assert.ok(last);
  let ir=result(last);
  for(let i=body.length-2;i>=0;i--){
    const stmt=body[i]!;
    assert.ok(ts.isIfStatement(stmt) && !stmt.elseStatement,"Expected an if-return chain");
    ir="(decide "+condition(stmt.expression,args[2]!)+" "+result(stmt.thenStatement)+" "+ir+")";
  }
  return ir;
}

const specs=[
  [parser,"fail",2,"syntax",failure,"syntaxFailure",
   "Throw a new SyntaxError containing exactly the supplied message and source offset.",
   "Natural source offsets, standard SyntaxError and Object.assign. Error observations omit stack formatting."],
  [prover,"fail",2,"proof",failure,"proverFailure",
   "Throw a new Error containing exactly the supplied message and source offset.",
   "Natural source offsets, standard Error and Object.assign. Error observations omit stack formatting."],
  [prover,"lookup",3,"lookup",lookup,"lookupBehavior",
   "Read the requested key once. Missing and stored undefined raise the exact diagnostic. All other values and thrown exceptions propagate unchanged.",
   "Natural source offsets, ordinary map.get with stable method access, primitive strings, the verified module-local fail and standard builtins."],
  [prover,"lowerBounds",4,"actions",bounds,"boundTrace",
   "Preserve callback order and arguments, state transitions and thrown exceptions for every comparison.",
   "Typed operator, standard primitive string equality and includes, a synchronous callback whose normally returning or throwing actions are modeled as state transitions."],
  [prover,"proposition",3,"render",proposition,"propositionText",
   "Print the exact normalized relation and spacing for every pair of UTF-16 strings and all five operators.",
   "Primitive strings, typed operator and sufficient memory for ordinary concatenation."]
] as const;

export async function operators(sources:Record<string,string>):Promise<Bundle>{
  const api=new API();
  const entries:Entry[]=[];
  const ir=new Map<string,string>([["message",word("Unknown proof variable ")]]);
  try {
    for(const file of [parser,prover]){
      const source=sources[file];assert.ok(source);
      const result=await api.transpileModule(source,{fileName:file,reportDiagnostics:true});
      assert.deepEqual(result.diagnostics??[],[],"TypeScript syntax errors");
      const lease=await api.createSourceFile(file,source);
      try {
        for(const [path,name,arity,key,compile,goal,contract,assumes] of specs){
          if(path!==file)continue;
          const fn=declaration(lease.sourceFile,name,arity);
          ir.set(key,compile(fn));
          entries.push({file,line:fn.line,goal,contract,assumes});
        }
      } finally {await lease.dispose();}
    }
  } finally {await api.close();}
  const code=template("operators.antt.in").replace(/\$(\w+)/g,(_,key:string)=>{
    const value=ir.get(key);
    assert.ok(value,"Missing IR fragment "+key);
    return value;
  });
  return {proof:[prelude,template("strings.antt.in"),code].join("\n"),entries};
}

export async function testOperators(sources:Record<string,string>,check:Check){
  const original=await operators(sources);
  const change=(file:string,from:string,into:string)=>{
    const src=sources[file]!;
    assert.equal(src.split(from).length,2,from);
    return {...sources,[file]:src.replace(from,into)};
  };
  const first='if (["<","≤","≡"].includes(op)) bound(a,b,op === "<" ? 1 : 0);';
  const second='if ([">","≥","≡"].includes(op)) bound(b,a,op === ">" ? 1 : 0);';
  for(const [file,before,after,goal] of [
    [parser,"new SyntaxError(message)","new Error(message)","syntaxFailure"],
    [parser,"new SyntaxError(message)","new SyntaxError(message + message)","syntaxFailure"],
    [prover,"new Error(message), {start}","new Error(message), {start:0}","proverFailure"],
    [prover,"table.get(name)",'table.get("other")',"lookupBehavior"],
    [prover,"value === undefined","value !== undefined","lookupBehavior"],
    [prover,"Unknown proof variable ","Unknown variable ","lookupBehavior"],
    [prover,first+"\n  "+second,second+"\n  "+first,"boundTrace"],
    [prover,first,first.replace(',"≡"',''),"boundTrace"],
    [prover,second,second.replace("b,a,","a,b,"),"boundTrace"],
    [prover,first,first.replace("? 1 : 0","? 0 : 1"),"boundTrace"],
    [prover,first,first+" bound(a,b,0);","boundTrace"],
    [prover,'b + " < " + a','a + " < " + b',"propositionText"],
    [prover,'return b + " ≤ " + a','return b + " < " + a',"propositionText"],
    [prover,'a + " " + op + " " + b','a + op + " " + b',"propositionText"]
  ] as const){
    const mutant=await operators(change(file,before,after));
    assert.notEqual(mutant.proof,original.proof);
    assert.throws(()=>check(mutant.proof),new RegExp("\\b"+goal+"\\b"),before);
  }

  // Explicit property bindings and redundant parentheses preserve the IR.
  const variant=change(prover,"table.get(name)","table.get((name))");
  variant[prover]=variant[prover]!.replace("new Error(message), {start}","new Error((message)), {start:start}");
  assert.equal((await operators(variant)).proof,original.proof);

  for(const [before,after] of [
    ["new Error(message), {start}","new Error(message), {start, extra:1}"],
    ["new Error(message)","new Error((mutate(),message))"],
    ["table.get(name)","table?.get(name)"],
    ["table.get(name)","table.get(name,mutate())"],
    ["table.get(name)","table.get(globalName)"],
    ["const value = table.get(name);","const value = table.get(name); mutate();"],
    ["return value;","return (mutate(),value);"],
    ["function lowerBounds","async function lowerBounds"],
    [first,"mutate(); "+first],
    [first,first.replace("bound(","bound?.(")],
    [first,first.replace("op ===","mutate() ===")],
    ['b + " < " + a','other + " < " + a'],
    ['a + " " + op + " " + b','a + op.valueOf() + b']
  ] as const){
    await assert.rejects(operators(change(prover,before,after)),{name:"AssertionError"},before);
  }
}
