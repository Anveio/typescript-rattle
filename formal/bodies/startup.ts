// Startup only. Static import edges are recorded in declaration order,
// allowing the independent continuations after top-level await to interleave.
// Builtin imports are trusted. Calls into hooks are checked in hooks.ts.
// The stdin loop itself and its terminal check belong to protocol tests.
import assert from "node:assert/strict";
import {API} from "typescript/async";
import * as ts from "typescript/ast";
import {readModule} from "../../mapper/interface.ts";
import {template,prelude,type Check} from "./lower.ts";

type Table=Record<string,string>;
const modules:Table={interface:"parser",generate:"generate",proof:"prover",runtime:"runtime",index:"driver"};
const fields:Table={bind:"bind",payload_start:"payload",remaining:"remaining",clamp_offset:"clamp",relax_bound:"relax"};
const targets:Table={"./mapper/runtime.ts":"runtime","./spans.rt":"spans","./bounds.rt":"bounds"};
const text=(n:ts.Node)=>n.getText(n.getSourceFile());
function lookup(table:Table,s:string){
  assert.ok(Object.hasOwn(table,s),"Unknown binding "+s);return table[s]!;
}
function literal(n:ts.Node){
  assert.ok(ts.isStringLiteral(n)&&JSON.parse(text(n))===n.text);return n.text;
}
const signatures:Table={
  register:"",
  runtime:"value holds enforce +bind",
  generate:"+diagnostic +transform",
  proof:"fail lookup +lowerBounds +proposition checkDomain theorem +prove +checkAnTT",
  interface:"fail scanner show +readModule",
  index:"mappedSource request handle",
  rules:""
};
const headers:Table={
  register:"node:module=Module node:fs=readFileSync",
  runtime:"node:module=Module node:fs=readFileSync ./interface.ts=readModule",
  generate:"node:fs=readFileSync ./interface.ts=readModule",
  proof:"node:child_process=spawnSync node:fs=mkdirSync,mkdtempSync,rmSync,writeFileSync node:os=tmpdir node:path=join,resolve node:url=fileURLToPath ./interface.ts=readModule",
  index:"./generate.ts=diagnostic,transform ./proof.ts=prove",
  interface:"",rules:""
};
function call(n:ts.Node,fn:string,count:number){
  assert.ok(ts.isCallExpression(n)&&!n.questionDotToken&&!n.typeArguments&&
    text(n.expression)===fn&&n.arguments.length===count,"Expected "+fn);
  return [...n.arguments];
}
function variable(n:ts.Node,mods:string[]=[],kind=ts.NodeFlags.Const){
  assert.ok(ts.isVariableStatement(n)&&n.declarationList.flags===kind&&n.declarationList.declarations.length===1);
  assert.deepEqual((n.modifiers??[]).map(text),mods);
  const d=n.declarationList.declarations[0]!;
  assert.ok(d.initializer);
  return {name:d.name,init:d.initializer};
}
function applied(events:string[]){
  return events.reduceRight((tail,event)=>"("+event+" "+tail+")","t");
}
function dynamic(n:ts.Node,exported=false){
  const {name,init}=variable(n,exported?["export"]:[]);
  assert.ok(ts.isObjectBindingPattern(name)&&ts.isAwaitExpression(init));
  const spec=literal(call(init.expression,"import",1)[0]!);
  const picks=[...name.elements].reduceRight((tail,x)=>{
    assert.ok(!x.initializer&&!x.dotDotDotToken&&x.name&&ts.isIdentifier(x.name)&&
      (!x.propertyName||ts.isIdentifier(x.propertyName)));
    return "(take "+lookup(fields,text(x.propertyName??x.name))+" "+lookup(fields,text(x.name))+" "+tail+")";
  },"none");
  return "awaitModule "+lookup(targets,spec)+" "+picks;
}
function imports(n:ts.ImportDeclaration,links:string[],events:string[]){
  assert.ok(!n.attributes&&!n.modifiers);
  const spec=literal(n.moduleSpecifier),clause=n.importClause;
  if(!clause){assert.equal(spec,"./runtime.ts");events.push("require runtime");return;}
  assert.ok(clause.phaseModifier===undefined);
  if(spec.startsWith("node:"))assert.match(spec,/^node:[a-z_]+$/);
  const names=[];
  if(clause.name){assert.equal(spec,"node:module");names.push(text(clause.name));}
  if(clause.namedBindings){
    assert.ok(spec!=="node:module"&&ts.isNamedImports(clause.namedBindings));
    for(const v of clause.namedBindings.elements){
      assert.ok(!v.propertyName);
      if(!v.isTypeOnly)names.push(text(v.name));
    }
  }
  links.push(spec+"="+names.join(","));
  if(!spec.startsWith("node:")){
    assert.match(spec,/^\.\/\w+\.ts$/);
    events.push("require "+lookup(modules,spec.slice(2,-3)));
  }
}
function hook(n:ts.Node,bun:boolean){
  assert.ok(ts.isExpressionStatement(n));
  const obj=call(n.expression,bun?"Bun.plugin":"Module.registerHooks",1)[0]!;
  assert.ok(ts.isObjectLiteralExpression(obj)&&obj.properties.length===(bun?2:1));
  if(bun){
    const prop=obj.properties[0]!;
    assert.ok(ts.isPropertyAssignment(prop)&&text(prop.name)==="name"&&literal(prop.initializer)==="typescript-rattle");
  }
  const method=obj.properties.at(-1)!;
  assert.ok(ts.isMethodDeclaration(method)&&!method.asteriskToken&&text(method.name)===(bun?"setup":"load")&&!method.modifiers&&method.body);
  return bun?"install plugin":"install node";
}
function block(n:ts.Node,count:number){
  assert.ok(ts.isBlock(n)&&n.statements.length===count);return [...n.statements];
}
function isBun(n:ts.Node){
  assert.ok(ts.isBinaryExpression(n)&&text(n.left)==="typeof Bun"&&literal(n.right)==="undefined");
  const op=text(n.operatorToken);assert.ok(op==="!=="||op==="===");return op==="!==";
}
function registration(n:ts.Node){
  assert.ok(ts.isIfStatement(n)&&!n.elseStatement&&ts.isBinaryExpression(n.expression));
  const cond=n.expression;
  assert.equal(text(cond.operatorToken),"&&");
  const onBun=isBun(cond.left);
  assert.equal(literal(call(cond.right,"import.meta.url.includes",1)[0]!),"/node_modules/");
  const [files,install]=block(n.thenStatement,2);
  const {name,init}=variable(files!);assert.equal(text(name),"files");
  assert.ok(ts.isNewExpression(init)&&text(init.expression)==="Set"&&init.arguments?.length===1);
  const map=init.arguments[0]!;
  assert.ok(ts.isCallExpression(map)&&!map.questionDotToken&&!map.typeArguments&&map.arguments.length===1);
  const list=map.expression;
  assert.ok(ts.isPropertyAccessExpression(list)&&!list.questionDotToken&&text(list.name)==="map"&&
    ts.isArrayLiteralExpression(list.expression)&&ts.isArrowFunction(map.arguments[0]!));
  const paths=[...list.expression.elements].reduceRight((tail,e)=>
    "(file "+lookup(modules,literal(e))+" "+tail+")","end");
  hook(install!,false);
  return {onBun,event:"strip "+paths};
}
function numeric(n:ts.Node){
  const s=text(n);assert.match(s,/^(0|[1-9]\d{0,9})$/);return s;
}
function mask(n:ts.Node):number{
  if(ts.isBinaryExpression(n)){
    assert.equal(text(n.operatorToken),"|");
    return mask(n.left)|mask(n.right);
  }
  const i=Number(numeric(n));assert.ok(i<2147483648);return i;
}
function strings(n:ts.Node):void{
  if(ts.isBinaryExpression(n)){
    assert.equal(text(n.operatorToken),"+");strings(n.left);strings(n.right);
  }else literal(n);
}
function reserved(n:ts.Node){
  assert.ok(ts.isNewExpression(n)&&text(n.expression)==="Set"&&n.arguments?.length===1);
  const split=n.arguments[0]!;
  assert.ok(ts.isCallExpression(split)&&!split.questionDotToken&&split.arguments.length===1&&literal(split.arguments[0]!)===" ");
  const access=split.expression;
  assert.ok(ts.isPropertyAccessExpression(access)&&!access.questionDotToken&&text(access.name)==="split"&&
    ts.isParenthesizedExpression(access.expression));
  strings(access.expression.expression);
}

function compile(unit:string,src:ts.SourceFile,subs:Table){
  const events:string[]=[],links:string[]=[],functions:string[]=[],body:ts.Statement[]=[];
  for(const n of src.statements){
    if(ts.isImportDeclaration(n)){imports(n,links,events);continue;}
    if(ts.isTypeAliasDeclaration(n))continue;
    if(ts.isFunctionDeclaration(n)){
      assert.ok(n.name&&n.body&&!n.asteriskToken);
      const mods=(n.modifiers??[]).map(text).join(" ");
      assert.ok(mods===""||mods==="export");
      functions.push((mods?"+":"")+text(n.name));continue;
    }
    body.push(n);
  }
  assert.equal(links.join(" "),headers[unit],"Invalid runtime imports in "+unit);
  assert.equal(functions.join(" "),signatures[unit],"Invalid functions in "+unit);
  const constant=(at:number,id:string)=>{
    const {name,init}=variable(body[at]!);assert.equal(text(name),id);return init;
  };
  switch(unit){
    case "register":{
      assert.equal(body.length,2);
      const {onBun,event}=registration(body[0]!);
      const boot=dynamic(body[1]!,true);
      for(const bun of [true,false])for(const installed of [true,false]){
        const active=bun===onBun&&installed;
        subs["reg"+(bun?"Y":"N")+(installed?"Y":"N")]=applied([...events,...(active?[event]:[]),boot]);
      }
      return;
    }
    case "runtime":{
      assert.equal(body.length,2);
      const max=text(constant(0,"MAX"));assert.match(max,/^(0|[1-9]\d{0,9})n$/);subs.max=max.slice(0,-1);
      const n=body[1]!;
      assert.ok(ts.isIfStatement(n)&&n.elseStatement);
      const bun=isBun(n.expression);
      const pos=hook(block(n.thenStatement,1)[0]!,true),neg=hook(block(n.elseStatement,1)[0]!,false);
      subs.runtimeBun=applied([...events,bun?pos:neg]);
      subs.runtimeNode=applied([...events,bun?neg:pos]);
      return;
    }
    case "generate":{
      assert.equal(body.length,3);
      const order=new Set<string>();
      for(const statement of body){
        const {name,init}=variable(statement);
        if(ts.isObjectBindingPattern(name)){
          order.add("import");events.push(dynamic(statement));
        }else if(text(name)==="rules"){
          const [url,encoding]=call(init,"readFileSync",2);
          assert.equal(text(url!),'new URL("rules.ts", import.meta.url)');
          assert.equal(literal(encoding!),"utf8");
          order.add("rules");events.push("readRules");
        }else{
          assert.equal(text(name),"identifierFeatures");order.add("features");subs.mask=String(mask(init));
        }
      }
      assert.equal(order.size,3);break;
    }
    case "proof":{
      assert.equal(body.length,4);
      events.push(dynamic(body[0]!));
      assert.ok(ts.isNoSubstitutionTemplateLiteral(constant(1,"prelude")));
      assert.ok(ts.isStringLiteral(constant(2,"project")));
      subs.maximum=numeric(constant(3,"maximum"));break;
    }
    case "index":{
      assert.equal(body.length,4);
      events.push(dynamic(body[0]!));
      const {name,init}=variable(body[1]!,[],ts.NodeFlags.Let);
      assert.equal(text(name),"pending");
      events.push("allocate "+numeric(call(init,"Buffer.alloc",1)[0]!));
      const loop=body[2]!;
      assert.ok(ts.isForOfStatement(loop)&&loop.awaitModifier&&text(loop.initializer)==="const chunk"&&
        text(loop.expression)==="process.stdin"&&ts.isBlock(loop.statement));
      events.push("stdin");
      assert.equal(text(body[3]!),'if (pending.length) throw new Error("Incomplete mapper frame");');
      break;
    }
    case "interface":{
      assert.equal(body.length,3);
      reserved(constant(0,"reserved"));
      assert.ok(ts.isRegularExpressionLiteral(constant(1,"identifier")));
      assert.ok(ts.isRegularExpressionLiteral(constant(2,"decimal")));break;
    }
    case "rules": assert.equal(body.length,0);break;
    default:throw Error("Unsupported startup site");
  }
  subs[unit]=applied(events);
}
export async function startup(sources:Record<string,string>):Promise<{proof:string}>{
  // The source parser recovers actual dynamic module exports. Exact slots
  // in generateOrder, mainOrder and proofOrder select those bindings.
  assert.deepEqual(readModule(sources["mapper/spans.rt"]!).map(f=>f.name),["payload_start","remaining","clamp_offset"]);
  assert.deepEqual(readModule(sources["mapper/bounds.rt"]!).map(f=>f.name),["relax_bound"]);
  const subs:Table=Object.create(null),api=new API();
  try{
    for(const unit of Object.keys(signatures)){
      const path=unit==="register"?"register.ts":"mapper/"+unit+".ts";
      const source=sources[path];assert.ok(source);
      const result=await api.transpileModule(source,{fileName:path,reportDiagnostics:true});
      assert.deepEqual(result.diagnostics??[],[]);
      const lease=await api.createSourceFile(path,source);
      try{compile(unit,lease.sourceFile,subs);}finally{await lease.dispose();}
    }
  }finally{await api.close();}
  const proof=prelude+template("startup.antt.in").replace(/\$(\w+)/g,(_,key:string)=>lookup(subs,key));
  return {proof};
}

export async function testStartup(sources:Record<string,string>,check:Check){
  const {proof}=await startup(sources);
  function change(path:string,before:string,after:string){
    const source=sources[path]!;
    assert.equal(source.split(before).length,2,before);
    return {...sources,[path]:source.replace(before,after)};
  }
  for(const [path,before,after,goal] of [
    ["mapper/runtime.ts",'typeof Bun !==','typeof Bun ===',"runtimeHook"],
    ["register.ts",'typeof Bun ===','typeof Bun !==',"stripFirst"],
    ["register.ts",'"proof","runtime"','"proof","proof"',"stripFirst"],
    ["register.ts","{bind} = await","{remaining:bind} = await","stripFirst"],
    ["mapper/generate.ts",'import "./runtime.ts";',"","loaderBeforeImports"],
    ["mapper/proof.ts",'import "./runtime.ts";',"","loaderBeforeImports"],
    ["mapper/index.ts",'import "./runtime.ts";',"","loaderBeforeImports"],
    ["mapper/generate.ts","{clamp_offset, remaining}","{remaining:clamp_offset, remaining}","generateOrder"],
    ["mapper/proof.ts",'"./bounds.rt"','"./spans.rt"',"proofOrder"],
    ["mapper/index.ts","Buffer.alloc(0)","Buffer.alloc(1)","mainOrder"],
    ["mapper/generate.ts","1 | 2 | 8 | 64","1 | 2 | 8","config"]
  ] as const){
    const changed=await startup(change(path,before,after));
    assert.notEqual(changed.proof,proof);
    assert.throws(()=>check(changed.proof),new RegExp("\\b"+goal+"\\b"));
  }
  for(const [path,before,after] of [
    ["mapper/interface.ts","new Set((","new Set((effect() + "],
    ["mapper/rules.ts","type Digit =","effect(); type Digit ="],
    ["mapper/proof.ts","import {spawnSync}","import {execSync as spawnSync}"],
    ["mapper/runtime.ts",'name: "typescript-rattle"','name: effect()'],
    ["register.ts",'Module.registerHooks({','effect(); Module.registerHooks({'],
    ["mapper/generate.ts",'new URL("rules.ts"','new URL("other.ts"'],
    ["mapper/index.ts","process.stdin","other.stdin"]
  ] as const)await assert.rejects(startup(change(path,before,after)),assert.AssertionError);
}
