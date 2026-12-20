// AST-to-AnTT translation for complete decisions in the runtime. Reject
// effects, unexpected operands and unhandled statements at the boundary.
import assert from "node:assert/strict";
import {API} from "typescript/async";
import * as ts from "typescript/ast";
import {template,prelude,type Check,type Bundle} from "./lower.ts";

const file="mapper/runtime.ts";
const host="Primitive JS numbers, unmodified Number.isInteger and total numeric comparisons.";
const valuation="Parsed comparisons over successfully evaluated BigInt operands. value throws propagate before dispatch.";
const stable="Finite dense arrays of stable parsed clauses. Pure contract-mode comparisons, standard iteration, some and RangeError.";
const bool=(yes:boolean)=>yes?"0 ≤ 0":"0 < 0";
const classes=["whole","below","between","belowFraction","nan","inf","minusInf"];
const ops=["lt","le","gt","ge","eq"];
const labels=["<","≤",">","≥","≡"];
const text=(node:ts.Node)=>node.getText(node.getSourceFile());

function relation(x:string,op:string,y:string){
  switch(op) {
    case "<":return x+" < "+y;
    case ">":return y+" < "+x;
    case "<=":return x+" ≤ "+y;
    case ">=":return y+" ≤ "+x;
    case "===":return x+" ≡ "+y;
    default:throw Error("Unsupported comparison "+op);
  }
}

function parameters(node:ts.ArrowFunction|ts.FunctionDeclaration,names:string[]) {
  assert.ok(!node.modifiers && !node.typeParameters && !node.asteriskToken,"Unsupported function modifiers");
  assert.deepEqual(node.parameters.map(p=>{
    assert.ok(ts.isIdentifier(p.name)&&!p.dotDotDotToken&&!p.questionToken&&!p.initializer&&!p.modifiers);
    return p.name.text;
  }),names);
}
function call(node:ts.Node,name:string,count:number) {
  assert.ok(ts.isCallExpression(node)&&!node.questionDotToken&&!node.typeArguments&&
    node.arguments.length===count&&text(node.expression)===name,"Expected call to "+name);
  return [...node.arguments];
}

// Generate the truth condition for each IEEE class. For comparison to
// a nonnegative integer k, n < x < n+1 gives x ≤ k iff n < k.
function numeric(e:ts.Node,kind:string):string[] {
  if(ts.isParenthesizedExpression(e)) return numeric(e.expression,kind);
  if(ts.isCallExpression(e)){
    const [n]=call(e,"Number.isInteger",1);
    assert.equal(text(n!),"n");
    return [bool(kind==="whole"||kind==="below")];
  }
  if(e.kind===ts.SyntaxKind.TrueKeyword) return [bool(true)];
  assert.ok(ts.isBinaryExpression(e),"Unsupported numeric test");
  if(e.operatorToken.kind===ts.SyntaxKind.AmpersandAmpersandToken)
    return [...numeric(e.left,kind),...numeric(e.right,kind)];
  const op=text(e.operatorToken),k=text(e.right);
  assert.ok(ts.isIdentifier(e.left)&&e.left.text==="n"&&ts.isNumericLiteral(e.right)
    && /^(0|[1-9][0-9]{0,9})$/.test(k) && ["<","<=",">",">="].includes(op),"Unsupported range comparison");
  const less=op[0]==="<";
  switch(kind){
    case "whole":return [relation("n",op,k)];
    case "between":return [less?"n < "+k:k+" ≤ n"];
    case "nan":return [bool(false)];
    case "inf":return [bool(!less)];
    case "below":case "belowFraction":case "minusInf":return [bool(less)];
    default:throw Error("Unknown number class");
  }
}
function input(node:ts.ArrowFunction) {
  parameters(node,["n"]);
  assert.ok(call(node.parent,"args.every",1)[0]===node);
  const defs=["abbrev Pass : Number → Type 0"];
  const forward=["inputSound : (x : Number) → Pass x → Allowed x"];
  const backward=["inputComplete : (x : Number) → Allowed x → Pass x"];
  for(const [j,kind] of classes.entries()) {
    const value=j<4?"("+kind+" n)":kind;
    const tests=numeric(node.body,kind);
    assert.ok(tests.length>=2);
    defs.push("Pass "+value+" = "+tests.map(t=>"("+t+")").join(" × "));
    forward.push("inputSound "+value+" ("+tests.map((_,i)=>"h"+i).join(",")+") = omega");
    backward.push("inputComplete "+value+" h = omega");
  }
  return [...defs,...forward,...backward,
    "pub numberAgreement : (x : Number) → (Pass x → Allowed x) × (Allowed x → Pass x)",
    "numberAgreement x = (inputSound x, inputComplete x)"].join("\n");
}

function throwArgs(node:ts.Statement,name:string) {
  assert.ok(ts.isThrowStatement(node)&&ts.isNewExpression(node.expression)&&
    text(node.expression.expression)===name&&node.expression.arguments?.length===1,"Expected throw new "+name);
  return node.expression.arguments[0]!;
}

function comparison(node:ts.FunctionDeclaration) {
  parameters(node,["clause","env","checked"]);
  assert.ok(node.name?.text==="holds" && node.body?.statements.length===3);
  const operands=new Map<string,string>();
  for(const [j,stmt] of node.body.statements.slice(0,2).entries()){
    assert.ok(ts.isVariableStatement(stmt)&&!stmt.modifiers&&stmt.declarationList.flags===ts.NodeFlags.Const&&
      stmt.declarationList.declarations.length===1);
    const decl=stmt.declarationList.declarations[0]!;
    assert.ok(decl.initializer&&ts.isIdentifier(decl.name)&&decl.name.text===["a","b"][j]);
    const [arg,env,mode]=call(decl.initializer,"value",3).map(text);
    assert.equal(env,"env");assert.equal(mode,"checked");
    assert.ok(arg==="clause.left"||arg==="clause.right");
    operands.set(decl.name.text,arg==="clause.left"?"x":"y");
  }
  const dispatch=node.body.statements[2]!;
  assert.ok(ts.isSwitchStatement(dispatch)&&text(dispatch.expression)==="clause.op"&&dispatch.caseBlock.clauses.length===6);
  const cases=new Map<string,string>();
  for(const branch of dispatch.caseBlock.clauses){
    assert.equal(branch.statements.length,1);
    const stmt=branch.statements[0]!;
    if(ts.isDefaultClause(branch)){
      assert.equal(text(throwArgs(stmt,"Error")),'"Unsupported comparison"');
      continue;
    }
    assert.ok(ts.isStringLiteral(branch.expression));
    const key=ops[labels.indexOf(branch.expression.text)];
    assert.ok(key&&!cases.has(key));
    assert.ok(ts.isReturnStatement(stmt)&&stmt.expression&&ts.isBinaryExpression(stmt.expression));
    const {left,right,operatorToken}=stmt.expression;
    const x=operands.get(text(left)),y=operands.get(text(right));
    assert.ok(x&&y,"Unmodeled operands");
    cases.set(key,relation(x,text(operatorToken),y));
  }
  assert.equal(cases.size,5);
  return ["abbrev Decision : Op → ℕ → ℕ → Type 0",
    ...ops.map(op=>"Decision "+op+" x y = "+cases.get(op)),
    "pub comparisonAgreement : (op : Op) (x y : ℕ) → (Decision op x y → Intended op x y) × (Intended op x y → Decision op x y)",
    ...ops.map(op=>"comparisonAgreement "+op+" x y = (λ p. omega, λ p. omega)")].join("\n");
}

function decision(e:ts.Node,arg:string):string {
  if(ts.isPrefixUnaryExpression(e)){
    assert.equal(e.operator,ts.SyntaxKind.ExclamationToken);
    return "opposite ("+decision(e.operand,arg)+")";
  }
  assert.deepEqual(call(e,"holds",3).map(text),[arg,"env","false"]);
  return "b";
}

function messageParts(node:ts.Node):ts.Node[]{
  if(!ts.isBinaryExpression(node))return [node];
  assert.equal(node.operatorToken.kind,ts.SyntaxKind.PlusToken);
  return [...messageParts(node.left),...messageParts(node.right)];
}
function word(node:ts.Node) {
  assert.ok(ts.isStringLiteral(node)&&JSON.parse(text(node))===node.text);
  return node.text.split("").reduceRight((s,c)=>"(ch "+c.charCodeAt(0)+" "+s+")","end");
}
function enforce(node:ts.FunctionDeclaration,guard:ts.ArrowFunction) {
  parameters(node,["clauses","env","kind"]);
  parameters(guard,["guard"]);
  assert.ok(node.name?.text==="enforce"&&node.body?.statements.length===1);
  const body=node.body.statements[0]!;
  assert.ok(ts.isForOfStatement(body)&&!body.awaitModifier&&text(body.initializer)==="const clause"&&text(body.expression)==="clauses"&&
    ts.isBlock(body.statement)&&body.statement.statements.length===2);
  const [skip,fail]=body.statement.statements;
  assert.ok(skip&&ts.isIfStatement(skip)&&!skip.elseStatement&&ts.isContinueStatement(skip.thenStatement)&&!skip.thenStatement.label);
  assert.ok(call(skip.expression,"clause.when.some",1)[0]===guard);
  assert.ok(fail&&ts.isIfStatement(fail)&&!fail.elseStatement);
  const parts=messageParts(throwArgs(fail.thenStatement,"RangeError"));
  assert.equal(parts.length,4);
  const symbol=(n:ts.Node)=>{
    const s=text(n);assert.ok(s==="kind"||s==="clause.text");
    return s==="kind"?"k":"t";
  };
  return {guard:decision(guard.body,"guard"),throw:decision(fail.expression,"clause"),
    a:symbol(parts[0]!),open:word(parts[1]!),z:symbol(parts[2]!),close:word(parts[3]!)};
}

export async function predicates(sources:Record<string,string>):Promise<Bundle> {
  const source=sources[file];assert.ok(source);
  const api=new API();
  try{
    const result=await api.transpileModule(source,{fileName:file,reportDiagnostics:true});
    assert.deepEqual(result.diagnostics??[],[]);
    const lease=await api.createSourceFile(file,source);
    try {
      const src=lease.sourceFile;
      const nodes=new Map<number,ts.Node>();
      function walk(node:ts.Node) {
        if(ts.isArrowFunction(node)||ts.isFunctionDeclaration(node)) {
          const line=src.getLineAndCharacterOfPosition(node.getStart(src)).line+1;
          assert.ok(!nodes.has(line),"Ambiguous predicate site");
          nodes.set(line,node);
        }
        node.forEachChild(walk);
      }
      walk(src);
      const cmp=nodes.get(38),loop=nodes.get(51),guard=nodes.get(53),valid=nodes.get(67);
      assert.ok(cmp&&ts.isFunctionDeclaration(cmp)&&loop&&ts.isFunctionDeclaration(loop)&&
        guard&&ts.isArrowFunction(guard)&&valid&&ts.isArrowFunction(valid));
      const subs:Record<string,string>=enforce(loop,guard);
      const proof=prelude+template("predicates.antt.in")
        .replace("-- INPUT",input(valid)).replace("-- SWITCH",comparison(cmp))
        .replace(/\$(\w+)/g,(_,key:string)=>{assert.ok(Object.hasOwn(subs,key));return subs[key]!;});
      return {proof,entries:[
        {file,line:38,goal:"comparisonAgreement",contract:"The five cases compare the evaluated operands exactly as their respective relations require.",assumes:valuation},
        {file,line:51,goal:"enforceAgreement",contract:"In clause order, enforce throws the first failed implication as a RangeError with its original kind and message, or returns normally if all hold.",assumes:stable},
        {file,line:53,goal:"guardNegates",contract:"The guard predicate matches precisely those guards that fail in contract mode.",assumes:stable},
        {file,line:67,goal:"numberAgreement",contract:"The number predicate accepts exactly the unsigned 32-bit integers, rejecting fractions, negative values, infinities and NaN.",assumes:host}
      ]};
    } finally {await lease.dispose();}
  } finally {await api.close();}
}

export async function testPredicates(sources:Record<string,string>,check:Check) {
  const source=sources[file]!;
  for(const [before,after,goal] of [
    ["return a < b;","return a <= b;","comparisonAgreement"],
    ["value(clause.left","value(clause.right","comparisonAgreement"],
    ["!holds(guard","holds(guard","guardNegates"],
    ["!holds(clause","holds(clause","guardedStep"],
    ['kind + " { "','kind + " [ "',"guardedStep"],
    ["Number.isInteger(n)","true","inputSound"],
    ["n >= 0","n > 0","inputComplete"],
    ["n <= 4294967295","n <= 4294967296","inputSound"]
  ] as const){
    assert.equal(source.split(before).length,2);
    const {proof}=await predicates({...sources,[file]:source.replace(before,after)});
    assert.throws(()=>check(proof),new RegExp("\\b"+goal+"\\b"));
  }
  await assert.rejects(predicates({...sources,[file]:source.replace("Number.isInteger(n)","Number.isFinite(n)")}),/Expected call/);
  await assert.rejects(predicates({...sources,[file]:source.replace("holds(guard, env, false)","holds(guard, env, true)")}),assert.AssertionError);
}
