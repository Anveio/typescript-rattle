// This is an extractor for the reviewed parser shape, not a general
// JavaScript verifier. Each recognized operation is specialized below.
// All non-parameter syntax fails closed, including extra side effects.
import assert from "node:assert/strict";
import {lower,template,mutants,type Bundle,type Check,type Entry} from "./lower.ts";

const entries:Entry[] = [
  [39,"syntaxFailure","Throw a SyntaxError retaining the supplied message and start","Object.assign and error construction on ordinary inputs"],
  [43,"scannerReady","Start at zero with sticky matching and the right regexp in each mode","Fresh regexp literals, standard sticky flag and mode selection"],
  [48,"nextBounds","A successful scan consumes a nonempty token in bounds or reports EOF exactly at length","Sticky matches, positive trivia widths from the scanner step proofs, UTF-16 length"],
  [79,"showFaithful","Preserve every operator, leaf and operand position in fully parenthesized output","Canonical numeral rendering, valid names, string concatenation and finite expressions"],
  [85,"moduleIntegrity","Reject empty modules and retain all declaration fields in order with separate name scopes and clause destinations","Successful child parses, Set and array semantics, finite declaration trace"],
  [90,"takeStep","Advance once in the current mode exactly on a match and return its truth value","Stable token text and successful next call"],
  [95,"expectStep","Raise an error exactly on mismatch at the current token","takeStep and syntaxFailure, successful scanning"],
  [98,"declareFresh","Accept only valid, nonreserved, fresh names, recording the name before advancing in code mode","Correct regexp, reserved set, Set operations, next and fail"],
  [107,"expressionBudget","Begin at sum precedence with exactly 128 atom visits available","Successful expression trace and shared node counter"],
  [110,"atomDomain","Enforce exact u32 and node bounds, restrict result to ensures, parse grouped sums with a closing parenthesis","Canonical decimal conversion through u32 and monotone overflow, identifier checks and expect"],
  [133,"chainSemantics","Fold consumed operators left for every finite chain, stopping on other tokens or a different precedence","parseOperand consumes precisely its operand, next and token classification"],
  [143,"productLevel","Use atoms as factors and consume only multiplication at this level","chainSemantics and atom contract"],
  [144,"sumLevel","Use products as terms and consume only addition and subtraction at this level","chainSemantics and product contract"],
  [148,"operandScope","Reject every binary precondition and admit either leaf constructor in precondition scope","Successful expression parse and syntaxFailure"],
  [155,"clauseIntegrity","Preserve guard order and final goal, admit exactly 0–16 guards only on ensures and restore code mode","Successful comparison trace, append semantics and code-mode entry"],
  [160,"comparisonSyntax","Accept exactly five comparison tokens and preserve both operand positions when printing","Successful operand parsing, showFaithful and expect"],
  [178,"displayField","Project comparison text rather than an operator for each guard and goal","Ordinary comparison records, ordered array map"],
  [183,"blockBudget","Debit exactly one shared unit per conditional, keep both arms in order, and restrict branch operators to strict comparisons","Finite successful tree trace, shared mutable budget, operand and expression parsers"],
  [226,"requiresCallback","Route the requires operand through the restricted precondition grammar","operandScope and expression scope contract"],
  [227,"ensuresCallback","Route the ensures operand through the expression grammar with result in scope","atomDomain and expression scope contract"]
].map(([line,goal,contract,assumes])=>({line:Number(line),goal:String(goal),contract:String(contract),assumes:String(assumes)}));

const syntax=template("parser.syntax");
const model=template("parser.antt.in");
const choices={
  err:["SyntaxError","Error"],
  msg:["message","\"\""],
  offset:["start","start: 0"],
  stickyCode:["y","g"],
  stickyContract:["y","g"],
  init:["0","1"],
  contractMode:["contract","code"],
  codeMode:["code","contract"],
  hitStart:["start","start: 0"],
  matchGuard:["<=","<"],
  hitEnd:["pattern.lastIndex","start"],
  eofStart:["pos","0"],
  varField:["expr.name","String(expr.value)"],
  numField:["String(expr.value)","expr.name"],
  showLeft:["left","right"],
  showRight:["right","left"],
  eq:["!==","==="],
  miss:["false","true"],
  readMode:["inClause","true","false"],
  hit:["true","false"],
  throwsOn:["!take","take"],
  errorPos:["token.start","0"],
  invalid:["!identifier","identifier"],
  reserved:["reserved","!reserved"],
  duplicate:["seen","!seen"],
  add:["add","delete"],
  declareMode:["false","true"],
  startNodes:["0","1"],
  maxNodes:["128","127","129"],
  groupStage:["sum","product","atom"],
  groupClose:[")","("],
  maxValue:["4294967295","4294967294","4294967296"],
  resultStage:["ensures","requires","body"],
  level:["product","sum"],
  operator:["*","+","-"],
  chainLeft:["left","left: parseOperand()"],
  chainRight:["parseOperand()","left"],
  factor:["atom","sum","product"],
  productLevel:["product","sum"],
  term:["product","atom","sum"],
  sumLevel:["sum","product"],
  entryStage:["sum","product","atom"],
  operandMode:["requires","ensures","body"],
  reject:["binary","var","num"],
  enter:["true","false"],
  op0:["<","≤",">","≥","≡"],
  op1:["≤","<",">","≥","≡"],
  op2:[">","<","≤","≥","≡"],
  op3:["≥","<","≤",">","≡"],
  op4:["≡","<","≤",">","≥"],
  left:["left","right"],
  right:["right","left"],
  implicationStage:["ensures","requires"],
  maxGuards:["16","17","15"],
  leave:["false","true"],
  orderedText:["...when,goal","goal,...when"],
  displayField:["text","op"],
  debit:["--","++"],
  less:["<",">","≤","≥","≡"],
  more:[">","<","≤","≥","≡"],
  yes:["yes","yes:no"],
  no:["no","no:yes"],
  leafMode:["body","requires","ensures"],
  sharedExports:["exports","new Set()"],
  paramScope:["names","exports"],
  requiresRoute:["requires","ensures"],
  requiresCallback:["operand(names)","expression(names,\"requires\")"],
  ensuresRoute:["ensures","requires"],
  ensuresCallback:["ensures","requires","body"],
  branchCap:["32","33","31"],
  req:["requires","requires: ensures"],
  post:["ensures","ensures: requires"],
  nonempty:["!functions","functions"],
};
const bit=(value:boolean)=>value?"1":"0";
const mode=(kind:string)=>["requires","ensures","body"].indexOf(kind).toString();
const stage=(name:string)=>["atom","product","sum"].indexOf(name).toString();

export function parser(source:string):Bundle {
  const {
    err,msg,offset,stickyCode,stickyContract,init,contractMode,codeMode,hitStart,
    matchGuard,hitEnd,eofStart,varField,numField,showLeft,showRight,eq,miss,
    readMode,hit,throwsOn,errorPos,invalid,reserved,duplicate,add,declareMode,
    startNodes,maxNodes,groupStage,groupClose,maxValue,resultStage,level,operator,
    chainLeft,chainRight,factor,productLevel,term,sumLevel,entryStage,operandMode,reject,
    enter,op0,op1,op2,op3,op4,left,right,implicationStage,
    maxGuards,leave,orderedText,displayField,debit,less,more,yes,
    no,leafMode,sharedExports,paramScope,requiresRoute,requiresCallback,ensuresRoute,ensuresCallback,branchCap,
    req,post,nonempty,
  }=lower(syntax,source,choices);
  const branchOps=[less,more];
  const ops=[op0,op1,op2,op3,op4];
  const params:Record<string,string>={
    errorKind:err==="SyntaxError"?"syntaxError":"otherError",errorStart:offset==="start"?"start":"0",errorMessage:msg==="message"?"message":"0",
    codeSticky:bit(stickyCode==="y"),contractSticky:bit(stickyContract==="y"),init,
    codeMode:bit(codeMode==="contract"),contractMode:bit(contractMode==="contract"),
    hitStart:hitStart==="start: 0"?"0":"p",hitEnd:hitEnd==="start"?"p":"p + w",
    eofStart:eofStart==="0"?"0":"p",matchGuard:matchGuard==="<="?"p < p + w":"p ≤ p + w",
    varPrint:varField==="expr.name"?"name":"decimal",numPrint:numField==="expr.name"?"name":"decimal",
    showLeft:showLeft==="left"?"l":"r",showRight:showRight==="right"?"r":"l",
    fields:"f p "+(req==="requires"?"a":"b")+" "+(post==="ensures"?"b":"a")+" expr t",
    nonempty:nonempty==="!functions"?"0 < count xs":"count xs ≡ 0",branchCap,
    sharedExports:bit(sharedExports==="exports"),paramScope:bit(paramScope==="names"),
    requiresRoute:mode(requiresRoute),ensuresRoute:mode(ensuresRoute),
    startNodes,maxNodes,entryStage:stage(entryStage),
    maxValue,resultStage:mode(resultStage),groupStage:stage(groupStage),groupClose:bit(groupClose===")"),
    chainLeft:chainLeft==="left"?"l":"r",chainRight:chainRight==="left"?"l":"r",
    maxGuards,implicationStage:mode(implicationStage),
    enter:bit(enter==="true"),leave:bit(leave==="true"),orderedText:bit(orderedText==="...when,goal"),displayField:displayField,
    debit:debit==="--"?"- 1":"+ 1",branchFirst:bit(yes!=="yes"),branchSecond:bit(no==="no"),
    lessAllowed:bit(branchOps.includes("<")),moreAllowed:bit(branchOps.includes(">")),leafMode:mode(leafMode)
  };


  const kept="kept "+(miss==="true"?"yes":"no")+" old";
  const consumed="fetched "+(hit==="true"?"yes":"no")+" "+(readMode==="inClause"?"mode":bit(readMode==="true"))+" fresh";
  const failure="syntaxAt "+(errorPos==="0"?"0":"atPosition");
  const negate=(test:string,value:boolean)=>test.startsWith("!")?!value:value;
  const flag=(test:boolean)=>test?"yes":"no";
  const fresh=[],declarations=[];
  for(const valid of [false,true]) for(const reservedName of [false,true]) for(const used of [false,true]){
    const rejected=negate(invalid,valid)||negate(reserved,reservedName)||negate(duplicate,used);
    const key=[flag(valid),flag(reservedName),flag(used),"x p"].join(" ");
    declarations.push("declare "+key+" = "+(rejected?"rejected p":"declared x p "+flag(add==="add")+" "+bit(declareMode==="true")));
    fresh.push("declareFresh "+key+" = λ i. "+(valid&&!reservedName&&!used?"declared x p yes 0":"rejected p"));
  }
  const levels=[],dispatch=[];
  const priority=(which:string)=>which==="product"?"high":"low";
  for(const which of ["product","sum"]) for(const [symbol,label] of Object.entries({"+":"plus","-":"minus","*":"times",other:"other"})){
    const accept=symbol!=="other"&&((which===level)===(symbol===operator));
    const expected=which==="product"?symbol==="*":symbol==="+"||symbol==="-";
    const key=priority(which)+" "+label;
    levels.push("eats "+key+" = "+flag(accept));
    dispatch.push("chainSemantics "+key+" c l = (chainFold c l, λ i. "+flag(expected)+")");
  }
  const comparison=[],compare=[];
  for(const [symbol,label] of Object.entries({"<":"lt","≤":"le",">":"gt","≥":"ge","≡":"eq",other:"unknown"})){
    const output="compare (render "+(left==="left"?"l":"r")+") "+label+" (render "+(right==="right"?"r":"l")+")";
    comparison.push("comparison "+label+" l r = "+(ops.includes(symbol)?output:"reject"));
    const spec="compare (showFaithful l i) "+label+" (showFaithful r i)";
    compare.push("comparisonSyntax "+label+" l r = λ i. "+(symbol==="other"?"reject":spec));
  }
  function operand(tag:string,expr:string){
    return tag===reject?"invalid":"parsed "+mode(operandMode)+" ("+expr+")";
  }
  function input(parser:string){return parser==="sum"?"s":parser==="atom"?"a":"p";}
  Object.assign(params,{
    onHit:eq==="!=="?consumed:kept,onMiss:eq==="!=="?kept:consumed,
    expectHit:throwsOn==="!take"?"advanced fresh":failure,
    expectMiss:throwsOn==="!take"?failure:"advanced fresh",
    factor:input(factor),term:input(term),sumLevel:priority(sumLevel),productLevel:priority(productLevel),
    varCase:operand("var","var x"),litCase:operand("num","lit x"),binCase:operand("binary","infixNode l o r"),
    requiresCallback:requiresCallback==="operand(names)"?"restricted e":"parsed 0 e",
    ensuresCallback:mode(ensuresCallback)
  });
  const proof=model.replace("-- DECLARATIONS",declarations.join("\n")).replace("-- FRESH",fresh.join("\n"))
    .replace("-- LEVELS",levels.join("\n")).replace("-- DISPATCH",dispatch.join("\n"))
    .replace("-- COMPARISON",comparison.join("\n")).replace("-- COMPARE",compare.join("\n"))
    .replace(/\$(\w+)/g,(_,key:string)=>{
      const value=params[key];
      assert.ok(value!==undefined,key);
      return value;
    });
  return {proof,entries};
}

export function testParserBodies(source:string,check:Check){
  mutants(source,parser,check,[
    ["SyntaxError(message)",'SyntaxError("")',"syntaxFailure"],
    ["let pos = 0;","let pos = 1;","scannerReady"],
    ["pattern.lastIndex <= pos","pattern.lastIndex < pos","nextBounds"],
    ["show(expr.left)","show(expr.right)","showFaithful"],
    ["if (!functions.length)","if (functions.length)","moduleIntegrity"],
    ["if (token.text !== value)","if (token.text === value)","takeStep"],
    ["if (!take(value))","if (take(value))","expectStep"],
    ["seen.add(name)","seen.delete(name)","declareFresh"],
    ["let nodes = 0;","let nodes = 1;","expressionBudget"],
    ["if (value > 4294967295)","if (value > 4294967294)","atomDomain"],
    ['!== (op === "*")','!== (op === "+")',"chainSemantics"],
    ['chain(atom, "product")','chain(atom, "sum")',"productLevel"],
    ['chain(product, "sum")','chain(atom, "sum")',"sumLevel"],
    ['if (expr.type === "binary")','if (expr.type === "num")',"operandScope"],
    ['inClause = true;','inClause = false;',"clauseIntegrity"],
    ['show(left)+" "+op','show(right)+" "+op',"comparisonSyntax"],
    ["map(c=>c.text)","map(c=>c.op)","displayField"],
    [",yes,no,start};",",yes:no,no,start};","blockBudget"],
    ["() => operand(names)",'() => expression(names,"requires")',"requiresCallback"],
    ['() => expression(names,"ensures")','() => expression(names,"body")',"ensuresCallback"]
  ]);
}
