import assert from "node:assert/strict";
import {lower,prelude,template,mutants,type Check,type Bundle} from "./lower.ts";

// Match the loop as a closed sublanguage. Other independent obligations
// (transport.mjs, rpc.ts, emit.ts) check how decoded events are obtained.
const grammar=template("stream.syntax");
const version=["2.0","1.0"];
const id=["input.id","null"];
export function stream(source:string):Bundle {
  const start=source.indexOf("let pending =");
  assert.ok(start>0);
  const s=lower(grammar,source.slice(start),{
    successVersion:version, failureVersion:version,
    successKey:id, failureKey:id, code:["32603","32600"],
    measure:["Buffer.byteLength(body)","body.length"], eof:["!pending.length","pending.length"]
  });
  const keys:Record<string,string>={
    successVersion:s.successVersion==="2.0"?"2":"1",
    failureVersion:s.failureVersion==="2.0"?"2":"1",
    successKey:s.successKey==="input.id"?"key":"0",
    failureKey:s.failureKey==="input.id"?"key":"0",
    code:s.code,
    measure:s.measure==="body.length"?"units":"bytes",
    done:s.eof.startsWith("!")?"truncated":"finished",partial:s.eof.startsWith("!")?"finished":"truncated"
  };
  const proof=prelude+template("stream.antt.in").replace(/\$([a-zA-Z]+)/gu,(_,name:string)=>{
    assert.ok(Object.hasOwn(keys,name));
    return keys[name]!;
  });
  return {entries:[],proof};
}
export function testStream(source:string,check:Check){
  mutants(source,stream,check,[
    ['"2.0", id:input.id, result','"1.0", id:input.id, result',"orderedReplies"],
    ["id:input.id, result","id:null, result","orderedReplies"],
    ["id:input.id, error","id:null, error","orderedReplies"],
    ["code:-32603","code:-32600","orderedReplies"],
    ["Buffer.byteLength(body)","body.length","orderedReplies"],
    ["if (pending.length)","if (!pending.length)","orderedReplies"]
  ]);
}
