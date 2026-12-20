// Node cannot load uncompiled TS directly from a dependency. Emit only
// the small loader that makes the shared TS modules available to Node.
import assert from "node:assert/strict";
import {readFileSync,writeFileSync} from "node:fs";
import {API,ModuleKind,ScriptTarget} from "typescript/async";

const api = new API();
try {
  const compiled = await api.transpileModule(readFileSync("register.ts","utf8"), {
    fileName:"register.ts", reportDiagnostics:true,
    compilerOptions:{module:ModuleKind.ESNext,target:ScriptTarget.ESNext,removeComments:true}
  });
  assert.deepEqual(compiled.diagnostics ?? [],[]);
  const output = "// Generated from register.ts by bun run build:node. Do not edit.\n"+compiled.outputText;
  if (process.argv.includes("--check")) {
    assert.equal(readFileSync("register.mjs","utf8"),output,"Run bun run build:node");
  } else writeFileSync("register.mjs",output);
} finally { await api.close(); }
