// Count original callable bodies, including callbacks. Keep code with only
// model evidence open. Never treat a compiler test as an implementation proof.
import {readdirSync, readFileSync} from "node:fs";
import {join} from "node:path";
import {API} from "typescript/async";
import * as ts from "typescript/ast";
import {readModule} from "../../mapper/interface.ts";
import {prove} from "../../mapper/proof.ts";
import assert from "node:assert/strict";

process.chdir(join(import.meta.dirname,"../.."));
const api=new API();
const files=["register.ts",...readdirSync("mapper",{recursive:true}).filter(p=>/\.(rt|ts)$/.test(p)).map(p=>join("mapper",p))].sort();
const rows=[];
try {
  for(const file of files) {
    const text=readFileSync(file,"utf8");
    if(file.endsWith(".rt")) {
      const fns=readModule(text);
      const {proof,functions}=prove(text);
      assert.deepEqual(fns.map(f=>f.name),functions);
      for (const [i,f] of fns.entries()) {
        assert.ok(f.total && f.ensures.length && proof.includes("\npub witness"+i+" : ") && proof.includes("\npub obligation"+i+" : "));
        rows.push([file,text.slice(0,f.start).split("\n").length,f.name,"Rattle contract"]);
      }
      continue;
    }
    const lease=await api.createSourceFile(file,text);
    try {
      const source=lease.sourceFile;
      function visit(node) {
        if(ts.isFunctionLikeDeclaration(node) && node.body) {
          const {line}=source.getLineAndCharacterOfPosition(node.getStart(source));
          const name=(node.name??node.parent.name)?.getText(source)??"<anonymous>";
          rows.push([file,line+1,name,"open"]);
        }
        node.forEachChild(visit);
      }
      visit(source);
    } finally {await lease.dispose();}
  }
} finally {await api.close();}
assert.ok(rows.length);
const count=rows.filter(r=>r[3]==="Rattle contract").length;
console.log("file,line,name,status");
for (const row of rows) {
  assert.ok(!row.some(cell=>/[",\r\n]/.test(String(cell))));
  console.log(row.join(","));
}
console.error(count+"/"+rows.length+" callable bodies have a direct Rattle contract proof. "+(rows.length-count)+" TypeScript bodies remain open.");
console.error("Module initialization, type aliases and host behavior are separate obligations.");
if(process.argv.includes("--require-full") && count!==rows.length) process.exitCode=1;
