// Lower complete, first-order effects and callback captures to ordered
// command trees. Any unknown statement, optional call or receiver is fatal.
import assert from "node:assert/strict";
import * as ts from "typescript/ast";
import {API} from "typescript/async";
import {prelude,template,type Bundle,type Check,type Entry} from "./lower.ts";

const file="mapper/runtime.ts",boot="register.ts";
type Fn=ts.FunctionDeclaration|ts.MethodDeclaration|ts.ArrowFunction;
type Vars=Record<string,string>;
const text=(node:ts.Node)=>node.getText(node.getSourceFile());
function word(s:string){
  return s.split("").reduceRight((tail,c)=>"(ch "+c.charCodeAt(0)+" "+tail+")","empty");
}
function str(n:ts.Node){
  assert.ok(ts.isStringLiteral(n));
  assert.equal(JSON.parse(text(n)),n.text);
  return word(n.text);
}
function pick(n:ts.Node,choices:Vars){
  const s=text(n);
  assert.ok(Object.hasOwn(choices,s),"Unsupported expression "+s);
  return choices[s]!;
}
const bit=(n:ts.Node)=>pick(n,{true:"yes",false:"no"});
function call(n:ts.Node,name:string,count:number) {
  assert.ok(ts.isCallExpression(n)&&!n.questionDotToken&&!n.typeArguments&&
    text(n.expression)===name&&n.arguments.length===count,"Expected call to "+name);
  return [...n.arguments];
}
function parameters(n:Fn,name:string,args:string[]){
  assert.equal(ts.isArrowFunction(n)?"":n.name&&text(n.name),name);
  assert.ok(!n.asteriskToken&&!n.typeParameters);
  assert.deepEqual((n.modifiers??[]).map(text),name==="bind"?["export"]:[]);
  assert.deepEqual(n.parameters.map(p=>{
    assert.ok(!p.modifiers&&!p.questionToken&&!p.initializer);
    return (p.dotDotDotToken?"...":"")+text(p.name);
  }),args);
}
function block(n:ts.Node,count:number){
  assert.ok(ts.isBlock(n)&&n.statements.length===count);
  return [...n.statements];
}
function ret(n:ts.Node){
  assert.ok(ts.isReturnStatement(n)&&n.expression);
  return n.expression;
}
function expr(n:ts.Node){assert.ok(ts.isExpressionStatement(n));return n.expression;}
function init(n:ts.Node,name:string){
  assert.ok(ts.isVariableStatement(n)&&!n.modifiers&&n.declarationList.flags===ts.NodeFlags.Const&&
    n.declarationList.declarations.length===1);
  const d=n.declarationList.declarations[0]!;
  assert.ok(text(d.name)===name&&d.initializer);
  return d.initializer;
}
function props(n:ts.Node,...names:string[]){
  assert.ok(ts.isObjectLiteralExpression(n)&&n.properties.length===names.length);
  return n.properties.map((p,i)=>{
    assert.ok(!ts.isSpreadAssignment(p)&&text(p.name)===names[i]);
    if(ts.isMethodDeclaration(p))return p;
    if(ts.isShorthandPropertyAssignment(p)){assert.equal(text(p),names[i]);return p.name;}
    assert.ok(ts.isPropertyAssignment(p));return p.initializer;
  });
}
function parts(n:ts.Node,count:number){
  const xs=[];
  while(ts.isBinaryExpression(n)&&n.operatorToken.kind===ts.SyntaxKind.PlusToken){
    xs.unshift(n.right);n=n.left;
  }
  assert.equal(xs.unshift(n),count);
  return xs;
}
function branch(n:ts.Node){
  assert.ok(ts.isIfStatement(n)&&!n.elseStatement);return n;
}
function error(n:ts.Node,count:number){
  assert.ok(ts.isThrowStatement(n)&&ts.isNewExpression(n.expression));
  const e=n.expression;
  assert.ok(!e.typeArguments&&text(e.expression)==="RangeError"&&e.arguments?.length===1);
  return parts(e.arguments[0]!,count);
}
function loop(n:ts.Node,index:string,count:number){
  assert.ok(ts.isForOfStatement(n)&&!n.awaitModifier&&text(n.initializer)===index);
  return block(n.statement,count);
}
function polarity(e:ts.Node,operation:(n:ts.Node)=>void,fail:string,pass:string){
  if(ts.isPrefixUnaryExpression(e)){
    assert.equal(e.operator,ts.SyntaxKind.ExclamationToken);
    operation(e.operand);return [fail,pass] as const;
  }
  operation(e);return [pass,fail] as const;
}
function enforce(n:ts.Node){
  const [xs,e,tag]=call(expr(n),"enforce",3);
  assert.equal(text(e!),"env");
  return [pick(xs!,{"fn.requires":"pre","fn.ensures":"post"}),str(tag!)] as const;
}
function inputs(n:ts.Node,s:Vars){
  assert.ok(ts.isFunctionDeclaration(n)&&n.body);
  parameters(n,"inputs",["args"]);
  const [guard,map,it,en,out]=block(n.body,5);
  const {expression:g,thenStatement:bad}=branch(guard!);
  assert.ok(ts.isBinaryExpression(g)&&text(g.operatorToken)==="||"&&ts.isBinaryExpression(g.left));
  assert.equal(text(g.left.left),"args.length");
  assert.equal(text(g.left.right),"fn.params.length");
  const neq=pick(g.left.operatorToken,{"!==":"yes","===":"no"});
  const validate="validate a (λ b. validateArgs b f a m xs)";
  s.unequal=neq==="yes"?"failArgs m":validate;
  s.equal=neq==="yes"?validate:"failArgs m";
  [s.invalid,s.valid]=polarity(g.right,e=>{
    const fn=call(e,"args.every",1)[0]!;
    assert.ok(ts.isArrowFunction(fn));parameters(fn,"",["n"]);
    // The numeric predicate is lowered and proved in predicates.ts.
    assert.equal(text(fn.body),"Number.isInteger(n) && n >= 0 && n <= 4294967295");
  },"failArgs m","make f a xs");
  const [start,m,end]=error(block(bad,1)[0]!,3);
  assert.equal(text(m!),"fn.params.length");s.badStart=str(start!);s.badEnd=str(end!);
  assert.equal(text(init(map!,"env")),"new Map<string, bigint>()");
  const [fetch,missing,save]=loop(it!,"const [index, param]",3);
  assert.ok(it&&ts.isForOfStatement(it));call(it.expression,"fn.params.entries",0);
  const access=init(fetch!,"arg");
  assert.ok(ts.isElementAccessExpression(access)&&!access.questionDotToken&&text(access.expression)==="args");
  s.argIndex=pick(access.argumentExpression,{index:"i",0:"0"});
  const test=branch(missing!);assert.equal(text(test.expression),"arg === undefined");
  const [msg,key]=error(test.thenStatement,2);
  assert.equal(text(key!),"param.name");s.missing=str(msg!);
  const [k,v]=call(expr(save!),"env.set",2);
  s.key=ts.isStringLiteral(k!)?str(k!):pick(k!,{"param.name":"k"});
  s.val=pick(call(v!,"BigInt",1)[0]!,{arg:"v",0:"0"});
  [s.pre,s.preTag]=enforce(en!);
  assert.equal(text(ret(out!)),"env");
}
function freeze(n:ts.Node){
  assert.ok(ts.isCallExpression(n));
  return [pick(n.expression,{"Object.freeze":"yes","Object.seal":"no"}),call(n,text(n.expression),1)[0]!] as const;
}
function bind(n:Fn,s:Vars){
  assert.ok(ts.isFunctionDeclaration(n)&&n.body);
  parameters(n,"bind",["fn"]);
  const [validate,invoke,expose]=block(n.body,3);
  inputs(validate!,s);
  assert.ok(invoke&&ts.isFunctionDeclaration(invoke)&&invoke.body);
  parameters(invoke,"call",["...args"]);
  const [entry,calc,store,ensures,returned]=block(invoke.body,5);
  assert.equal(text(call(init(entry!,"env"),"inputs",1)[0]!),"args");
  const [body,env,checked]=call(init(calc!,"answer"),"value",3);
  assert.deepEqual([text(body!),text(env!)],["fn.body","env"]);
  s.checked=bit(checked!);
  const [key,v]=call(expr(store!),"env.set",2);
  s.resultKey=str(key!);s.stored=pick(v!,{answer:"v",0:"0"});
  [s.post,s.postTag]=enforce(ensures!);
  s.returned=pick(call(ret(returned!),"Number",1)[0]!,{answer:"v",0:"0"});
  const [frozen,assign]=freeze(ret(expose!));s.frozen=frozen;
  const [target,fields]=call(assign,"Object.assign",2);
  assert.equal(text(target!),"call");
  const [join,check]=props(fields!,"requires","check");
  assert.ok(join&&ts.isCallExpression(join)&&!join.questionDotToken&&!join.typeArguments&&join.arguments.length===1);
  s.sep=str(join.arguments[0]!);
  const access=join.expression;
  assert.ok(ts.isPropertyAccessExpression(access)&&!access.questionDotToken&&text(access.name)==="join");
  const map=access.expression;assert.ok(ts.isCallExpression(map));
  s.metadata=pick(map.expression,{"fn.requires.map":"ps","fn.ensures.map":"qs"});
  const projection=call(map,text(map.expression),1)[0]!;
  assert.ok(ts.isArrowFunction(projection));parameters(projection,"",["c"]);
  s.projection=pick(projection.body,{"c.text":"w",'""':"empty"});
  assert.ok(check&&ts.isMethodDeclaration(check)&&check.body);
  parameters(check,"check",["...args"]);
  const [verify,result]=block(check.body,2);
  assert.equal(text(call(expr(verify!),"inputs",1)[0]!),"args");
  const [seal,what]=freeze(ret(result!));assert.equal(text(what),"args");
  s.check="inputs f a (λ e. freezeArgs "+seal+" a)";
}

function read(n:ts.Node,resource:string){
  const [path,encoding]=call(n,"readFileSync",2);
  assert.equal(text(path!),resource);return str(encoding!);
}
function setup(n:Fn,s:Vars){
  assert.ok(ts.isMethodDeclaration(n)&&n.body);
  parameters(n,"setup",["build"]);
  const [options,callback]=call(expr(block(n.body,1)[0]!),"build.onLoad",2);
  const [filter,ns]=props(options!,"filter","namespace");
  assert.ok(filter&&ts.isRegularExpressionLiteral(filter));
  s.filter=pick(filter,{"/\\.rt$/":word(".rt"),"/\\.ts$/":word(".ts")});
  s.namespace=str(ns!);
  assert.ok(callback&&ts.isArrowFunction(callback));parameters(callback,"",["{ path }"]);
  const [parse,out]=block(callback.body,2);
  s.bunEncoding=read(call(init(parse!,"functions"),"readModule",1)[0]!,"path");
  const [loader,exports]=props(ret(out!),"loader","exports");
  s.loader=str(loader!);
  const map=call(exports!,"Object.fromEntries",1)[0]!;
  const project=call(map,"functions.map",1)[0]!;
  assert.ok(ts.isArrowFunction(project));parameters(project,"",["fn"]);
  const pair=project.body;
  assert.ok(ts.isArrayLiteralExpression(pair)&&pair.elements.length===2);
  s.entryName=pick(pair.elements[0]!,{"fn.name":"name",'""':"empty"});
  assert.equal(text(call(pair.elements[1]!,"bind",1)[0]!),"fn");
}
function load(n:Fn,s:Vars,bootstrap:boolean){
  assert.ok(ts.isMethodDeclaration(n)&&n.body);
  parameters(n,"load",["url","context","next"]);
  const statements=block(n.body,bootstrap?3:5);
  const guard=branch(statements[0]!);
  assert.deepEqual(call(ret(guard.thenStatement),"next",2).map(text),["url","context"]);
  const [format,short,source]=props(ret(statements.at(-1)!),"format","shortCircuit","source");
  const test=guard.expression;
  if(bootstrap){
    [s.notListed,s.listed]=polarity(test,e=>assert.equal(text(call(e,"files.has",1)[0]!),"url"),"next u c","transpile u");
    const [data,opts]=call(init(statements[1]!,"source"),"Module.stripTypeScriptTypes",2);
    s.stripEncoding=read(data!,"new URL(url)");
    s.origin=pick(props(opts!,"sourceUrl")[0]!,{url:"u",'""':"empty"});
    s.stripFormat=str(format!);s.stop=bit(short!);assert.equal(text(source!),"source");
    return;
  }
  assert.ok(ts.isBinaryExpression(test)&&text(test.operatorToken)==="||");
  [s.otherScheme,s.fileScheme]=polarity(test.left,e=>{
    assert.equal(text(call(e,"url.startsWith",1)[0]!),'"file:"');
  },"next u c","inspect u (λ b. nodePath b u r c)");
  [s.otherPath,s.targetPath]=polarity(test.right,e=>{
    assert.equal(text(call(e,"new URL(url).pathname.endsWith",1)[0]!),'".rt"');
  },"next u c","load u r");
  s.nodeEncoding=read(call(init(statements[1]!,"functions"),"readModule",1)[0]!,"new URL(url)");
  const lines=init(statements[2]!,"lines");
  assert.ok(ts.isArrayLiteralExpression(lines)&&lines.elements.length===1);
  const [intro,r,close]=parts(lines.elements[0]!,3);
  assert.equal(text(call(r!,"JSON.stringify",1)[0]!),"import.meta.url");
  s.intro=str(intro!);s.introEnd=str(close!);
  const each=statements[3]!;
  const [push]=loop(each,"const [i, fn]",1);
  assert.ok(ts.isForOfStatement(each));call(each.expression,"functions.entries",0);
  const [decl,alias]=call(expr(push!),"lines.push",2);
  const [start,i,middle,f,end]=parts(decl!,5);
  assert.equal(text(call(f!,"JSON.stringify",1)[0]!),"fn");
  s.start=str(start!);s.declIndex=pick(i!,{i:"n",0:"0"});s.middle=str(middle!);s.end=str(end!);
  const [exp,j,as,name,finish]=parts(alias!,5);
  assert.equal(text(call(name!,"JSON.stringify",1)[0]!),"fn.name");
  s.export=str(exp!);s.aliasIndex=pick(j!,{i:"n",0:"0"});s.as=str(as!);s.aliasEnd=str(finish!);
  s.format=str(format!);s.short=bit(short!);s.delimiter=str(call(source!,"lines.join",1)[0]!);
}
function resolve(n:Fn,s:Vars){
  assert.ok(ts.isArrowFunction(n));parameters(n,"",["name"]);
  const e=n.body;
  assert.ok(ts.isPropertyAccessExpression(e)&&!e.questionDotToken&&text(e.name)==="href");
  const url=e.expression;
  assert.ok(ts.isNewExpression(url)&&text(url.expression)==="URL"&&!url.typeArguments&&url.arguments?.length===2);
  assert.equal(text(url.arguments[1]!),"import.meta.url");
  const [prefix,name,extension]=parts(url.arguments[0]!,3);
  assert.equal(text(name!),"name");s.prefix=str(prefix!);s.extension=str(extension!);
}

const stable="Stable parsed records, standard JS collections and builtins, dense rest arrays, numeric predicate as separately checked. Command exceptions abort immediately.";
const host="Stable host handles, standard URL, JSON, collections and string operations, finite parsed records. Host calls are opaque and failures abort.";
const entries:Entry[]=[
  {file,line:64,goal:"bindAgreement",contract:"Expose a frozen function capturing fn with its matching check closure and ordered requires text joined by &&.",assumes:stable},
  {file,line:65,goal:"inputsOrder",contract:"Reject wrong arity before validation, reject invalid arguments, then bind each indexed BigInt to its parameter in order and enforce requires on that map.",assumes:stable},
  {file,line:79,goal:"callOrder",contract:"After inputs, evaluate in checked mode using the same map, set result, enforce ensures and only then convert that answer to Number.",assumes:stable},
  {file,line:88,goal:"checkOrder",contract:"Run inputs on the rest array, freezing and returning that array only upon success.",assumes:stable},
  {file,line:95,goal:"setupOrder",contract:"Install the callback once on the given build with file namespace and .rt suffix filter.",assumes:host},
  {file,line:96,goal:"bunOrder",contract:"Read the supplied path as UTF-8 and parse. Bind in order and pass every name and bound result to the object loader.",assumes:host},
  {file,line:104,goal:"nodeOrder",contract:"Forward other URLs with context. For matching file URLs read, parse and return a short-circuit module with bind import and indexed declaration/export tokens in order.",assumes:host},
  {file:boot,line:8,goal:"relativeName",contract:"Resolve each mapper TypeScript path relative to the registering module URL.",assumes:host},
  {file:boot,line:10,goal:"bootstrapOrder",contract:"Forward nonmembers with context. For members, read, strip types with the original source URL and return a short-circuit module.",assumes:host}
];
export async function hooks(sources:Record<string,string>):Promise<Bundle>{
  const api=new API(),s:Vars=Object.create(null);
  try{
    for(const path of [file,boot]){
      const source=sources[path];assert.ok(source);
      const result=await api.transpileModule(source,{fileName:path,reportDiagnostics:true});
      assert.deepEqual(result.diagnostics??[],[]);
      const lease=await api.createSourceFile(path,source);
      try{
        const src=lease.sourceFile;
        const nodes=new Map<number,Fn>();
        function walk(n:ts.Node){
          if(ts.isFunctionDeclaration(n)||ts.isMethodDeclaration(n)||ts.isArrowFunction(n)){
            const line=src.getLineAndCharacterOfPosition(n.getStart(src)).line+1;
            assert.ok(!nodes.has(line));nodes.set(line,n);
          }
          n.forEachChild(walk);
        }
        walk(src);
        if(path===file){
          bind(nodes.get(64)!,s);setup(nodes.get(95)!,s);load(nodes.get(104)!,s,false);
        }else{
          resolve(nodes.get(8)!,s);load(nodes.get(10)!,s,true);
        }
      }finally{await lease.dispose();}
    }
  }finally{await api.close();}
  const proof=prelude+template("hooks.antt.in")
    .replace(/\[\[([^\]]*)\]\]/g,(_,literal:string)=>word(literal.replaceAll("\\n","\n")))
    .replace(/\$(\w+)/g,(_,key:string)=>{assert.ok(Object.hasOwn(s,key),key);return s[key]!;});
  return {proof,entries};
}

export async function testHooks(sources:Record<string,string>,check:Check){
  const original=(await hooks(sources)).proof;
  for(const [path,before,after,goal] of [
    [file,"Object.freeze(Object.assign","Object.seal(Object.assign","bindAgreement"],
    [file,'" && "','" || "',"tailOK"],
    [file,"args.length !==","args.length ===","inputsOrder"],
    [file,"args[index]","args[0]","fillCorrect"],
    [file,"fn.body, env, true","fn.body, env, false","callOrder"],
    [file,"Object.freeze(args)","Object.seal(args)","checkOrder"],
    [file,'namespace: "file"','namespace: "other"',"setupOrder"],
    [file,'loader: "object"','loader: "text"',"bunOrder"],
    [file,'[fn.name, bind(fn)]','["", bind(fn)]',"mapOrder"],
    [file,'!url.startsWith','url.startsWith',"nodeOrder"],
    [file,'"export { f" + i','"export { f" + 0',"rendering"],
    [boot,'+name+".ts"','+name+".js"',"relativeName"],
    [boot,"!files.has","files.has","bootstrapOrder"]
  ] as const){
    const source=sources[path]!;
    assert.equal(source.split(before).length,2,before);
    const changed=(await hooks({...sources,[path]:source.replace(before,after)})).proof;
    assert.notEqual(changed,original,goal);
    assert.throws(()=>check(changed),new RegExp("\\b"+goal+"\\b"),goal);
  }
  for(const [path,before,after] of [
    [file,"value(fn.body, env, true)","value(env, fn.body, true)"],
    [file,"build.onLoad(","other.onLoad("],
    [file,"return Number(answer)","effect(); return Number(answer)"],
    [boot,"next(url,context)","next(context,url)"]
  ] as const){
    const source=sources[path]!;assert.equal(source.split(before).length,2,before);
    await assert.rejects(hooks({...sources,[path]:source.replace(before,after)}),assert.AssertionError);
  }
}
