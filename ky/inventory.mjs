// Coverage denominator for the pristine Ky production tree. Never scan the
// instrumented copy: edits could remove difficult units or add trivial ones.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readdirSync, readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {join, resolve} from "node:path";
import * as ts from "typescript/ast";
import {API, ModuleKind, ScriptTarget} from "typescript/async";

export const pin = "1feef4d0774c3704a5bf1e36f3c9f4e10367b72a";
const expectedDigest = "7518ef3be626e4e86f7f9ff2b2f2bec6542fcfa97956d72f83e9298a049c261d";
const hash = text => createHash("sha256").update(text).digest("hex");
const compiler = createRequire(import.meta.url)("typescript/package.json").version;

function readTree(root) {
  const entries = readdirSync(join(root,"source"), {recursive:true,withFileTypes:true});
  const tree = new Map();
  for (const entry of entries) {
    if (entry.isDirectory()) continue;
    assert.ok(entry.isFile() && entry.name.endsWith(".ts"), "Unexpected source entry: "+entry.name);
    const path = join(entry.parentPath,entry.name);
    const file = path.slice(root.length+1).replaceAll("\\","/");
    tree.set(file,readFileSync(path));
  }
  const files = [...tree.keys()].sort().map(file=>({file,sha256:hash(tree.get(file))}));
  const sourceDigest = hash(files.map(({file,sha256})=>file+"\0"+sha256+"\n").join(""));
  assert.equal(sourceDigest,expectedDigest,"Expected pristine source/ from sindresorhus/ky at "+pin);
  return {tree,files,sourceDigest};
}

function label(node,source) {
  if (ts.isConstructorDeclaration(node)) return "constructor";
  if (node.name) return node.name.getText(source);
  const parent = node.parent;
  if (parent.name) return parent.name.getText(source);
  if (ts.isBinaryExpression(parent)) return parent.left.getText(source);
  if (ts.isCallExpression(parent) || ts.isNewExpression(parent)) {
    return "<callback "+parent.expression.getText(source).slice(0,64)+">";
  }
  return "<anonymous>";
}

function inspect(source,file,typeOnly) {
  const units = [];
  const text = source.text;
  function span(start,end) {
    const a = source.getLineAndCharacterOfPosition(start);
    const b = source.getLineAndCharacterOfPosition(end);
    return {start,end,startLine:a.line+1,startColumn:a.character+1,endLine:b.line+1,
      endColumn:b.character+1,sha256:hash(text.slice(start,end))};
  }
  // The module is responsible for the top-level program and class/field
  // initialization. Child implementations are separate obligations. Spans
  // identify syntax, not disjoint byte ranges that can be summed as coverage.
  const moduleId = file+"#module";
  if (!typeOnly) {
    units.push({id:moduleId,kind:"module",file,name:"<module>",parent:null,...span(0,text.length)});
  }
  function visit(node,parent) {
    if (ts.isFunctionLikeDeclaration(node) && node.body) {
      assert.ok(!typeOnly,"Function inside supposedly type-only file "+file);
      const pos = span(node.getStart(source),node.end);
      const id = file+":"+pos.startLine+":"+pos.startColumn;
      units.push({id,kind:ts.formatSyntaxKind(node.kind),file,name:label(node,source),parent,...pos,
        async:node.modifiers?.some(m=>m.kind===ts.SyntaxKind.AsyncKeyword) ?? false,
        bodyStart:node.body.getStart(source),bodyEnd:node.body.end});
      parent = id;
    }
    node.forEachChild(child=>visit(child,parent));
  }
  visit(source,moduleId);
  return units;
}

// Weigh every non-comment token in the ESNext emit once, assigning nested
// callables their own syntax. These are JavaScript tokens, not LLM tokens.
// Check the complete callable tree before using the shared traversal order.
function weight(source,units) {
  let next = 1;
  let end = 0;
  function visit(node,owner) {
    if (ts.isFunctionLikeDeclaration(node) && node.body) {
      const unit = units[next++];
      assert.equal(unit.kind,ts.formatSyntaxKind(node.kind));
      assert.equal(unit.parent,owner.id);
      owner = unit;
    }
    if (ts.isToken(node)) {
      if (node.kind===ts.SyntaxKind.EndOfFileToken) return;
      const start = node.getStart(source);
      assert.equal(ts.skipTrivia(source.text,end),start,"Gap or overlap in token spans");
      end = node.end;
      owner.jsTokens++;
    } else {
      for (const child of node.getChildren(source)) visit(child,owner);
    }
  }
  for (const unit of units) unit.jsTokens = 0;
  visit(source,units[0]);
  assert.equal(next,units.length);
  assert.equal(ts.skipTrivia(source.text,end),source.text.length);
  assert.ok(units.every(u=>u.jsTokens>0));
}

export async function inventory(root) {
  assert.equal(compiler,"7.1.2");
  const {tree,files,sourceDigest} = readTree(resolve(root));
  const api = new API();
  const units = [];
  try {
    for (const entry of files) {
      const {file} = entry;
      const text = tree.get(file).toString("utf8");
      const output = await api.transpileModule(text,{
        fileName:file, reportDiagnostics:true,
        compilerOptions:{target:ScriptTarget.ESNext,module:ModuleKind.ESNext,removeComments:true},
      });
      assert.deepEqual(output.diagnostics ?? [],[],file);
      entry.typeOnly = ["","export {};"].includes(output.outputText.trim());
      const lease = await api.createSourceFile(file,text);
      try {
        const records = inspect(lease.sourceFile,file,entry.typeOnly);
        entry.functions = records.filter(u=>u.kind!=="module").length;
        if (!entry.typeOnly) {
          const js = await api.createSourceFile(file.replace(/\.ts$/,".js"),output.outputText);
          try { weight(js.sourceFile,records); } finally { await js.dispose(); }
        }
        entry.jsTokens = records.reduce((n,u)=>n+u.jsTokens,0);
        units.push(...records);
      } finally { await lease.dispose(); }
    }
  } finally { await api.close(); }
  assert.equal(new Set(units.map(u=>u.id)).size,units.length,"Duplicate coverage id");
  const modules = units.filter(u=>u.kind==="module").length;
  const totals = {files:files.length,runtimeFiles:modules,typeOnlyFiles:files.length-modules,
    functions:units.length-modules,modules,units:units.length,
    jsTokens:files.reduce((n,f)=>n+f.jsTokens,0)};
  return {pin,sourceDigest,compiler,totals,files,units};
}

if (import.meta.main) {
  assert.equal(process.argv.length,3,"Usage: bun ky/inventory.mjs /path/to/pristine/ky");
  console.log(JSON.stringify(await inventory(process.argv[2]),null,2));
}
