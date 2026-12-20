import { readFileSync } from "node:fs";
import { readInterface } from "./interface.mjs";

const rules = readFileSync(new URL("rules.txt", import.meta.url), "utf8");

function transform(source) {
  let api;
  try { api = readInterface(source); }
  catch (err) {
    const start = Math.max(0, source.indexOf("requires"));
    return {extension:".ts", text:"export {};", diagnostics:[
      {start, length: Math.min(8,source.length-start), code:101, messageText:err.message}
    ]};
  }
  const {name,a,b,op,condition,offsets} = api;
  const mappings = [];
  let text = rules + "\n/** Input validation only. Requires " + condition + ". */\nexport declare const ";
  function identifier(s,i) {
    mappings.push([text.length,s.length,offsets[i],s.length,0,1|8|64]);
    text += s;
  }
  identifier(name,0);
  text += ': { readonly requires: "'+condition+'"; check<const A extends number, const B extends number>(...args: [';
  identifier(a,1);
  text += ': A, ';
  identifier(b,2);
  text += ': B] & Requirement<A, B, "'+op+'", "requires { '+condition+' }">): readonly [A, B] };\n';
  return {extension:".ts",text,mappings};
}

function handle(method,params) {
  switch (method) {
    case "initialize": return {positionEncoding:"utf-16", diagnosticSource:"rattle"};
    case "openProject": return {};
    case "closeProject": return null;
    case "transform": return transform(params.content);
    default: throw new Error("Unknown method "+method);
  }
}

// TypeScript uses the Content-Length framing of the Language Server Protocol.
let pending = Buffer.alloc(0);
for await (const chunk of process.stdin) {
  pending = Buffer.concat([pending,chunk]);
  for (;;) {
    const i = pending.indexOf("\r\n\r\n");
    if (i < 0) break;
    const length = Number(/Content-Length:\s*(\d+)/i.exec(pending.toString("ascii",0,i))[1]);
    if (pending.length < i + 4 + length) break;
    const {id,method,params} = JSON.parse(pending.toString("utf8",i+4,i+4+length));
    pending = pending.subarray(i+4+length);
    const response = {jsonrpc:"2.0",id};
    try { response.result = handle(method,params); }
    catch (err) { response.error = {code:-32603,message:err.message}; }
    const body = JSON.stringify(response);
    process.stdout.write("Content-Length: "+Buffer.byteLength(body)+"\r\n\r\n"+body);
  }
}
