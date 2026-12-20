// Translate a complete recursive function from TypeScript AST nodes.
// Calls on proper child trees become structural recursion. Bind/selection
// represent exception sequencing; there is no catch in the accepted syntax.
import assert from "node:assert/strict";
import {API} from "typescript/async";
import * as ts from "typescript/ast";
import {prelude,template,type Bundle,type Check} from "./lower.ts";

const file="mapper/runtime.ts";
const text=(n:ts.Node)=>n.getText(n.getSourceFile());

function choose(n:ts.Node,choices:Record<string,string>) {
  const name=text(n);
  assert.ok(Object.hasOwn(choices,name),"Unsupported evaluator operand "+name);
  return choices[name]!;
}
function call(node:ts.Node,name:string,...tail:string[]) {
  assert.ok(ts.isCallExpression(node)&&text(node.expression)===name&&!node.questionDotToken&&!node.typeArguments,
    "Unsupported evaluator call");
  assert.deepEqual(node.arguments.slice(1).map(text),tail,"Unexpected arguments to "+name);
  assert.ok(node.arguments[0],"Missing first argument");
  return node.arguments[0];
}
function variable(node:ts.Statement,name:string) {
  assert.ok(ts.isVariableStatement(node)&&!node.modifiers
    && node.declarationList.flags===ts.NodeFlags.Const&&node.declarationList.declarations.length===1);
  const d=node.declarationList.declarations[0]!;
  assert.ok(ts.isIdentifier(d.name)&&d.name.text===name&&d.initializer);
  return d.initializer;
}
function returned(node:ts.Statement) {
  assert.ok(ts.isReturnStatement(node)&&node.expression);
  return node.expression;
}
function variant(stmt:ts.Statement,tag:string) {
  assert.ok(ts.isIfStatement(stmt)&&!stmt.elseStatement);
  const test=stmt.expression;
  assert.ok(ts.isBinaryExpression(test)&&test.operatorToken.kind===ts.SyntaxKind.EqualsEqualsEqualsToken
    && text(test.left)==="expr.type"&&ts.isStringLiteral(test.right)&&test.right.text===tag,"Malformed variant dispatch");
  return stmt.thenStatement;
}

function lookup(stmt:ts.Statement) {
  const body=variant(stmt,"var");
  assert.ok(ts.isBlock(body)&&body.statements.length===3);
  assert.equal(text(call(variable(body.statements[0]!,"entry"),"env.get")),"expr.name");
  const guard=body.statements[1]!;
  assert.ok(ts.isIfStatement(guard)&&!guard.elseStatement);
  assert.equal(text(guard.expression),"entry === undefined");
  const action=guard.thenStatement;
  let absent:string;
  if(ts.isThrowStatement(action)){
    const e=action.expression;
    assert.ok(ts.isNewExpression(e)&&text(e.expression)==="ReferenceError"&&!e.typeArguments&&e.arguments?.length===1);
    const msg=e.arguments[0]!;
    assert.ok(ts.isBinaryExpression(msg)&&msg.operatorToken.kind===ts.SyntaxKind.PlusToken
      && ts.isStringLiteral(msg.left)&&msg.left.text==="Unknown variable "&&text(msg.right)==="expr.name");
    absent="missing k";
  } else absent=choose(returned(action),{"0n":"number 0"});
  return {absent,present:choose(returned(body.statements[2]!),{entry:"number v","0n":"number 0"})};
}
function condition(stmt:ts.Statement) {
  const body=variant(stmt,"if");
  assert.ok(ts.isBlock(body)&&body.statements.length===2);
  const branch=variable(body.statements[0]!,"branch");
  assert.ok(ts.isConditionalExpression(branch),"Expected lazy conditional");
  assert.equal(text(call(branch.condition,"holds","env","checked")),"expr.condition");
  assert.equal(text(call(returned(body.statements[1]!),"value","env","checked")),"branch");
  const choices={"expr.yes":"l","expr.no":"r"};
  return {yes:choose(branch.whenTrue,choices),no:choose(branch.whenFalse,choices)};
}

function assignment(stmt:ts.Statement) {
  assert.ok(ts.isExpressionStatement(stmt));
  const e=stmt.expression;
  assert.ok(ts.isBinaryExpression(e)&&text(e.left)==="result"&&e.operatorToken.kind===ts.SyntaxKind.EqualsToken);
  return e.right;
}
function failWhen(stmt:ts.Statement,left:string,right:string) {
  assert.ok(ts.isIfStatement(stmt)&&!stmt.elseStatement&&ts.isThrowStatement(stmt.thenStatement));
  const error=stmt.thenStatement.expression;
  assert.ok(ts.isNewExpression(error)&&!error.typeArguments&&text(error.expression)==="RangeError"
    && error.arguments?.length===1&&text(error.arguments[0]!)==='"u32 arithmetic out of range"');
  const and=stmt.expression;
  assert.ok(ts.isBinaryExpression(and)&&and.operatorToken.kind===ts.SyntaxKind.AmpersandAmpersandToken&&text(and.left)==="checked");
  const test=and.right;
  assert.ok(ts.isBinaryExpression(test)&&text(test.left)===left&&text(test.right)===right);
  return test.operatorToken;
}
function operators(stmt:ts.Statement) {
  assert.ok(ts.isSwitchStatement(stmt)&&text(stmt.expression)==="expr.op"&&stmt.caseBlock.clauses.length===4);
  const cases=new Map<string,readonly ts.Statement[]>();
  for(const branch of stmt.caseBlock.clauses) {
    if(ts.isDefaultClause(branch)) {
      assert.ok(branch.statements.length===1&&text(branch.statements[0]!)==='throw new Error("Unsupported integer operation");');
      continue;
    }
    assert.ok(ts.isStringLiteral(branch.expression));
    const label=branch.expression.text;
    const last=branch.statements.at(-1);
    assert.ok(["+","-","*"].includes(label)&&!cases.has(label)&&last&&ts.isBreakStatement(last)&&!last.label);
    cases.set(label,branch.statements.slice(0,-1));
  }
  assert.equal(cases.size,3);
  function binary(key:string) {
    const stmts=cases.get(key)!;
    assert.equal(stmts.length,1);
    const e=assignment(stmts[0]!);
    assert.ok(ts.isBinaryExpression(e),"Expected arithmetic expression");
    const vars={a:"a",b:"b"};
    return choose(e.left,vars)+" "+choose(e.operatorToken,{"+":"+","*":"*"})+" "+choose(e.right,vars);
  }
  const diff=cases.get("-")!;
  assert.equal(diff.length,2);
  const under=choose(failWhen(diff[0]!,"a","b"),{"<":"lt a b","<=":"lt a (suc b)",">":"lt b a"});
  const sub=assignment(diff[1]!);
  assert.ok(ts.isConditionalExpression(sub)&&text(sub.condition)==="a < b"&&text(sub.whenFalse)==="a - b",
    "Only guarded natural subtraction is supported");
  const zero=choose(sub.whenTrue,{"0n":"0","1n":"1"});
  return {sum:binary("+"),product:binary("*"),under,zero};
}

function extract(source:ts.SourceFile) {
  const functions=source.statements.filter(ts.isFunctionDeclaration).filter(n=>n.name?.text==="value");
  assert.equal(functions.length,1);
  const fn=functions[0]!;
  assert.equal(source.getLineAndCharacterOfPosition(fn.getStart(source)).line,10);
  assert.ok(!fn.modifiers&&!fn.typeParameters&&!fn.asteriskToken&&fn.body);
  assert.deepEqual(fn.parameters.map(p=>{
    assert.ok(ts.isIdentifier(p.name)&&!p.modifiers&&!p.questionToken&&!p.dotDotDotToken&&!p.initializer);
    return p.name.text;
  }),["expr","env","checked"]);
  const nodes=fn.body.statements;
  assert.equal(nodes.length,9);
  const literal=choose(call(returned(variant(nodes[0]!,"num")),"BigInt"),{"expr.value":"n","0":"0"});
  const child=(stmt:ts.Statement,name:string)=>choose(call(variable(stmt,name),"value","env","checked"),
    {"expr.left":"l","expr.right":"r"});
  const first=child(nodes[3]!,"a"),second=child(nodes[4]!,"b");
  assert.equal(text(nodes[5]!),"let result: bigint;");
  const ops=operators(nodes[6]!);
  const limit=failWhen(nodes[7]!,"result","MAX");
  assert.equal(text(returned(nodes[8]!)),"result");
  // Resolve the unique global constant, rejecting other declarations.
  let max:bigint|undefined;
  function walk(n:ts.Node) {
    if(ts.isIdentifier(n)&&n.text==="MAX") {
      const d=n.parent;
      if(ts.isVariableDeclaration(d)&&d.name===n) {
        assert.ok(max===undefined&&d.initializer&&ts.isBigIntLiteral(d.initializer)&&
          ts.isVariableDeclarationList(d.parent)&&d.parent.flags===ts.NodeFlags.Const&&
          ts.isVariableStatement(d.parent.parent)&&d.parent.parent.parent===source);
        const raw=text(d.initializer);
        assert.match(raw,/^(0|[1-9][0-9]{0,9})n$/);
        max=BigInt(raw.slice(0,-1));
      } else assert.ok(ts.isBinaryExpression(d)&&d.operatorToken===limit&&d.right===n,"Unexpected MAX binding");
    }
    n.forEachChild(walk);
  }
  walk(source);
  assert.ok(max!==undefined);
  // On naturals, result > MAX rejects exactly the complement of result < MAX + 1.
  const ceiling=choose(limit,{">":String(max+1n),">=":String(max)});
  return {...lookup(nodes[1]!),...condition(nodes[2]!),...ops,literal,first,second,ceiling};
}

export async function evaluate(sources:Record<string,string>):Promise<Bundle>{
  const src=sources[file];assert.ok(src);
  const api=new API();
  try {
    const result=await api.transpileModule(src,{fileName:file,reportDiagnostics:true});
    assert.deepEqual(result.diagnostics??[],[]);
    const lease=await api.createSourceFile(file,src);
    try {
      const terms:Record<string,string>=extract(lease.sourceFile);
      const proof=prelude.replace("◌-◌","◌-◌, ◌*◌")+template("evaluate.antt.in").replace(/\$(\w+)/g,(_,key:string)=>{
        assert.ok(Object.hasOwn(terms,key));return terms[key]!;
      });
      return {proof,entries:[{file,line:11,goal:"evaluatorAgreement",
        contract:"The recursive evaluator returns the mathematical value or the specified first failure. It propagates missing names, selects only the indicated branch, checks each body operation for u32 overflow and underflow, and saturates natural subtraction in contracts.",
        assumes:"Finite parser trees, stable natural-valued map, exact BigInt and primitive conversions. Each holds call is represented by its observed outcome in the same environment. Errors are distinguished by kind and missing key. Host resource exhaustion is excluded."}]};
    } finally {await lease.dispose();}
  } finally {await api.close();}
}

export async function testEvaluate(sources:Record<string,string>,check:Check) {
  const src=sources[file]!;
  for(const [before,after,goal] of [
    ["BigInt(expr.value)","BigInt(0)","evaluatorAgreement"],
    ['throw new ReferenceError("Unknown variable " + expr.name);',"return 0n;","exactRead"],
    ["return entry;","return 0n;","exactRead"],
    ["expr.yes : expr.no","expr.no : expr.yes","lazyChoice"],
    ["value(expr.left","value(expr.right","evaluatorAgreement"],
    ["a + b;","a * b;","actSound"],
    ["a * b;","a + b;","actSound"],
    ["checked && a < b","checked && a <= b","actSound"],
    ["a < b ? 0n","a < b ? 1n","clipSound"],
    ["result > MAX","result >= MAX","actSound"],
    ["4294967295n","4294967296n","actSound"]
  ] as const){
    assert.equal(src.split(before).length,2);
    const {proof}=await evaluate({...sources,[file]:src.replace(before,after)});
    assert.throws(()=>check(proof),new RegExp("\\b"+goal+"\\b"));
  }
  await assert.rejects(evaluate({...sources,[file]:src.replace("a - b;","b - a;")}),/guarded natural/);
  await assert.rejects(evaluate({...sources,[file]:src.replace("value(expr.left, env, checked)","value(expr.left, env, false)")}),/Unexpected arguments/);
}
