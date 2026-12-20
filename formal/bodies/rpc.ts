// Abstract interpreter for the mapper request decoder and method dispatch.
// The only observations of arbitrary JSON fields here are presence, typeof,
// truthiness and equality to null. Reads of unknown keys, coercions and
// implicit effects are refused. Payloads survive in the result as variables.
import assert from "node:assert/strict";
import {API} from "typescript/async";
import * as ts from "typescript/ast";
import {prelude,type Bundle,type Check} from "./lower.ts";

const file="mapper/index.ts";
type Tag="absent"|"nil"|"zero"|"number"|"empty"|"text"|"no"|"yes"|"object";
const tags:Tag[]=["absent","nil","zero","number","empty","text","no","yes","object"];
type Value={tag:Tag;slot:string;fields?:Record<string,Value>};
const missing:Value={tag:"absent",slot:"none"};
const nil:Value={tag:"nil",slot:"nullValue"};
const value=(tag:Tag,slot:string):Value=>tag==="absent"?missing:tag==="nil"?nil:{tag,slot};
function truth(v:Value){return !["absent","nil","zero","empty","no"].includes(v.tag);}
function kind(v:Value){
  switch(v.tag){
    case "nil":case "object":return "object";
    case "text":case "empty":return "string";
    case "number":case "zero":return "number";
    case "no":case "yes":return "boolean";
    default:return "undefined";
  }
}
const syntax=(n:ts.Node)=>n.getText(n.getSourceFile());
function field(v:Value,k:string):Value{
  assert.ok(v.tag==="object"&&v.fields&&Object.hasOwn(v.fields,k),"Unsafe or unsupported property read "+k);
  return v.fields[k]!;
}
type Env=Record<string,Value>;
function read(e:ts.Expression,env:Env):Value{
  if(e.kind===ts.SyntaxKind.NullKeyword)return nil;
  if(ts.isIdentifier(e)) {
    if(e.text==="undefined")return missing;
    assert.ok(Object.hasOwn(env,e.text),e.text);
    return env[e.text]!;
  }
  if(ts.isPropertyAccessExpression(e)&&!e.questionDotToken)return field(read(e.expression,env),syntax(e.name));
  if(ts.isConditionalExpression(e))return read(test(e.condition,env)?e.whenTrue:e.whenFalse,env);
  throw Error("Unsupported field expression "+syntax(e));
}
function test(e:ts.Expression,env:Env):boolean {
  if(ts.isParenthesizedExpression(e))return test(e.expression,env);
  if(ts.isPrefixUnaryExpression(e)&&e.operator===ts.SyntaxKind.ExclamationToken)return !test(e.operand,env);
  if(ts.isBinaryExpression(e)){
    const op=e.operatorToken.kind;
    if(op===ts.SyntaxKind.BarBarToken)return test(e.left,env)||test(e.right,env);
    if(op===ts.SyntaxKind.AmpersandAmpersandToken)return test(e.left,env)&&test(e.right,env);
    if(op===ts.SyntaxKind.InKeyword&&ts.isStringLiteral(e.left))return field(read(e.right,env),e.left.text).tag!=="absent";
    assert.ok(op===ts.SyntaxKind.ExclamationEqualsEqualsToken||op===ts.SyntaxKind.EqualsEqualsEqualsToken);
    let eq:boolean;
    if(ts.isTypeOfExpression(e.left)&&ts.isStringLiteral(e.right))eq=kind(read(e.left.expression,env))===e.right.text;
    else {
      assert.equal(e.right.kind,ts.SyntaxKind.NullKeyword);
      eq=read(e.left,env).tag==="nil";
    }
    return op===ts.SyntaxKind.ExclamationEqualsEqualsToken?!eq:eq;
  }
  return truth(read(e,env));
}
const errors=new Map([
  ['new Error("Missing mapper method")',"methodError"],
  ['new Error("Unexpected request ID")',"idError"],
  ['new Error("Expected source content")',"contentError"],
  ['new Error("Unknown method "+method)',"routeError m"]
]);
function exec(statements:readonly ts.Statement[],env:Env):string {
  for(const stmt of statements) {
    if(ts.isVariableStatement(stmt)){
      const list=stmt.declarationList;
      assert.ok(!stmt.modifiers&&(list.flags&ts.NodeFlags.BlockScoped)===ts.NodeFlags.Const&&list.declarations.length===1);
      const d=list.declarations[0]!;
      assert.ok(ts.isIdentifier(d.name)&&d.name.text==="id"&&d.initializer&&!Object.hasOwn(env,"id"));
      env.id=read(d.initializer,env);
    }else if(ts.isIfStatement(stmt)){
      assert.ok(!stmt.elseStatement&&ts.isThrowStatement(stmt.thenStatement));
      if(test(stmt.expression,env))return exec([stmt.thenStatement],env);
    }else if(ts.isThrowStatement(stmt)){
      const kind=errors.get(syntax(stmt.expression));
      assert.ok(kind,"Unrecognized error");
      return kind;
    }else if(ts.isReturnStatement(stmt)&&stmt.expression){
      const e=stmt.expression;
      assert.equal(stmt,statements.at(-1),"Unmodeled dead statements");
      if(ts.isObjectLiteralExpression(e)){
        const result=new Map<string,string>();
        for(const p of e.properties){
          assert.ok(ts.isPropertyAssignment(p)||ts.isShorthandPropertyAssignment(p));
          assert.ok(ts.isIdentifier(p.name)&&!result.has(p.name.text));
          const init=ts.isShorthandPropertyAssignment(p)?p.name:p.initializer;
          if(ts.isShorthandPropertyAssignment(p))assert.ok(!p.objectAssignmentInitializer);
          result.set(p.name.text,ts.isStringLiteral(init)?JSON.stringify(init.text):read(init,env).slot);
        }
        if(result.size===0)return "opened";
        if(result.size===2){
          assert.ok(result.has("positionEncoding")&&result.has("diagnosticSource"));
          return result.get("positionEncoding")==='"utf-16"'&&result.get("diagnosticSource")==='"rattle"'?"initialized":"badHello";
        }
        assert.deepEqual([...result.keys()],["id","method","params"]);
        return "delivered "+[...result.values()].join(" ");
      }
      if(e.kind===ts.SyntaxKind.NullKeyword)return "closed";
      assert.ok(ts.isCallExpression(e)&&!e.questionDotToken&&!e.typeArguments&&e.arguments.length===1);
      const target=syntax(e.expression);
      assert.ok(target==="mappedSource"||target==="transform");
      return (target==="mappedSource"?"map ":"skip ")+read(e.arguments[0]!,env).slot;
    }else throw Error("Unsupported RPC statement "+syntax(stmt));
  }
  throw Error("Missing return or throw");
}

const domain=`
pub data Payload : Type 0 where
  nullValue none : Payload
  dataVal : ℕ → Payload
pub data Observation : Type 0 where
  methodError idError contentError initialized badHello opened closed : Observation
  delivered : Payload → Payload → Payload → Observation
  map skip routeError : Payload → Observation
`;
const methodNames=["initialize","openProject","closeProject","transform"];
const arbitrary=(tag:Tag,s:string)=>value(tag,s);
// Keep original fields symbolically distinct. AnTT checks the equations
// for all payloads (including strings, arrays and objects) in every class.
function obligation(goal:string,rows:[string,string][]) {
  return rows.map(([got,spec],i)=>{
    const name=i===0?goal:goal+"Case"+i;
    return "pub "+name+" : (m d p c : Payload) → "+got+" ≡ "+spec+"\n"+
        name+" m d p c = λ k. "+spec+"\n";
  }).join("\n");
}
export async function rpc(sources:Record<string,string>):Promise<Bundle>{
  const api=new API();
  try{
    const code=sources[file]!;
    const result=await api.transpileModule(code,{fileName:file,reportDiagnostics:true});
    assert.deepEqual(result.diagnostics??[],[]);
    const lease=await api.createSourceFile(file,code);
    try{
      const root=lease.sourceFile;
      function body(name:string,line:number,parameter:string) {
        const decls=root.statements.filter(ts.isFunctionDeclaration).filter(d=>d.name?.text===name);
        assert.equal(decls.length,1);
        const fn=decls[0]!;
        assert.equal(1+root.getLineAndCharacterOfPosition(fn.getStart(root)).line,line);
        assert.ok(!fn.modifiers&&!fn.asteriskToken&&!fn.typeParameters&&fn.body&&fn.parameters.length===1);
        assert.equal(syntax(fn.parameters[0]!),parameter);
        return fn.body.statements;
      }
      const decoder=body("request",18,"value: unknown");
      const [sw,...rest]=body("handle",27,"{method,params}: Request");
      assert.ok(!rest.length&&sw&&ts.isSwitchStatement(sw)&&syntax(sw.expression)==="method");
      const routes=new Map<string,readonly ts.Statement[]>();
      let fallback:readonly ts.Statement[]|undefined;
      for(const arm of sw.caseBlock.clauses){
        if(ts.isDefaultClause(arm)){assert.ok(!fallback);fallback=arm.statements;}
        else {
          assert.ok(ts.isStringLiteral(arm.expression)&&!routes.has(arm.expression.text));
          routes.set(arm.expression.text,arm.statements);
        }
      }
      assert.ok(fallback);
      const decode:[string,string][]=[],dispatch:[string,string][]=[];
      for(const tag of tags)if(tag!=="object"){
        decode.push([exec(decoder,{value:arbitrary(tag,"m")}),"methodError"]);
      }
      for(const method of tags) for(const id of tags) for(const has of [false,true]){
        const input:Value={tag:"object",slot:"c",fields:{
          method:arbitrary(method,"m"),id:arbitrary(id,"d"),params:has?arbitrary("object","p"):missing
        }};
        const expected=!["text","empty"].includes(method)?"methodError":
          ["yes","no","object"].includes(id)?"idError":
          "delivered "+(["nil","absent"].includes(id)?"nullValue":"d")+" m "+(has?"p":"none");
        decode.push([exec(decoder,{value:input}),expected]);
      }
      // Split off every source switch literal, every spec literal and an
      // additional residual class representing all other strings.
      for(const name of [...new Set([...routes.keys(),...methodNames]),undefined]){
        const clauses=name===undefined?fallback:routes.get(name)??fallback;
        const variants:Value[]=tags.filter(t=>t!=="object").map(tag=>arbitrary(tag,"p"));
        for(const kind of tags)variants.push({tag:"object",slot:"p",fields:{content:arbitrary(kind,"c")}});
        for(const params of variants){
          const expected=name==="initialize"?"initialized":name==="openProject"?"opened":
            name==="closeProject"?"closed":name!=="transform"?"routeError m":
            ["text","empty"].includes(params.fields?.content?.tag??"")?"map c":"contentError";
          dispatch.push([exec(clauses,{method:arbitrary("text","m"),params}),expected]);
        }
      }
      const proof=prelude+domain+obligation("decode",decode)+obligation("route",dispatch);
      const assumes="JSON inputs with ordinary own properties and stable prototypes. All contract fields are plain data and mappedSource is a trusted callee.";
      return {proof,entries:[
        {file,line:18,goal:"decode",assumes,contract:"Covers nonobjects, missing fields and every ID and method type. Rejects invalid requests with the right error or forwards all field payloads unchanged with null for an absent ID."},
        {file,line:27,goal:"route",assumes,contract:"Returns the required handshake, project acknowledgments or mapped call on the original content. Rejects missing content and unknown methods."}
      ]};
    } finally {await lease.dispose();}
  } finally {await api.close();}
}
export async function testRpc(sources:Record<string,string>,check:Check){
  for(const [a,b,target] of [['id !== null','id === null','decode'],['value ? value.id','value ? value.method','decode'],
      ['typeof params.content !== "string"','typeof params.content !== "number"','route'],
      ['return mappedSource(params','return transform(params','route'],['"utf-16"','"utf-8"','route']] as const){
    const altered=sources[file]!.replace(a,b);
    const {proof}=await rpc({...sources,[file]:altered});
    assert.throws(()=>check(proof),new RegExp(target+"Case[0-9]*|in ."+target));
  }
  const altered=sources[file]!.replace("const id =","log(); const id =");
  await assert.rejects(rpc({...sources,[file]:altered}),/Unsupported RPC statement/);
}
