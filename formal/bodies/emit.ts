import assert from "node:assert/strict";
import {API} from "typescript/async";
import * as ts from "typescript/ast";
import {template,prelude,type Bundle,type Entry,type Check} from "./lower.ts";

const gen="mapper/generate.ts",wire="mapper/index.ts";
const show=(node:ts.Node)=>node.getText(node.getSourceFile());
const as=(n:ts.Node|undefined,s:string)=>assert.ok(n&&show(n)===s,"Expected "+s+" near "+(n?show(n).slice(0,64):"end"));
const natural=(n:ts.Expression)=>{
  assert.ok(ts.isNumericLiteral(n)&&/^(0|[1-9]\d{0,9})$/.test(show(n)));
  return Number(n.text);
};
function single(s:ts.Statement|undefined,name:string){
  assert.ok(s&&ts.isVariableStatement(s)&&!s.modifiers);
  const l=s.declarationList;
  assert.ok((l.flags&ts.NodeFlags.BlockScoped)===ts.NodeFlags.Const&&l.declarations.length===1);
  const d=l.declarations[0]!;
  as(d.name,name);
  assert.ok(d.initializer);
  return d.initializer;
}
function expr(s:ts.Statement|undefined) {
  assert.ok(s&&ts.isExpressionStatement(s));
  return s.expression;
}
function call(e:ts.Expression,callee:string,count:number) {
  assert.ok(ts.isCallExpression(e)&&!e.typeArguments&&!e.questionDotToken&&e.arguments.length===count);
  as(e.expression,callee);
  return e.arguments;
}
function binary(e:ts.Expression,op:ts.SyntaxKind) {
  assert.ok(ts.isBinaryExpression(e)&&e.operatorToken.kind===op);
  return e;
}
function ret(s:ts.Statement|undefined) {
  assert.ok(s&&ts.isReturnStatement(s)&&s.expression);
  return s.expression;
}
function literal(e:ts.Expression) {
  assert.ok(ts.isStringLiteral(e)&&JSON.parse(show(e))===e.text);
  return e.text;
}

type Part=string|number;
function stream(pieces:Part[]) {
  let r="done";
  for(const piece of [...pieces].reverse()) {
    if(typeof piece==="number") r="(effect "+piece+" "+r+")";
    else for(let i=piece.length-1;i>=0;--i)r="(letter "+piece.charCodeAt(i)+" "+r+")";
  }
  return r;
}
// A writer mutates the shared buffer and returns undefined. In particular,
// text += "" + signature() overwrites the writes that signature just made.
// Only a standalone writer call has the corresponding effect in the stream.
const writers=new Map<string,number>([
  ["identifier(fn)",1],["signature()",2],["identifier(param)",7]
]);
const symbols=new Map<string,number>([
  ["JSON.stringify(requirement)",3],['types.join(", ")',4],
  ['types.map(t => "const " + t + " extends number").join(", ")',5],
  ['checks.join(" & ")',6],["types[i]",8],["types[0]",9],["JSON.stringify(condition.op)",10],
  ["pair",11],["message",12],["condition.text",13],["left",14],["right",15],["name",16],["text",17],
  ['checks.join(" | ")',18],['checks.join(", ")',19]
]);
// Every symbol either contributes an exact primitive payload, invokes
// a separately checked operation or carries a precisely ordered span.
function chunks(e:ts.Expression):Part[] {
  if(ts.isBinaryExpression(e)&&e.operatorToken.kind===ts.SyntaxKind.PlusToken)
    return [...chunks(e.left),...chunks(e.right)];
  if(ts.isStringLiteral(e))return [literal(e)];
  const op=symbols.get(show(e));
  assert.ok(op,"Unsupported emitted term "+show(e));
  return [op];
}
function write(s:ts.Statement):Part[] {
  const e=expr(s);
  if(ts.isBinaryExpression(e)){
    as(e.left,"text");
    return chunks(binary(e,ts.SyntaxKind.PlusEqualsToken).right);
  }
  assert.ok(ts.isCallExpression(e));
  const writer=writers.get(show(e));
  assert.ok(writer,"Expected a standalone writer, got "+show(e));
  return [writer];
}
function agreement(name:string,actual:Part[],wanted:Part[]){
  return ["abbrev actual"+name+" : Stream","actual"+name+" = "+stream(actual),
    "abbrev target"+name+" : Stream","target"+name+" = "+stream(wanted),
    "pub "+name+" : actual"+name+" ≡ target"+name,name+" = λ k. target"+name].join("\n");
}
function branch(s:ts.Statement|undefined) {
  assert.ok(s&&ts.isIfStatement(s)&&!s.elseStatement);
  return s;
}
function operation(step:ts.Statement|undefined,name:string) {
  const sel=branch(step);
  const test=sel.expression;
  assert.ok(ts.isBinaryExpression(test));
  as(test.left,name);
  assert.ok([ts.SyntaxKind.EqualsEqualsEqualsToken,ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(test.operatorToken.kind));
  return {positive:test.operatorToken.kind===ts.SyntaxKind.EqualsEqualsEqualsToken,
    rhs:show(test.right),returns:show(ret(sel.thenStatement))};
}

async function compile(file:string,source:string,entries:Entry[]) {
  const api=new API();
  const lines:string[]=[];
  const functions=new Map<number,ts.FunctionDeclaration|ts.ArrowFunction>();
  try {
    const parsed=await api.transpileModule(source,{fileName:file,reportDiagnostics:true});
    assert.deepEqual(parsed.diagnostics??[],[],"TypeScript syntax errors in "+file);
    const lease=await api.createSourceFile(file,source);
    try{
      const root=lease.sourceFile;
      const at=(n:ts.Node)=>root.getLineAndCharacterOfPosition(n.getStart(root)).line+1;
      function visit(n:ts.Node){
        if(ts.isFunctionDeclaration(n)||ts.isArrowFunction(n)){
          assert.ok(!functions.has(at(n)));
          functions.set(at(n),n);
        }
        n.forEachChild(visit);
      }
      visit(root);
      function func(line:number,name:string,params:string,goal:string,contract:string,assumes:string) {
        const f=functions.get(line);
        assert.ok(f&&f.body&&!f.asteriskToken&&!f.typeParameters);
        assert.equal(ts.isFunctionDeclaration(f)?f.name?.text:"",name);
        const exported=file===gen&&(name==="diagnostic"||name==="transform");
        assert.deepEqual((f.modifiers??[]).map(m=>m.kind),exported?[ts.SyntaxKind.ExportKeyword]:[],
          "Unexpected function modifiers for "+name);
        if(exported||name==="mappedSource")assert.ok(f.parent===root,"Expected a module-level function");
        assert.equal(f.parameters.map(show).join(","),params);
        entries.push({file,line,goal,contract,assumes});
        return f.body;
      }
      function block(body:ts.ConciseBody,n:number){
        assert.ok(ts.isBlock(body));
        assert.equal(body.statements.length,n);
        return body.statements;
      }
      const arr="Ordinary parser trees with dense arrays, standard map, forEach and join, typed payloads and the named child contracts.";
      if(file===wire){
        const wrapper=block(func(7,"mappedSource","source: string","proofMode",
          "Calls prove once on exactly clean proof-mode transforms, preserving the same source. A thrown proof becomes diagnostic 102.",
          "Stable proof mode and diagnostic arrays. Transform and diagnostic obey their interfaces."),3);
        as(single(wrapper[0],"mapped"),"transform(source)");
        as(ret(wrapper[2]),"mapped");
        const guarded=branch(wrapper[1]);
        const guard=guarded.expression;
        assert.ok(ts.isBinaryExpression(guard));
        as(guard.left,'process.env.RATTLE_PROVE === "1"');
        as(guard.right,"!mapped.diagnostics?.length");
        const both=guard.operatorToken.kind===ts.SyntaxKind.AmpersandAmpersandToken;
        assert.ok(both||guard.operatorToken.kind===ts.SyntaxKind.BarBarToken);
        const attempt=block(guarded.thenStatement as ts.Block,1)[0]!;
        assert.ok(ts.isTryStatement(attempt)&&!attempt.finallyBlock&&attempt.catchClause);
        as(block(attempt.tryBlock,1)[0],"prove(source);");
        as(attempt.catchClause.variableDeclaration,"error");
        const set=binary(expr(block(attempt.catchClause.block,1)[0]),ts.SyntaxKind.EqualsToken);
        as(set.left,"mapped.diagnostics");
        assert.ok(ts.isArrayLiteralExpression(set.right)&&set.right.elements.length===1);
        const args=call(set.right.elements[0]!,"diagnostic",3);
        as(args[0],"source");as(args[1],"error");
        const code=natural(args[2]!);
        lines.push("abbrev action : Bit → Bit → Bit → ℕ → Action");
        const cases:string[]=[];
        for(const enabled of ["no","yes"])for(const errors of ["no","yes"])for(const ok of ["no","yes"]){
          const exec=both?enabled==="yes"&&errors==="no":enabled==="yes"||errors==="no";
          const head=enabled+" "+errors+" "+ok+" src";
          lines.push("action "+head+" = "+(!exec?"preserved src":ok==="yes"?"proved src":"reported src "+code));
          cases.push("proofMode "+head+" = λ i. policy "+head);
        }
        lines.push("pub proofMode : (a b c : Bit) (s : ℕ) → action a b c s ≡ policy a b c s",...cases);
        const filter=func(49,"","line","headerLanguage","Requests a case-insensitive match against the exact ASCII prefix Content-Length followed by colon.",
          "Ordinary string input. ECMAScript anchor and case folding are host regex operations.");
        const callback=functions.get(49)!;
        const parent=callback.parent;
        assert.ok(ts.isCallExpression(parent)&&call(parent,"headers.filter",1)[0]===callback,
          "Expected the predicate as the sole headers.filter callback");
        assert.ok(ts.isCallExpression(filter)&&ts.isPropertyAccessExpression(filter.expression)&&!filter.questionDotToken&&!filter.typeArguments);
        const predicate=filter.expression;
        as(predicate.name,"test");assert.ok(!predicate.questionDotToken&&filter.arguments.length===1);
        as(filter.arguments[0],"line");
        assert.ok(ts.isRegularExpressionLiteral(predicate.expression));
        const match=show(predicate.expression).match(/^\/\^([A-Za-z-]+:)\/i$/);
        assert.ok(match);
        lines.push(agreement("headerLanguage",[match[1]!.toLowerCase()],["content-length:"]));
        return lines;
      }
      const diag=block(func(11,"diagnostic","source: string,error: unknown,code: 101 | 102","diagnosticSlice",
        "Uses the validated offset, saturates the match width at the remaining source size, and preserves code and message.",
        "Plain errors, standard JS primitive operations, UTF-16 lengths within u32 and the proven clamp and remaining contracts."),6);
      as(single(diag[0],"raw"),'error && typeof error === "object" && "start" in error ? error.start : 0');
      as(single(diag[1],"valid"),'typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw <= 4294967295');
      as(single(diag[2],"start"),'clamp_offset(valid ? raw : 0,source.length)');
      as(single(diag[3],"requested"),String.raw`source.slice(start).match(/^\w+|^./u)?.[0].length ?? 0`);
      const clamp=call(single(diag[4],"length"),"clamp_offset",2);
      as(clamp[0],"requested");
      const room=call(clamp[1]!,"remaining",2);
      as(room[0],"source.length");
      const start=show(room[1]!);
      assert.ok(start==="start"||start==="0");
      as(ret(diag[5]),"{start,length,code,messageText:error instanceof Error ? error.message : String(error)}");
      lines.push("pub diagnosticSlice : (size start space width request : ℕ) → start ≤ size → "+
        start+" + space ≡ size → width ≤ space → (request ≤ space → width ≡ request) → "+
        "(space < request → width ≡ space) → (start + width ≤ size) × "+
        "(start + request ≤ size → width ≡ request) × (size < start + request → start + width ≡ size)",
        "diagnosticSlice size start space width request h a b c d = (omega, λ low. c (omega), λ high. "+
        "coe 1 0 (i. start + (d (omega) i) ≡ size) (omega))");
      const mark=block(func(33,"identifier","{ name, start }: Identifier","identifierSpan",
        "Registers exact offsets and the original name width before adding that same name to the output.",arr),2);
      const tuple=call(expr(mark[0]),"mappings.push",1)[0]!;
      assert.ok(ts.isArrayLiteralExpression(tuple)&&tuple.elements.length===6);
      const inputs=new Map([["name.length","w"],["text.length","out"],["start","src"],["0","zero"],["identifierFeatures","mask"]]);
      const fields=tuple.elements.map(n=>{const v=inputs.get(show(n));assert.ok(v);return v});
      lines.push("pub identifierSpan : (w out src size mask : ℕ) → src + w ≤ size → "+
        [...fields.map((v,i)=>"("+v+" ≡ "+["out","w","src","w","zero","mask"][i]+")"),
        "("+fields[2]+" + "+fields[3]+" ≤ size)"].join(" × "),"identifierSpan w out src size mask h = omega",
        agreement("emittedIdentifier",write(mark[1]!),[16]));

      const operand=block(func(41,"operand","value: Atom","termResolution",
        "Resolves literal and variable operands or throws the specified error for an absent binding.",arr),4);
      const num=operation(operand[0],"value.type"),found=operation(operand[2],"variable");
      assert.equal(num.rhs,'"num"');assert.equal(num.returns,"String(value.value)");
      assert.equal(found.rhs,"undefined");assert.equal(found.returns,"variable");
      as(single(operand[1],"variable"),"argumentsByName.get(value.name)");
      as(operand[3],'throw new Error("Unsupported precondition operand");');
      lines.push("abbrev resolve : Operand → Return","resolve (number n) = "+(num.positive?"decimal n":"diagnostic"),
        "resolve (variable found t) = "+(found.positive?"diagnostic":"generic t"),
        "resolve (variable missing t) = "+(found.positive?"generic t":"diagnostic"),
        "pub termResolution : (v : Operand) → resolve v ≡ required v",
        "termResolution (number n) = λ i. decimal n","termResolution (variable found t) = λ i. generic t",
        "termResolution (variable missing t) = λ i. diagnostic");

      const step=block(func(62,"","param,i","fieldStep",
        "Places a comma exactly before noninitial parameters, then the identifier and matching parameter type.",arr),3);
      const cond=branch(step[0]);as(cond.expression,"i");
      lines.push(agreement("fieldStep",[...write(cond.thenStatement),...write(step[1]!),...write(step[2]!)],[", ",7,": ",8]),
        agreement("firstStep",[...write(step[1]!),...write(step[2]!)],[7,": ",8]));
      const signature=block(func(60,"signature","","signatureExpansion",
        "Emits the argument list between the generic list and all intersected checks, for arbitrary parameters.",arr),3);
      const cb=call(expr(signature[1]),"fn.params.forEach",1)[0];
      assert.equal(cb,functions.get(62));
      lines.push(agreement("signatureExpansion",[...write(signature[0]!),20,...write(signature[2]!)],
        ["<",5,">(...args: [",20,"] & ",6,")"]));

      const main=block(func(23,"transform","source: string","declarationOrder",
        "Emits a declaration for each input in order with both signatures, requirement metadata and readonly return tuple. Parse failure returns a diagnostic.",
        arr+" JSON string quoting and the captured rule text are trusted."),7);
      as(main[0],"let functions;");
      const tr=main[1]!;
      assert.ok(ts.isTryStatement(tr)&&tr.catchClause&&!tr.finallyBlock);
      as(block(tr.tryBlock,1)[0],"functions = readModule(source);");as(tr.catchClause.variableDeclaration,"error");
      as(ret(block(tr.catchClause.block,1)[0]),'{extension:".ts", text:"export {};", diagnostics:[diagnostic(source,error,101)]}');
      as(main[2],"const mappings: Mapping[] = [];");as(main[3],'let text = rules + "\\n";');
      assert.equal(main[4],functions.get(33));
      as(ret(main[6]),'{ extension: ".ts", text, mappings }');
      const loop=main[5]!;
      assert.ok(ts.isForOfStatement(loop)&&!loop.awaitModifier);as(loop.initializer,"const fn");as(loop.expression,"functions");
      const loopBody=block(loop.statement as ts.Block,14);
      as(single(loopBody[0],"types"),'fn.params.map((_, i) => "T" + i)');
      as(single(loopBody[1],"argumentsByName"),"new Map(fn.params.map((p, i) => [p.name, types[i]]))");
      assert.equal(loopBody[2],functions.get(41));
      as(single(loopBody[3],"checks"),'types.map(t => "U32Arg<" + t + ">")');
      const constraints=loopBody[4]!;
      assert.ok(ts.isForOfStatement(constraints)&&!constraints.awaitModifier);
      as(constraints.initializer,"const condition");as(constraints.expression,"fn.requires");
      const body=block(constraints.statement as ts.Block,5);
      as(single(body[0],"left"),"operand(condition.left)");as(single(body[1],"right"),"operand(condition.right)");
      const pair=single(body[2],"pair");
      assert.ok(ts.isConditionalExpression(pair));as(pair.condition,"left === right");
      const message=call(single(body[3],"message"),"JSON.stringify",1)[0]!;
      const push=call(expr(body[4]),"checks.push",1)[0]!;
      lines.push(agreement("diagonal",chunks(pair.whenTrue),["0, 0"]),
        agreement("independent",chunks(pair.whenFalse),[14,", ",15]),
        agreement("labelText",chunks(message),["requires { ",13," }"]),
        agreement("conditionText",chunks(push),["Requirement<",11,", ",10,", ",12,">"]));
      assert.equal(loopBody[5],functions.get(60));
      as(single(loopBody[6],"requirement"),'fn.requires.map(r => r.text).join(" && ")');
      const actual=loopBody.slice(7).flatMap(write);
      lines.push(agreement("emitFunction",actual,["export declare const ",1,": {\n  readonly requires: ",3,";\n  ",2,
        ": number;\n  check",2,": readonly [",4,"];\n};\n"]),
        "pub declarationOrder : (fs : Programs) → run actualemitFunction fs ≡ run targetemitFunction fs",
        "declarationOrder fs = lift actualemitFunction targetemitFunction emitFunction fs");
      return lines;
    } finally {await lease.dispose();}
  } finally {await api.close();}
}
export async function emit(sources:Record<string,string>):Promise<Bundle>{
  const entries:Entry[]=[];
  const proof=[prelude,template("emit.antt.in"),...await compile(gen,sources[gen]!,entries),...await compile(wire,sources[wire]!,entries)].join("\n");
  return {proof,entries:[...entries]};
}
export async function testEmit(sources:Record<string,string>,check:Check){
  // Unsupported contexts fail at translation, separately from the
  // theorem-level counterexamples below.
  await assert.rejects(emit({...sources,[gen]:sources[gen]!+"\nconst broken = ;\n"}),/TypeScript syntax errors/);
  await assert.rejects(emit({...sources,[wire]:sources[wire]!.replace("headers.filter(","headers.map(")}),
    /headers\.filter/);
  await assert.rejects(emit({...sources,[gen]:sources[gen]!.replace("export function transform","function transform")}),
    /Unexpected function modifiers/);
  for(const writer of writers.keys()){
    const text=sources[gen]!, call=writer+";";
    assert.ok(text.includes(call));
    await assert.rejects(emit({...sources,[gen]:text.replace(call,'text += "" + '+call)}),
      /Unsupported emitted term/);
  }
  await assert.rejects(emit({...sources,[gen]:sources[gen]!.replace("signature();","JSON.stringify(requirement);")}),
    /Expected a standalone writer/);
  for(const [file,before,after,goal] of [
    [gen,"remaining(source.length,start)","remaining(source.length,0)","diagnosticSlice"],
    [gen,"[text.length, name.length","[start, name.length","identifierSpan"],
    [gen,"variable !== undefined","variable === undefined","termResolution"],
    [gen,'": " + types[i]','": " + types[0]',"fieldStep"],
    [gen,'checks.join(" & ")','checks.join(" | ")',"signatureExpansion"],
    [gen,'": number;', '": string;',"emitFunction"],
    [gen,'right ? "0, 0"','right ? "0, 1"',"diagonal"],
    [wire,'error,102','error,101',"proofMode"],
    [wire,'/^Content-Length:/i.test','/^Content-Type:/i.test',"headerLanguage"]
  ] as const){
    const text=sources[file]!;
    assert.equal(text.split(before).length,2);
    const {proof}=await emit({...sources,[file]:text.replace(before,after)});
    assert.throws(()=>check(proof),new RegExp("\\b"+goal+"\\b"));
  }
}
