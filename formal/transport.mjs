// Compose the contracts of the actual .rt framing and source-span helpers
// with their callers. We reason about offsets, not the JSON or regex engine.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {prove} from "../mapper/proof.ts";
import {readModule} from "../mapper/interface.ts";

const read=name=>readFileSync(new URL("../mapper/"+name,import.meta.url),"utf8");
const wire=read("index.ts"), generator=read("generate.ts"), spans=read("spans.rt");

function model(transport,emit) {
  // The spec used below depends only on these verified postconditions.
  const [prefix,room,clamp]=readModule(spans);
  assert.deepEqual([prefix,room,clamp].map(f=>[f.name,f.requires.map(c=>c.text),f.ensures.map(c=>c.text)]),[
    ["payload_start",["separator ≤ 4294967291"],["result ≡ (separator + 4)","separator < result"]],
    ["remaining",["start ≤ size"],["(start + result) ≡ size","result ≤ size"]],
    ["clamp_offset",[],["result ≤ limit","requested ≤ limit → result ≡ requested","limit < requested → result ≡ limit"]]
  ]);
  const append=transport.match(/if \(chunk\.length (>|<|>=) remaining\(4294967295,pending\.length\)\) throw new RangeError\("Mapper buffer exceeds u32"\);\s+pending = Buffer\.concat\(\[pending,chunk\]\);/)?.[1];
  assert.ok(append,"Review buffer admission");
  const [_,frame,guard,operator,slice]=transport.match(
    /const start = payload_start\(separator\);\s+if \(length (>|<|>=) remaining\(4294967295,start\)\) throw new RangeError\("Invalid Content-Length"\);\s+if \(length (>|>=|<) remaining\(pending\.length,start\)\) break;\s+const end = start ([+-]) length;\s+const input = request\(JSON.parse\(pending\.toString\("utf8",start,end\)\)\);\s+pending = pending\.subarray\((end|start)\);/
  )??[];
  assert.ok(guard,"Review frame arithmetic");
  const accepts=op=>({">":"n ≤ room","<":"room ≤ n",">=":"n < room"})[op];
  const rejects=op=>({">":"room < n","<":"n < room",">=":"room ≤ n"})[op];
  const valid={">":"n ≤ space",">=":"n < space","<":"space ≤ n"}[guard];
  const incomplete={">":"space < n",">=":"space ≤ n","<":"n < space"}[guard];
  const end="(first "+operator+" n)";
  const consumed=slice==="end"?end:"first";
  assert.ok(transport.includes('pending.indexOf("\\r\\n\\r\\n")'));
  const limit=emit.match(/const start = clamp_offset\(valid \? raw : 0,source.length\);[\s\S]*?const length = clamp_offset\(requested,remaining\(source.length,(start|0)\)\);/)?.[1];
  assert.ok(limit,"Review diagnostic arithmetic");
  const field=emit.match(/mappings.push\(\[(text.length|start), name.length, (start|text.length), name.length, 0, identifierFeatures\]\);\s+text \+= name;/);
  assert.ok(field,"Review identifier offsets");
  const start=field[1]==="text.length"?"out":"src",source=field[2]==="start"?"src":"out";
  return `from Prim.Native.Nat use ℕ, ◌+◌, ◌-◌, ◌<◌, ◌≤◌
infix 4 ◌≡◌
abbrev ◌≡◌ : ℕ → ℕ → Type 0
x ≡ y = Path ℕ x y

-- A successful append preserves the invariant and a rejected chunk
-- would exceed the bound. Slicing a consumed prefix preserves it too.
pub appendFits : (pending room n : ℕ) → pending + room ≡ 4294967295 →
  (${accepts(append)} → pending + n ≤ 4294967295) ×
  (${rejects(append)} → 4294967295 < pending + n)
appendFits pending room n h = (λ x. omega, λ x. omega)
pub payloadFits : (first room n : ℕ) → first + room ≡ 4294967295 →
  (${accepts(frame)} → first + n ≤ 4294967295) ×
  (${rejects(frame)} → 4294967295 < first + n)
payloadFits first room n h = (λ x. omega, λ x. omega)
pub preserve : (size consumed : ℕ) → size ≤ 4294967295 → size - consumed ≤ 4294967295
preserve size consumed h = omega

-- A found delimiter has four bytes. That fact proves both .rt preconditions.
pub header : (size sep first : ℕ) → size ≤ 4294967295 → sep + 4 ≤ size →
  first ≡ sep + 4 → (sep ≤ 4294967291) × (first ≤ size)
header size sep first hs hd hf = omega

pub complete : (size sep first space n : ℕ) →
  first ≡ sep + 4 → first + space ≡ size → ${valid} →
  (${end} ≤ size) × (${end} ≡ sep + 4 + n) ×
  (${consumed} ≡ sep + 4 + n) × (size - ${consumed} < size)
complete size sep first space n hf hs hg = omega

pub waitForMore : (size first space n : ℕ) →
  first + space ≡ size → ${incomplete} → size < first + n
waitForMore size first space n hs hg = omega

pub diagnosticFits : (size start room width : ℕ) → start ≤ size →
  ${limit} + room ≡ size → width ≤ room → start + width ≤ size
diagnosticFits size start room width h hs hw = omega

-- The lexer returns a source identifier. Before appending the identical
-- identifier, text.length is its output offset. Later appends preserve it.
pub spanFits : (size src out width suffix : ℕ) → src + width ≤ size →
  (${source} ≡ src) × (${start} ≡ out) × (${source} + width ≤ size) ×
  (${start} + width ≤ out + width + suffix)
spanFits size src out width suffix hs = omega
`;
}

export function testTransport(checkAnTT) {
  prove(spans);
  const proof=model(wire,generator);
  checkAnTT(proof);
  for(const [old,change,goal] of [
    ["chunk.length > remaining","chunk.length < remaining","appendFits"],
    ["length > remaining(4294967295,start)","length >= remaining(4294967295,start)","payloadFits"],
    ["length > remaining(pending","length >= remaining(pending","waitForMore"],
    ["length > remaining(pending","length < remaining(pending","complete"],
    ["start + length","start - length","complete"],
    ["pending.subarray(end)","pending.subarray(start)","complete"],
    ["remaining(source.length,start)","remaining(source.length,0)","diagnosticFits"],
    ["mappings.push([text.length,","mappings.push([start,","spanFits"]
  ]){
    const broken=model(wire.replace(old,change),generator.replace(old,change));
    assert.notEqual(proof,broken);
    assert.throws(()=>checkAnTT(broken),new RegExp("TacticRefused: in ."+goal));
  }
  console.log("PASS complete and incomplete frames, progress, diagnostic bounds, mapping spans, buffer admission and eight mutations");
  return proof;
}
