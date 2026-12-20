import "./runtime.ts";
import {diagnostic, transform, type Mapped} from "./generate.ts";
import {prove} from "./proof.ts";

const {payload_start, remaining} = await import("./spans.rt");

function mappedSource(source: string): Mapped {
  const mapped = transform(source);
  if (process.env.RATTLE_PROVE === "1" && !mapped.diagnostics?.length) {
    try { prove(source); }
    catch (error) { mapped.diagnostics = [diagnostic(source,error,102)]; }
  }
  return mapped;
}

type Request = {id: number | string | null; method: string; params?: unknown};

function request(value: unknown): Request {
  if (!value || typeof value !== "object" || !("method" in value) || typeof value.method !== "string")
    throw new Error("Missing mapper method");
  const id = "id" in value ? value.id : null;
  if (id !== null && typeof id !== "number" && typeof id !== "string")
    throw new Error("Unexpected request ID");
  return {id, method:value.method, params:"params" in value ? value.params : undefined};
}

function handle({method,params}: Request) {
  switch (method) {
    case "initialize": return {positionEncoding:"utf-16", diagnosticSource:"rattle"};
    case "openProject": return {};
    case "closeProject": return null;
    case "transform":
      if (!params || typeof params !== "object" || !("content" in params) || typeof params.content !== "string")
        throw new Error("Expected source content");
      return mappedSource(params.content);
    default: throw new Error("Unknown method "+method);
  }
}

// Decode only complete frames, even when chunks split a UTF-8 sequence.
let pending = Buffer.alloc(0);
for await (const chunk of process.stdin) {
  if (chunk.length > remaining(4294967295,pending.length)) throw new RangeError("Mapper buffer exceeds u32");
  pending = Buffer.concat([pending,chunk]);
  for (;;) {
    const separator = pending.indexOf("\r\n\r\n");
    if (separator < 0) break;
    const headers = pending.toString("latin1",0,separator).split("\r\n");
    const lengths = headers.filter(line=>/^Content-Length:/i.test(line));
    const match = lengths.length === 1 && /^Content-Length:[ \t]*([0-9]+)[ \t]*$/i.exec(lengths[0] ?? "");
    const length = match ? Number(match[1]) : NaN;
    if (!Number.isSafeInteger(length) || length > 4294967295)
      throw new RangeError("Invalid Content-Length");
    const start = payload_start(separator);
    if (length > remaining(4294967295,start)) throw new RangeError("Invalid Content-Length");
    if (length > remaining(pending.length,start)) break;
    const end = start + length;
    const input = request(JSON.parse(pending.toString("utf8",start,end)));
    pending = pending.subarray(end);
    let response;
    try { response = {jsonrpc:"2.0", id:input.id, result:handle(input)}; }
    catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      response = {jsonrpc:"2.0", id:input.id, error:{code:-32603,message}};
    }
    const body = JSON.stringify(response);
    process.stdout.write("Content-Length: "+Buffer.byteLength(body)+"\r\n\r\n"+body);
  }
}
if (pending.length) throw new Error("Incomplete mapper frame");
