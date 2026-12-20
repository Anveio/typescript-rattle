// Closed TypeScript 7.1 AST to a short-circuiting stack machine. The operand
// stack and heap belong to the abstract state. A host can record the exact
// request trace. Primitive identifiers are never interpreted as proof text.
import assert from "node:assert/strict";
import * as ts from "typescript/ast";
import {API} from "typescript/async";

export type Step=string | {kind:"give"|"abort"} |
  {kind:"truth"|"nullish"|"undefinedOnly"|"loop"|"finally";left:Plan;right:Plan};
export type Plan=Step[];
const k=ts.SyntaxKind;
type Pair="truth"|"nullish"|"undefinedOnly"|"loop"|"finally";
const pair=(kind:Pair,left:Plan,right:Plan):Step=>({kind,left,right});
function id(n:ts.Node){
  assert.ok(ts.isIdentifier(n)&&/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(n.text),"Expected a simple binding");
  return n.text;
}
function unwrap(n:ts.Node) {
  while(ts.isParenthesizedExpression(n))n=n.expression;
  return n;
}

const children=new Map<number,string>([
  [49,"seed"],[50,"atom"],[53,"bound"],[66,"witness"],[73,"binder"],[76,"expr"],
  [89,"comparison"],[92,"cap"],[93,"goal"],[100,"empty"],[106,"obligation"],
  [108,"parenthesize"],[110,"visit"],[121,"unconditional"],[133,"binders"],
  [134,"domain"],[144,"name"],[167,"detail"]
]);
const functions=new Map<number,[string,string[],string]>([
  [48,["checkDomain",["fn","empty"],"module"]],
  [53,["bound",["a","b","gap"],"checkDomain"]],
  [72,["theorem",["fn","index"],"module"]],
  [76,["expr",["e","body"],"theorem"]],
  [100,["",[],"theorem"]],
  [106,["obligation",["assumptions","claims"],"theorem"]],
  [110,["visit",["node","path"],"theorem"]],
  [140,["prove",["source"],"module"]],
  [148,["checkAnTT",["proof","functions"],"module"]]
]);
const ops=new Map<ts.SyntaxKind,string>([
  [k.PlusToken,"+"],[k.MinusToken,"-"],[k.LessThanToken,"<"],[k.GreaterThanToken,">"],
  [k.LessThanEqualsToken,"<="],[k.GreaterThanEqualsToken,">="],[k.EqualsEqualsEqualsToken,"==="],
  [k.ExclamationEqualsEqualsToken,"!=="],[k.InKeyword,"in"]
]);

export async function compile(text:string){
  const api=new API();
  try{
    const file="mapper/proof.ts";
    const result=await api.transpileModule(text,{fileName:file,reportDiagnostics:true});
    assert.deepEqual(result.diagnostics??[],[],"Invalid TypeScript syntax");
    const lease=await api.createSourceFile(file,text);
    try{return lower(lease.sourceFile);}
    finally{await lease.dispose();}
  }finally{await api.close();}
}

function lower(src:ts.SourceFile){
  const at=(n:ts.Node)=>src.getLineAndCharacterOfPosition(n.getStart(src)).line+1;
  // Child function creation is distinct from its invocation. An arrow is
  // identified by its source site; the checked child contract supplies its
  // behavior. Reject additional anonymous functions sharing the same site.
  const sites=new Map<number,ts.FunctionDeclaration|ts.ArrowFunction>();
  function walk(n:ts.Node) {
    if(ts.isFunctionDeclaration(n)||ts.isArrowFunction(n)){
      const line=at(n);
      assert.ok(!sites.has(line),"Ambiguous function site "+line);
      sites.set(line,n);
    }
    n.forEachChild(walk);
  }
  walk(src);
  function child(n:ts.ArrowFunction|ts.FunctionDeclaration){
    const name=children.get(at(n));
    assert.ok(name&&!n.asteriskToken&&!n.modifiers&&!n.typeParameters,"Unexpected function site");
    if(ts.isFunctionDeclaration(n))assert.ok(n.name&&id(n.name)===name);
    return name;
  }

  // Tokens beginning with $ are environment reads. Member instructions
  // retain the receiver when used as callees. Arguments and properties
  // enter their construction frame as soon as each expression completes.
  function expression(node:ts.Node):Plan {
    const n=unwrap(node);
    if(ts.isIdentifier(n))return ["$"+id(n)];
    if(ts.isStringLiteral(n)){
      const raw=n.getText(src);
      if(raw.startsWith('"'))assert.equal(JSON.parse(raw),n.text);
      else assert.ok(/^'[^'\\\r\n]*'$/.test(raw)&&raw.slice(1,-1)===n.text,"Unsupported string spelling");
      return [JSON.stringify(n.text)];
    }
    if(ts.isNumericLiteral(n)){
      const raw=n.getText(src);
      assert.match(raw,/^(?:0|[1-9][0-9]{0,9})$/);
      return [raw];
    }
    if(ts.isRegularExpressionLiteral(n))return [n.getText(src)];
    if(n.kind===k.TrueKeyword||n.kind===k.FalseKeyword)return [n.kind===k.TrueKeyword?"true":"false"];
    if(ts.isMetaProperty(n)){
      assert.ok(n.keywordToken===k.ImportKeyword&&n.name.text==="meta");
      return ["import.meta"];
    }
    if(ts.isArrowFunction(n))return ["closure:"+child(n)];
    if(ts.isPropertyAccessExpression(n)||ts.isElementAccessExpression(n)){
      const subject=expression(n.expression);
      const access:Plan=ts.isPropertyAccessExpression(n)?["."+id(n.name)]:[...expression(n.argumentExpression),"[]"];
      if(n.questionDotToken)return [...subject,pair("nullish",["pop","undefined"],access)];
      assert.ok(!(n.flags&ts.NodeFlags.OptionalChain),"Unsupported chained optional access");
      return [...subject,...access];
    }
    if(ts.isCallExpression(n)||ts.isNewExpression(n)){
      assert.ok(n.arguments&&(ts.isNewExpression(n)||(!n.typeArguments&&!n.questionDotToken))&&!(n.flags&ts.NodeFlags.OptionalChain));
      const callee=unwrap(n.expression);
      const fn:Plan=ts.isPropertyAccessExpression(callee)&&ts.isCallExpression(n)?
        [...expression(callee.expression),":"+id(callee.name)]:expression(callee);
      if(ts.isPropertyAccessExpression(callee))assert.ok(!callee.questionDotToken);
      const args=n.arguments.flatMap<Step>(a=>ts.isSpreadElement(a)?
        [...expression(a.expression),"expand"]:[...expression(a),"arg"]);
      return [...fn,"args",...args,ts.isNewExpression(n)?"construct":"call"];
    }
    if(ts.isArrayLiteralExpression(n)){
      const xs=n.elements.flatMap<Step>(a=>ts.isSpreadElement(a)?
        [...expression(a.expression),"extend"]:[...expression(a),"push"]);
      return ["array",...xs];
    }
    if(ts.isObjectLiteralExpression(n)){
      const xs=n.properties.flatMap<Step>(p=>{
        if(ts.isSpreadAssignment(p))return [...expression(p.expression),"copy"];
        assert.ok(ts.isShorthandPropertyAssignment(p)||ts.isPropertyAssignment(p));
        const key=id(p.name);
        assert.notEqual(key,"__proto__");
        if(ts.isShorthandPropertyAssignment(p))assert.ok(!p.objectAssignmentInitializer);
        const v=ts.isPropertyAssignment(p)?p.initializer:p.name;
        return [...expression(v),"field:"+key];
      });
      return ["object",...xs];
    }
    if(ts.isPrefixUnaryExpression(n)){
      assert.equal(n.operator,k.ExclamationToken);
      return [...expression(n.operand),"!"];
    }
    if(ts.isPostfixUnaryExpression(n)){
      assert.equal(n.operator,k.PlusPlusToken);
      return ["inc:"+id(n.operand)];
    }
    if(ts.isConditionalExpression(n))return [...expression(n.condition),
      pair("truth",["pop",...expression(n.whenTrue)],["pop",...expression(n.whenFalse)])];
    assert.ok(ts.isBinaryExpression(n),"Unsupported expression "+ts.formatSyntaxKind(n.kind));
    const operator=n.operatorToken.kind;
    const right=expression(n.right);
    if(operator===k.EqualsToken){
      if(ts.isIdentifier(n.left))return [...right,"set:"+id(n.left)];
      assert.ok(ts.isPropertyAccessExpression(n.left)&&!n.left.questionDotToken);
      return [...expression(n.left.expression),...right,"write:"+id(n.left.name)];
    }
    const left=expression(n.left);
    if(operator===k.AmpersandAmpersandToken)return [...left,pair("truth",["pop",...right],[])];
    if(operator===k.BarBarToken)return [...left,pair("truth",[],["pop",...right])];
    if(operator===k.QuestionQuestionToken)return [...left,pair("nullish",["pop",...right],[])];
    const op=ops.get(operator);
    assert.ok(op,"Unsupported infix operator");
    return [...left,...right,op];
  }

  function decls(list:ts.VariableDeclarationList):Plan {
    const flags=list.flags&ts.NodeFlags.BlockScoped;
    assert.ok(flags===ts.NodeFlags.Const||flags===ts.NodeFlags.Let,"Expected const or let");
    return list.declarations.flatMap<Step>(d=>{
      assert.ok(d.initializer&&!d.exclamationToken);
      return [...expression(d.initializer),(flags===ts.NodeFlags.Const?"const:":"let:")+id(d.name)];
    });
  }
  function statement(s:ts.Statement):Plan{
    if(ts.isBlock(s)){
      const declarations=s.statements.filter(ts.isFunctionDeclaration);
      return [...declarations.map(c=>"hoist:"+child(c)),
        ...s.statements.filter(st=>!ts.isFunctionDeclaration(st)).flatMap(statement)];
    }
    if(ts.isVariableStatement(s)){
      assert.ok(!s.modifiers);
      return decls(s.declarationList);
    }
    if(ts.isExpressionStatement(s))return [...expression(s.expression),"pop"];
    if(ts.isReturnStatement(s))return [...s.expression?expression(s.expression):["undefined"],{kind:"give"}];
    if(ts.isThrowStatement(s))return [...expression(s.expression),{kind:"abort"}];
    if(ts.isIfStatement(s)){
      const yes:Plan=["pop",...statement(s.thenStatement)];
      const no:Plan=["pop",...s.elseStatement?statement(s.elseStatement):[]];
      return [...expression(s.expression),pair("truth",yes,no)];
    }
    if(ts.isTryStatement(s)){
      assert.ok(!s.catchClause&&s.finallyBlock);
      return [pair("finally",statement(s.tryBlock),statement(s.finallyBlock))];
    }
    if(ts.isForStatement(s)){
      assert.ok(s.initializer&&ts.isVariableDeclarationList(s.initializer)&&s.condition&&s.incrementor);
      return [...decls(s.initializer),pair("loop",expression(s.condition),
        [...statement(s.statement),...expression(s.incrementor),"pop"])];
    }
    if(ts.isForOfStatement(s)){
      const list=s.initializer;
      assert.ok(!s.awaitModifier&&ts.isVariableDeclarationList(list)&&(list.flags&ts.NodeFlags.BlockScoped)===ts.NodeFlags.Const&&list.declarations.length===1);
      const d=list.declarations[0]!;
      assert.ok(!d.initializer&&!d.exclamationToken);
      const pattern=d.name;
      const target=ts.isObjectBindingPattern(pattern)?"pluck:"+pattern.elements.map(element=>{
        assert.ok(!element.initializer&&!element.dotDotDotToken&&!element.propertyName);
        assert.ok(element.name);return id(element.name);
      }).join(","):"bind:"+id(pattern);
      // Receiver iteration is the synchronous array iterator. Nested loops
      // have distinct iterator frames; next pushes its non-done bit.
      return [...expression(s.expression),"iter",pair("loop",["next"],[target,...statement(s.statement)]),"end"];
    }
    throw new Error("Unmodeled statement "+ts.formatSyntaxKind(s.kind));
  }
  const plans=new Map<number,Plan>();
  for(const [line,[name,params,owner]] of functions){
    const fn=sites.get(line);
    assert.ok(fn&&fn.body&&ts.isBlock(fn.body)&&!fn.asteriskToken&&!fn.typeParameters&&
      (!fn.modifiers||fn.modifiers.every(m=>m.kind===k.ExportKeyword)));
    assert.ok(name?ts.isFunctionDeclaration(fn)&&fn.name&&id(fn.name)===name:ts.isArrowFunction(fn));
    let parent=fn.parent;
    while(!ts.isSourceFile(parent)&&!ts.isFunctionLikeDeclaration(parent))parent=parent.parent;
    assert.equal(ts.isSourceFile(parent)?"module":ts.isFunctionDeclaration(parent)?parent.name?.getText(src):"",owner);
    const prefix:Plan=[];
    assert.deepEqual(fn.parameters.map(p=>{
      const key=id(p.name);
      assert.ok(!p.modifiers&&!p.questionToken&&!p.dotDotDotToken);
      if(p.initializer)prefix.push("$"+key,pair("undefinedOnly",["pop",...expression(p.initializer),"default:"+key],["pop"]));
      return key;
    }),params);
    plans.set(line,[...prefix,...statement(fn.body)]);
  }
  return plans;
}
