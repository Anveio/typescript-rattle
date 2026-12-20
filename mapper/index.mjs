import { transform } from "./generate.mjs";
import { prove } from "./proof.mjs";

function mappedSource(source) {
  const mapped = transform(source);
  if (process.env.RATTLE_PROVE === "1" && !mapped.diagnostics?.length) {
    try { prove(source); }
    catch (error) {
      const start = error.start ?? 0;
      mapped.diagnostics = [{ start, length: 1, code: 102, messageText: error.message }];
    }
  }
  return mapped;
}

function handle(method,params) {
  switch (method) {
    case "initialize": return {positionEncoding:"utf-16", diagnosticSource:"rattle"};
    case "openProject": return {};
    case "closeProject": return null;
    case "transform": return mappedSource(params.content);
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
