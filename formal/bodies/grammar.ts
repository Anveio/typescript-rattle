// The visitor emits a stack program from every executable node in these
// eight bodies. AnTT checks its behavior against the independent grammar
// machine below. Other closures are code references, not eagerly invoked.
import assert from "node:assert/strict";
import {mkdtempSync,rmSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {API} from "typescript/async";
import * as ts from "typescript/ast";
import {template,type Bundle,type Check,type Entry} from "./lower.ts";

const file="mapper/interface.ts";
const model=template("grammar.antt.in");
const sites:[number,string,string][]=[
  [48,"next","Skip whitespace and code comments, track depth, reject unterminated comments or empty matches and preserve the matched span."],
  [85,"readModule","Parse declarations in order with fresh scopes, nonempty parameter lists, separated contracts and a shared branch budget."],
  [107,"expression","Reset the node budget and enter the sum parser with the four closures sharing the same environment."],
  [110,"atom","Check budget, handle grouping, bounded numerals and scoped variable or result references with precise failure paths."],
  [133,"chain","Left-fold a maximal chain at the requested precedence, advancing before each right operand."],
  [155,"clause","Enter and leave contract mode, keep guards in order with a 16-guard limit, and render the final implication."],
  [160,"comparison","Parse two operands around one of five relation tokens and preserve their order in the printed comparison."],
  [183,"block","Parse either a leaf or two ordered branches with shared budget and delimiters."]
];
const entries:Entry[]=sites.map(([line,name,contract])=>({file,line,goal:name+"Flow",
  contract:"Follow the grammar machine on every finite execution. "+contract,
  assumes:"An arbitrary common implementation of stack primitives, lexical scopes, calls, and guard evaluation, including observation of effects. Nested bodies are separate obligations. No termination claim."}));

type Plan=string|{kind:"seq"|"fork"|"cycle";a:Plan;b:Plan};
const seq=(...xs:Plan[]):Plan=>xs.reduce<Plan>((a,b)=>({kind:"seq",a,b}),"");
const choose=(a:Plan,b:Plan):Plan=>({kind:"fork",a,b});
const loop=(a:Plan,b:Plan):Plan=>({kind:"cycle",a,b});
const lit=(s:string)=>"str:"+JSON.stringify(s);
const ok=(text:string)=>{assert.ok(/^[A-Za-z][A-Za-z0-9]*$/.test(text));return text;};

// Each binding is a lexical name in the current environment. The symbol
// checker below ensures that free references resolve to their intended
// declaration, including outer captures when nested functions are called.
function lower(root:ts.SourceFile,refs:ts.Identifier[]){
  const line=(node:ts.Node)=>root.getLineAndCharacterOfPosition(node.getStart(root)).line+1;
  const functions=new Map<number,ts.FunctionDeclaration|ts.FunctionExpression>();
  function walk(n:ts.Node) {
    if((ts.isFunctionDeclaration(n)||ts.isFunctionExpression(n)) && sites.some(([at])=>at===line(n))){
      assert.ok(!functions.has(line(n)));
      functions.set(line(n),n);
    }
    n.forEachChild(walk);
  }
  walk(root);
  const id=(n:ts.Node)=>{assert.ok(ts.isIdentifier(n));return ok(n.text);};
  const use=(n:ts.Node)=>{assert.ok(ts.isIdentifier(n));refs.push(n);return id(n);};
  function dest(n:ts.Node){
    if(ts.isIdentifier(n))return use(n);
    assert.ok(ts.isPropertyAccessExpression(n)&&!n.questionDotToken);
    return use(n.expression)+"."+id(n.name);
  }
  function expr(n:ts.Node):Plan {
    if(ts.isIdentifier(n))return use(n);
    if(ts.isStringLiteral(n))return lit(n.text);
    if(ts.isNumericLiteral(n)){
      assert.ok(/^[0-9]+$/.test(n.getText(root)));
      return "#"+n.text;
    }
    if(n.kind===ts.SyntaxKind.TrueKeyword || n.kind===ts.SyntaxKind.FalseKeyword)return n.getText(root);
    if(ts.isRegularExpressionLiteral(n))return "regex:"+n.getText(root);
    if(ts.isParenthesizedExpression(n))return expr(n.expression);
    if(ts.isPropertyAccessExpression(n)){
      assert.ok(!n.questionDotToken);
      return seq(expr(n.expression),"."+id(n.name));
    }
    if(ts.isElementAccessExpression(n)){
      assert.ok(!n.questionDotToken);
      return seq(expr(n.expression),expr(n.argumentExpression),"index");
    }
    if(ts.isCallExpression(n)){
      assert.ok(!n.questionDotToken&&!n.typeArguments);
      const fn=n.expression;
      const load=ts.isPropertyAccessExpression(fn)?
        seq(expr(fn.expression),"method:"+id(fn.name)):expr(fn);
      if(ts.isPropertyAccessExpression(fn))assert.ok(!fn.questionDotToken);
      const failing=ts.isIdentifier(fn)&&fn.text==="fail";
      return seq(load,...n.arguments.map(expr),"call"+n.arguments.length,failing?"abort":"");
    }
    if(ts.isNewExpression(n)){
      assert.ok(n.arguments?.length===0&&use(n.expression)==="Set");return "newSet";
    }
    if(ts.isConditionalExpression(n))return seq(expr(n.condition),choose(expr(n.whenTrue),expr(n.whenFalse)));
    if(ts.isBinaryExpression(n)){
      const op=n.operatorToken.getText(root);
      if(op==="="||op==="+="){
        // These LHS forms are stable parser cells. Remember the reference
        // (and old value for +=) before running RHS effects.
        return seq(op+dest(n.left),expr(n.right),"store");
      }
      if(op==="&&"||op==="||"){
        const right=seq("drop",expr(n.right));
        return seq(expr(n.left),"copy",op==="&&"?choose(right,""):choose("",right));
      }
      assert.ok(["<","<=",">","===","!==","+"].includes(op),op);
      return seq(expr(n.left),expr(n.right),op);
    }
    if(ts.isPrefixUnaryExpression(n)){
      if(n.operator===ts.SyntaxKind.ExclamationToken)return seq(expr(n.operand),"not");
      assert.ok(n.operator===ts.SyntaxKind.PlusPlusToken||n.operator===ts.SyntaxKind.MinusMinusToken);
      return "prefix"+(n.operator===ts.SyntaxKind.PlusPlusToken?"++":"--")+dest(n.operand);
    }
    if(ts.isPostfixUnaryExpression(n))return "postfix"+(n.operator===ts.SyntaxKind.PlusPlusToken?"++":"--")+dest(n.operand);
    if(ts.isArrayLiteralExpression(n))return seq("array",...n.elements.map(x=>
      ts.isSpreadElement(x)?seq(expr(x.expression),"extend"):seq(expr(x),"append")));
    if(ts.isObjectLiteralExpression(n))return seq("record",...n.properties.map(x=>{
      if(ts.isSpreadAssignment(x))return seq(expr(x.expression),"spread");
      if(ts.isShorthandPropertyAssignment(x)){
        assert.ok(!x.objectAssignmentInitializer);
        return seq(use(x.name),"field:"+id(x.name));
      }
      assert.ok(ts.isPropertyAssignment(x));
      return seq(expr(x.initializer),"field:"+id(x.name));
    }));
    if(ts.isArrowFunction(n)){
      assert.ok([178,226,227].includes(line(n)));
      return "closure:"+line(n);
    }
    throw Error("Unsupported expression "+n.getText(root).slice(0,80));
  }
  function stmts(nodes:readonly ts.Statement[]):Plan {
    const declared=nodes.filter(ts.isFunctionDeclaration);
    return seq(...declared.map(n=>{
      assert.ok(!n.asteriskToken&&!n.modifiers?.length&&n.body&&n.name);
      return "hoist:"+id(n.name)+":"+line(n);
    }),...nodes.filter(n=>!ts.isFunctionDeclaration(n)).map(stmt));
  }
  function stmt(n:ts.Statement):Plan {
    if(ts.isBlock(n))return seq("enter",stmts(n.statements),"leave");
    if(ts.isExpressionStatement(n))return seq(expr(n.expression),"drop");
    if(ts.isVariableStatement(n)){
      assert.ok(!n.modifiers?.length);
      const list=n.declarationList,kind=list.flags&ts.NodeFlags.BlockScoped;
      assert.ok(kind===ts.NodeFlags.Const||kind===ts.NodeFlags.Let);
      const keyword=kind===ts.NodeFlags.Const?"const:":"let:";
      return seq(...list.declarations.map(d=>{
        let name="";
        if(ts.isIdentifier(d.name))name=id(d.name);
        else {
          assert.ok(ts.isObjectBindingPattern(d.name));
          name=d.name.elements.map(e=>{
            assert.ok(e.name&&!e.initializer&&!e.dotDotDotToken);
            return (e.propertyName?id(e.propertyName)+"=":"")+id(e.name);
          }).join(",");
        }
        return seq(d.initializer?expr(d.initializer):"undefined",keyword+name);
      }));
    }
    if(ts.isReturnStatement(n)&&n.expression)return seq(expr(n.expression),"exit");
    if(ts.isIfStatement(n))return seq(expr(n.expression),choose(stmt(n.thenStatement),n.elseStatement?stmt(n.elseStatement):""));
    if(ts.isWhileStatement(n))return loop(expr(n.expression),stmt(n.statement));
    if(ts.isForStatement(n)&&!n.initializer&&!n.condition&&!n.incrementor)return loop("true",stmt(n.statement));
    if(ts.isDoStatement(n)){
      const body=stmt(n.statement);
      return seq(body,loop(expr(n.expression),body));
    }
    throw Error("Unsupported statement "+n.getText(root).slice(0,80));
  }
  const signatures=["inClause","source","names,kind","","parseOperand,level","kind,parse","","names,budget"];
  return sites.map(([at,name],i)=>{
    const f=functions.get(at);
    assert.ok(f?.body && f.name?.text===name && !f.asteriskToken&& !f.modifiers?.some(mod=>mod.kind!==ts.SyntaxKind.ExportKeyword));
    const params=f.parameters.map(p=>{
      assert.ok(!p.initializer&&!p.dotDotDotToken&&!p.questionToken&&!p.modifiers?.length);
      return id(p.name);
    });
    assert.equal(params.join(","),signatures[i]);
    return stmts(f.body.statements);
  });
}

// Independent grammar machine. A rule builds continuation code from right
// to left. Test pops the top observation, and the host implements each
// primitive separately, including loads, calls, state changes and writes.
type Emit=(action:string)=>string;
type Rule=(emit:Emit,rest:string)=>string;
type Piece=Rule|string;
function rules(...items:Piece[]):Rule {
  return (emit,rest)=>items.reduceRight<string>((tail,piece)=>{
    if(typeof piece==="function")return piece(emit,tail);
    return piece.split(" ").filter(Boolean).reduceRight((acc,a)=>"(act "+emit(a)+" "+acc+")",tail);
  },rest);
}
const op=(name:string):Rule=>(emit,rest)=>"(act "+emit(name)+" "+rest+")";
const text=(s:string)=>op(lit(s));
const test=(a:Piece,b:Piece=""):Rule=>(emit,rest)=>"(split "+rules(a)(emit,"halt")+" "+rules(b)(emit,"halt")+" "+rest+")";
const repeat=(cond:Piece,b:Piece):Rule=>(emit,rest)=>"(loop "+rules(cond)(emit,"halt")+" "+rules(b)(emit,"halt")+" "+rest+")";
const scope=(...x:Piece[])=>rules("enter",...x,"leave");
const and=(a:Piece,b:Piece)=>rules(a,"copy",test(rules("drop",b)));
const or=(a:Piece,b:Piece)=>rules(a,"copy",test("",rules("drop",b)));
const start=(s:string)=>rules("source method:startsWith",text(s),"pos call2");
const next="=token next inClause call1 store drop";
const take=(s:string)=>rules("take",text(s),"call1");
const expect=(s:string)=>rules("expect",text(s),"call1 drop");
const fail=(pos:string,msg:Piece)=>rules("fail",pos,msg,"call2 abort drop");
const neq=(s:string)=>rules("op",text(s),"!==");
const notOneOf=(symbols:string[]):Rule=>symbols.slice(1).reduce((a,s)=>and(a,neq(s)),neq(symbols[0]!));
const equals=(varName:string,s:string)=>rules(varName,text(s),"===");
const varMode=equals("kind","ensures");

function reference():Rule[]{
  const white=scope("postfix++pos drop");
  const lineComment=scope("source method:indexOf",text("\n"),"pos call2 const:end",
    "=pos end #0 <",test("source .length","end #1 +"),"store drop");
  const nested=scope("pos const:start +=pos #2 store drop #1 let:depth",
    repeat("depth",scope(
      "pos source .length ===",test(fail("start",text("Unterminated block comment"))),
      start("/*"),test(scope("postfix++depth drop +=pos #2 store drop"),
        rules(start("*/"),test(scope("postfix--depth drop +=pos #2 store drop"),"postfix++pos drop"))))));
  const match=scope("inClause",test("contract","code"),"const:pattern",
    "=pattern.lastIndex pos store const:start pattern method:exec source call1 const:match",
    or("match not","pattern .lastIndex pos <="),test(fail("start",text("Expected a nonempty token"))),
    "match #0 index const:text =pos pattern .lastIndex store drop record text field:text start field:start exit");
  const scanner=rules(repeat("pos source .length <",scope(
    op(String.raw`regex:/[ \n\r\t]/`),"method:test source method:charAt pos call1 call1",
    test(white,rules(and("inClause not",start("//")),test(lineComment,
      rules(and("inClause not",start("/*")),test(nested,match))))))),
    "record",text(""),"field:text pos field:start exit");

  const parameter=scope("params method:push declare names call1 call1 drop",expect(":"),expect("u32"));
  const requires=equals("token .text","requires");
  const readFunction=scope(take("#"),"const:total total",test(scope(expect("["),expect("total"),expect("]"))),
    expect("pub"),expect("fn"),"declare exports call1 const:fn newSet const:names array const:params",expect("("),
    parameter,repeat(and(take(","),rules("token .text",text(")"),"!==")),parameter),
    expect(")"),expect("->"),expect("u32"),"array const:requires array const:ensures",
    repeat(or(requires,equals("token .text","ensures")),scope(requires,test(
      rules("requires method:push clause",text("requires"),"closure:226 call2 call1 drop"),
      rules("ensures method:push clause",text("ensures"),"closure:227 call2 call1 drop")))),
    "block names record #32 field:remaining call2 const:body functions method:push record fn spread",
    "params field:params requires field:requires ensures field:ensures body field:body total field:total call1 drop");
  const module=rules("hoist:take:90 hoist:expect:95 hoist:declare:98 hoist:expression:107 hoist:operand:148 hoist:clause:155 hoist:block:183",
    "scanner source call1 const:next false let:inClause next false call1 let:token array const:functions newSet const:exports",
    repeat("token .text",readFunction),"functions .length not",test(fail("token .start",text("Expected at least one public u32 function"))),
    "functions exit");
  const expression=rules("hoist:atom:110 hoist:chain:133 hoist:product:143 hoist:sum:144 #0 let:nodes sum call0 exit");

  const atom=rules("token const:text,start prefix++nodes #128 >",
    test(fail("start",text("Expression exceeds the mapper's 128-atom limit"))),
    take("("),test(scope("sum call0 const:value",expect(")"),"value exit")),
    "decimal method:test text call1",test(scope("Number text method:replaceAll",text("_"),text(""),"call2 call1 const:value",
      "value #4294967295 >",test(fail("start",text("Expected an unsigned 32-bit literal"))),
      next,"record",text("num"),"field:type value field:value start field:start exit")),
    or("names method:has text call1",and(varMode,equals("text","result"))),
    test(scope(next,"record",text("var"),"field:type text field:name start field:start exit")),
    fail("start",rules(text("Expected a parameter or u32 literal"),varMode,test(text(" or result"),text("")),"+ inClause",
      test(text(". Separate contract operators with spaces"),text("")),"+")));
  const chain=rules("parseOperand call0 let:left",repeat("true",scope(
    "token const:text=op,start",notOneOf(["*","+","-"]),test("left exit"),
    equals("level","product"),equals("op","*"),"!==",test("left exit"),
    next,"=left record",text("binary"),"field:type op field:op left field:left parseOperand call0",
    "field:right start field:start store drop")));

  const clause=rules("hoist:comparison:160 token const:start expect kind call1 drop =inClause true store drop",
    expect("{"),"array const:when comparison call0 let:goal",
    repeat(and(varMode,take("→")),scope("when .length #16 ===",test(fail("start",text("Too many implications"))),
      "when method:push goal call1 drop =goal comparison call0 store drop")),
    "=inClause false store drop",expect("}"),
    "record goal spread when field:when array when extend goal append method:map closure:178 call1 method:join",
    text(" → "),"call1 field:text start field:start exit");
  const comparison=rules("parse call0 const:left token .text const:op",notOneOf(["<","≤",">","≥","≡"]),
    test(fail("token .start",text("Expected <, ≤, >, ≥ or ≡ in a contract"))),
    "expect op call1 drop parse call0 const:right record left field:left op field:op right field:right",
    "show left call1",text(" "),"+ op +",text(" "),"+ show right call1 + field:text exit");
  const arms=scope("prefix--budget.remaining #0 <",test(fail("start",text("Too many branches"))),
    "operand names call1 const:left token .text const:op",notOneOf(["<",">"]),
    test(fail("token .start",text("Expected < or > in an if condition"))),
    "expect op call1 drop operand names call1 const:right block names budget call2 const:yes",
    expect("else"),"block names budget call2 const:no =result record",text("if"),
    "field:type record left field:left op field:op right field:right field:condition yes field:yes no field:no start field:start store drop");
  const block=rules(expect("{"),"undefined let:result token .start const:start",take("if"),
    test(arms,scope("=result expression names",text("body"),"call2 store drop")),expect("}"),"result exit");
  return [scanner,module,expression,atom,chain,clause,comparison,block];
}

// Symbol-only snapshot; the production typecheck runs separately. No
// string operation is evaluated while verifying this source.
async function parse(source:string) {
  const dir=mkdtempSync(join(tmpdir(),"ts-grammar-"));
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
    const refs:ts.Identifier[]=[];
    const programs=lower(root,refs);
    const symbols=await checker.getSymbolAtLocation(refs);
    const mapped:Record<string,number[]>=Object.create(null);
    for(const [i,node] of refs.entries()){
      const sym=ts.isShorthandPropertyAssignment(node.parent)?
        await checker.getShorthandAssignmentValueSymbol(node.parent):symbols[i];
      const decl=await sym?.valueDeclaration?.resolve();
      if(["Set","Number"].includes(node.text)){
        assert.ok(!decl,"Unexpected local primitive");
        continue;
      }
      assert.ok(decl&&sym?.declarations.length===1,"Unknown identifier "+node.text);
      const lines=mapped[node.text]??=[];
      if(!lines.includes(at(decl)))lines.push(at(decl));
    }
    // Captures are resolved by the compiler, independently of the AST
    // visitor's operand stack. Reject accidental rebinding or shadowing.
    const declarations:Record<string,number[]>={
      pos:[47],source:[43,85],inClause:[48,87],end:[53],depth:[58],fail:[39],start:[56,67,111,136,156,186],
      contract:[46],code:[44],pattern:[66],match:[68],text:[70,111],scanner:[43],next:[86],token:[88],
      take:[90],total:[208],expect:[95],declare:[98],exports:[206],params:[214],names:[213,107,183],
      requires:[224],clause:[155],ensures:[224],block:[183],functions:[205],fn:[212],body:[229],
      sum:[144],nodes:[108],value:[114,119],decimal:[37],kind:[107,155],parseOperand:[133],
      op:[136,162,190],left:[134,161,189],level:[133],comparison:[160],when:[169],goal:[170],
      parse:[155],right:[166,193],show:[79],budget:[183],operand:[148],result:[185],
      yes:[194],no:[196],expression:[107],atom:[110],product:[143],chain:[133]
    };
    for(const [name,lines] of Object.entries(mapped)){
      assert.ok(Object.hasOwn(declarations,name) && lines.every(line=>declarations[name]!.includes(line)),
        "Unresolved or shadowed identifier "+name);
    }
    await snapshot.dispose();
    return programs;
  } finally {await api.close();rmSync(dir,{recursive:true,force:true});}
}

function plan(n:Plan,emit:Emit):string {
  if(typeof n==="string")return n?"(atom "+emit(n)+")":"skip";
  return "("+n.kind+" "+plan(n.a,emit)+" "+plan(n.b,emit)+")";
}

export async function grammar(sources:Record<string,string>):Promise<Bundle>{
  const programs=await parse(sources[file]!);
  const vocabulary=new Map<string,string>([["exit","0"],["abort","1"]]);
  const emit=(name:string)=> {
    if(!vocabulary.has(name))vocabulary.set(name,String(vocabulary.size));
    return vocabulary.get(name)!;
  };
  // The two compilers share only this injective symbol dictionary. Rules
  // build a continuation graph. Plans retain the AST's own grouping.
  const expected=reference().map(rule=>rule(emit,"halt"));
  const goals=programs.map((body,i)=>{
    const name=entries[i]!.goal;
    return "abbrev "+name+"TS : Plan\n"+name+"TS = "+plan(body,emit)+"\n"+
      "abbrev "+name+"Grammar : Code\n"+name+"Grammar = "+expected[i]+"\n"+
      "pub "+name+" : (h : Host) (g : Guard) (k : ℕ) (s : State) →\n"+
      "  execute "+name+"TS h g k s ≡ run "+name+"Grammar h g k s\n"+
      name+" h g k s = preservation "+name+"TS halt h g k s\n";
  });
  // Escape non-ASCII characters in the debug legend so even Unicode line
  // separators inside a TS string cannot become proof source.
  const labels=[...vocabulary].map(([name,i])=>"-- "+i+" "+JSON.stringify(name)
    .replace(/[^ -~]/g,c=>"\\u"+c.charCodeAt(0).toString(16).padStart(4,"0")));
  return {entries,proof:[model,...labels,...goals].join("\n")};
}

export async function testGrammar(sources:Record<string,string>,check:Check){
  const source=sources[file]!;
  const change=(before:string,after:string)=>{
    assert.equal(source.split(before).length,2,before);
    return grammar({...sources,[file]:source.replace(before,after)});
  };
  for(const [a,b,goal] of [
    ["end + 1;","end + 2;","nextFlow"],
    ["depth--;","depth++;","nextFlow"],
    ["pattern.lastIndex <= pos","pattern.lastIndex < pos","nextFlow"],
    ["params.push(declare(names))","params.push(declare(exports))","readModuleFlow"],
    ["remaining:32","remaining:31","readModuleFlow"],
    ["let nodes = 0;","let nodes = 1;","expressionFlow"],
    ["return sum();","return product();","expressionFlow"],
    ["++nodes > 128","++nodes > 129","atomFlow"],
    ['kind === "ensures" && text === "result"','kind === "requires" && text === "result"',"atomFlow"],
    ['(op === "*")','(op === "+")',"chainFlow"],
    ["right: parseOperand()","right: left","chainFlow"],
    ["when.length === 16","when.length === 17","clauseFlow"],
    ["when.push(goal);","when.push(comparison());","clauseFlow"],
    ['op !== "≥"','op !== "≡"',"comparisonFlow"],
    ['show(left)+" "+op','show(right)+" "+op',"comparisonFlow"],
    ["--budget.remaining","++budget.remaining","blockFlow"],
    ["},yes,no,start};","},yes:no,no,start};","blockFlow"]
  ] as const){
    const {proof}=await change(a,b);
    assert.throws(()=>check(proof),new RegExp("in ."+goal+"[^A-Za-z0-9]"));
  }
  for(const [a,b] of [
    ["let nodes = 0;", "let nodes = 0; unknownAction();"],
    ["return sum();","try {return sum();} finally {sum();}"],
    ["params.push(declare(names))","params.push(declare?.(names))"],
    ["while (depth) {","while (depth) { const pos = 0;"],
    ["if (--budget.remaining < 0)","if (eval('x'))"]
  ] as const) await assert.rejects(()=>change(a,b),/Unsupported|Assertion|shadowed|Unknown identifier/);
}
