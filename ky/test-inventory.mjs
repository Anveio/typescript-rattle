// Use an independent emitter (Bun) to catch missed callbacks or data modules.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {cpSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {API} from "typescript/async";
import * as ts from "typescript/ast";
import {inventory} from "./inventory.mjs";

const root = process.argv[2];
assert.ok(root,"Usage: bun ky/test-inventory.mjs /path/to/pristine/ky");
const {files,units,totals} = await inventory(root);
assert.deepEqual(totals,{files:31,runtimeFiles:21,typeOnlyFiles:10,functions:178,
  modules:21,units:199,jsTokens:13907});

const emitter = new Bun.Transpiler({loader:"ts",target:"bun"});
const api = new API();
try {
  for (const file of files) {
    const text = readFileSync(join(root,file.file),"utf8");
    const js = emitter.transformSync(text,"ts");
    assert.equal(js.trim()==="",file.typeOnly,file.file);
    const result = await api.createSourceFile(file.file+".js",js);
    try {
      const kinds = [];
      function walk(node) {
        if (ts.isFunctionLikeDeclaration(node) && node.body) kinds.push(ts.formatSyntaxKind(node.kind));
        node.forEachChild(walk);
      }
      walk(result.sourceFile);
      const records = units.filter(u=>u.file===file.file);
      assert.deepEqual(kinds,records.filter(u=>u.kind!=="module").map(u=>u.kind),file.file);
      for (const u of records) {
        const snippet = text.slice(u.start,u.end);
        assert.equal(createHash("sha256").update(snippet).digest("hex"),u.sha256);
        if (u.kind==="module") continue;
        const parent = records.find(p=>p.id===u.parent);
        assert.ok(parent && parent.start<=u.start && parent.end>=u.end);
        const lines = text.slice(0,u.start).split("\n");
        assert.equal(u.id,file.file+":"+lines.length+":"+(lines.at(-1).length+1));
      }
    } finally { await result.dispose(); }
  }
} finally { await api.close(); }

const copy = mkdtempSync(join(tmpdir(),"ky-inventory-"));
try {
  cpSync(join(root,"source"),join(copy,"source"),{recursive:true});
  writeFileSync(join(copy,"source/added.ts"),"export const extra = () => 0;");
  await assert.rejects(inventory(copy),/Expected pristine source/);
  rmSync(join(copy,"source/added.ts"));
  writeFileSync(join(copy,"source/core/Ky.ts"),"export class Ky {}");
  await assert.rejects(inventory(copy),/Expected pristine source/);
} finally { rmSync(copy,{recursive:true,force:true}); }
console.log("PASS Bun emit matches all 178 callable kinds and 21 modules. Both source mutations rejected.");
