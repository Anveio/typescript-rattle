#!/usr/bin/env node
// Count only fresh successful checks. This wrapper is used solely by sweep.mjs.
import {spawnSync} from "node:child_process";
import {appendFileSync,readFileSync} from "node:fs";
import assert from "node:assert/strict";
const args=process.argv.slice(2);
assert.deepEqual(args,["check","--no-cache","src"]);
const r=spawnSync(process.env.REAL_ANTT,args,{encoding:"utf8"});
if(r.error)throw r.error;
process.stdout.write(r.stdout);
process.stderr.write(r.stderr);
if(r.status===0 && /, 0 rejected, 0 with holes\s*$/m.test(r.stdout+r.stderr)){
  const proof=readFileSync("src/Lib.antt","utf8");
  const count=(pattern)=>[...proof.matchAll(pattern)].length;
  appendFileSync(process.env.CHECK_LOG,JSON.stringify({
    goals:count(/^pub obligation\d+ :/gm),
    witnesses:count(/^pub witness\d+ :/gm)
  })+"\n");
}
process.exitCode=r.status??1;
