// Run the real content mapper over pipes. Frame lengths count UTF-8 bytes,
// while both ends of an identifier mapping use UTF-16 code units.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {fileURLToPath} from "node:url";

const entry = fileURLToPath(new URL("../mapper/index.ts", import.meta.url));
const options = {env:{...process.env, RATTLE_PROVE:"0"}, timeout:5000};

function frame(id, method, params) {
  const body = JSON.stringify({jsonrpc:"2.0", id, method, params});
  return Buffer.from("Content-Length: " + Buffer.byteLength(body) + "\r\n\r\n" + body);
}

function responses(bytes) {
  const messages = [];
  const utf8 = new TextDecoder("utf-8", {fatal:true});
  while (bytes.length) {
    const split = bytes.indexOf("\r\n\r\n");
    assert.ok(split > 0, "missing response header");
    const match = /^Content-Length: (\d+)$/.exec(bytes.toString("ascii", 0, split));
    assert.ok(match, "invalid response header");
    const start = split + 4, end = start + Number(match[1]);
    assert.ok(end <= bytes.length, "truncated response");
    messages.push(JSON.parse(utf8.decode(bytes.subarray(start, end))));
    bytes = bytes.subarray(end);
  }
  return messages;
}

const content = "// 🧩\r\n#[total]\npub fn keep(value: u32) -> u32 requires { value ≤ 99 } { value }";
const invalid = "// 🧩\npub fn 🐟() -> u32 { 0 }";
const transform = frame("map", "transform", {content});
const cut = transform.indexOf("🧩") + 2;
assert.ok(cut > 2);
const child = spawn(process.execPath, [entry], options);
const output = [], errors = [];
child.stderr.on("data", chunk => errors.push(chunk));
child.stdout.on("data", chunk => output.push(chunk));
// The initialize reply acts as a barrier. No sleeps or assumptions about
// how many response frames a single stdout read contains.
child.stdout.once("data", () => child.stdin.end(Buffer.concat([
  transform.subarray(cut),
  frame(2, "transform", {content:invalid}),
  frame(3, "unknown"),
  frame(4, "transform", {content:42}),
  frame(5, "closeProject")
])));
child.stdin.write(Buffer.concat([frame(0, "initialize"), frame(1, "openProject"), transform.subarray(0, cut)]));
const [status, signal] = await once(child, "close");
assert.equal(status, 0, signal ?? Buffer.concat(errors).toString());
const replies = responses(Buffer.concat(output));
assert.deepEqual(replies.map(r => r.id), [0, 1, "map", 2, 3, 4, 5]);
for (const reply of replies) assert.equal(reply.jsonrpc, "2.0");
assert.deepEqual(replies[0].result, {positionEncoding:"utf-16", diagnosticSource:"rattle"});
assert.deepEqual(replies[1].result, {});
const mapped = replies[2].result;
assert.equal(mapped.extension, ".ts");
assert.equal(mapped.diagnostics, undefined);
assert.match(mapped.text, /readonly requires: "value ≤ 99"/);
assert.deepEqual(mapped.mappings.map(([out, width, src, length]) => {
  const name = content.slice(src, src + length);
  assert.equal(mapped.text.slice(out, out + width), name);
  assert.equal(src, content.indexOf(name));
  return name;
}), ["keep", "value", "value"]);
const [diagnostic] = replies[3].result.diagnostics;
assert.equal(diagnostic.code, 101);
assert.equal(invalid.slice(diagnostic.start, diagnostic.start + diagnostic.length), "🐟");
assert.deepEqual(replies[4].error, {code:-32603, message:"Unknown method unknown"});
assert.deepEqual(replies[5].error, {code:-32603, message:"Expected source content"});
assert.equal(replies[6].result, null); // A bad request must not poison the next frame.

async function reject(input, reason) {
  const child = spawn(process.execPath, [entry], options);
  const output = [], errors = [];
  child.stdout.on("data", chunk => output.push(chunk));
  child.stderr.on("data", chunk => errors.push(chunk));
  child.stdin.end(input);
  const [status] = await once(child, "close");
  assert.ok(status > 0, "expected frame rejection");
  assert.equal(output.length, 0);
  assert.match(Buffer.concat(errors).toString(), reason);
}
const invalidHeaders = ["X-Empty: 0", "Content-Length: -1", "Content-Length: 3x",
  "Content-Length: 4294967295", "Content-Length: 4294967296", "Content-Length: 2\r\ncontent-length: 2"];
await Promise.all([
  ...invalidHeaders.map(header => reject(header + "\r\n\r\n{}", /RangeError: Invalid Content-Length/)),
  reject("Content-Length: 2\r\n", /[Ee]rror: Incomplete mapper frame/),
  reject(transform.subarray(0, -1), /[Ee]rror: Incomplete mapper frame/)
]);
console.log("PASS mapper protocol, fragmented UTF-8, UTF-16 spans, request recovery and malformed frames");
