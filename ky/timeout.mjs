// Verification of the pinned Ky timeout and all three nested callbacks.
// Host assumptions: ordinary Promise/microtask and one-shot timer semantics,
// a well-behaved fetch returning a native Promise of a non-thenable Response
// or throwing synchronously, non-throwing setup, abort, TimeoutError creation,
// cancelBody dispatch and clearTimeout, and no synchronous re-entry into
// handlers. A cancellation records an attempted call only. The model proves
// safety for every finite notification schedule, with no fairness assumption.
// It does not establish actual cancellation, deadlines or eventual settlement.
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";

const template=readFileSync(new URL("./timeout.antt.in",import.meta.url),"utf8");
const bit=x=>x?"on":"off";

export function timeoutModel(source) {
  let text=source.replaceAll("\r\n","\n");
  function extract(pattern,token) {
    const matches=[...text.matchAll(pattern)];
    assert.equal(matches.length,1,"Unrecognized timeout source at "+token);
    text=text.replace(pattern,"-- "+token);
    return matches[0].slice(1);
  }
  const [initial]=extract(/^\tlet timedOut = (true|false);$/gm,"init");
  const [timeout,abort]=extract(/^\t{4}timedOut = (true|false);\n\n(\t{4}abortController\?\.abort\(\);\n\n)?\t{4}reject\(new TimeoutError\(request\)\);$/gm,"expire");
  const [negated,cancel,returns]=extract(/^\t{4}if \((!?)timedOut\) \{\n(\t{5}cancelBody\(response\);\n)?(\t{5}return;\n)?\t{4}\}\n\n\t{4}resolve\(response\);$/gm,"fulfill");
  const [clear]=extract(/^\t\} finally \{\n(\t{2}clearTimeout\(timeoutId\);\n)?\t\}$/gm,"cleanup");
  // The reviewed structure fixes the .then(...).catch(reject) wiring,
  // awaited Promise, timer installation, argument order and imports.
  assert.equal(createHash("sha256").update(text).digest("hex"),
    "9924871955750518ab80a50201bc6ca0659234ad263109b9e2bb15995eebc84c","Review changes to timeout.ts against the transition system");
  const takesBranch=late=>negated?!late:late;
  const bindings=[
    "abbrev cleanup : Bit → Bit",
    "cleanup a = "+(clear?"off":"a"),
    "abbrev set_timeout : Bit",
    "set_timeout = "+bit(timeout==="true"),
    "abbrev initial_late : Bit",
    "initial_late = "+bit(initial==="true"),
    "abbrev timer_action : Action",
    "timer_action = "+(abort?"optional_abort_and_timeout":"timeout_only"),
    "abbrev cancel_call : Bit → Bit",
    ...[false,true].map(t=>"cancel_call "+bit(t)+" = "+bit(takesBranch(t)&&cancel)),
    "abbrev resolve_call : Bit → Bit",
    ...[false,true].map(t=>"resolve_call "+bit(t)+" = "+bit(!takesBranch(t)||!returns))
  ].join("\n");
  return template.replace("-- CONFIG",bindings);
}

export function testTimeout(source,checkAnTT) {
  source=source.replaceAll("\r\n","\n");
  const proof=timeoutModel(source);
  checkAnTT(proof);
  for(const [before,after,error] of [
    ["let timedOut = false;","let timedOut = true;",/started/],
    ["timedOut = true;","timedOut = false;",/simulation/],
    ["\t\t\t\tabortController?.abort();\n\n","",/simulation/],
    ["if (timedOut)","if (!timedOut)",/simulation/],
    ["\t\t\t\t\tcancelBody(response);\n","",/simulation/],
    ["\t\t\t\t\treturn;\n","",/simulation/],
    ["\t\tclearTimeout(timeoutId);\n","",/simulation/]
  ]) {
    const changed=source.replace(before,after);
    assert.notEqual(changed,source);
    const mutation=timeoutModel(changed);
    assert.throws(()=>checkAnTT(mutation),error);
  }
  assert.throws(()=>timeoutModel(source.replace(".catch(reject)",".catch(resolve)")),/Review changes/);
  return proof;
}
