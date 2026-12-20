// Run sequentially in an isolated fixture process. Control only the one
// timeout under test. All other timers are forwarded to the actual runtime.
import assert from "node:assert/strict";

export async function testTimeoutRuntime(timeout) {
  const schedule=globalThis.setTimeout, clear=globalThis.clearTimeout;
  const marker=129829;
  try {
    for(const scenario of ["reply","reject","throw","lateReply","lateReject","lateWithoutController","abortReject"]){
      const request=new Request("https://example.invalid/timeout");
      const init={};
      const controller=scenario==="lateWithoutController"?undefined:new AbortController();
      let cancels=0,aborts=0,clears=0,calls=0,armed=false,tick;
      const response=new Response(new ReadableStream({cancel(){cancels++;}}));
      const error=new Error("fetch failed");
      const deferred=Promise.withResolvers();
      const handle={};
      globalThis.setTimeout=(fn,ms,...args)=>{
        if(ms!==marker)return schedule(fn,ms,...args);
        assert.equal(tick,undefined);
        armed=true;
        tick=()=>{ if(armed){armed=false; fn();} };
        return handle;
      };
      globalThis.clearTimeout=timer=>{
        if(timer!==handle)return clear(timer);
        clears++;
        armed=false;
      };
      controller?.signal.addEventListener("abort",()=>{
        aborts++;
        if(scenario==="abortReject")deferred.reject(error);
      });
      const result=timeout(request,init,controller,{
        timeout:marker,
        fetch(a,b){
          calls++;
          assert.equal(this,undefined);
          assert.equal(a,request);
          assert.equal(b,init);
          if(scenario==="throw")throw error;
          return deferred.promise;
        }
      }).then(value=>({value}),error=>({error}));
      assert.equal(calls,1);
      assert.ok(armed);
      const late=scenario.startsWith("late")||scenario==="abortReject";
      if(late)tick();
      else if(scenario==="reply")deferred.resolve(response);
      else if(scenario==="reject")deferred.reject(error);

      // One real timer turn drains the Promise reactions. A stuck or missing
      // settlement cannot hang the suite or be mistaken for a successful run.
      let settled=false;
      result.then(()=>{settled=true;});
      await new Promise(resolve=>schedule(resolve,0));
      assert.equal(settled,true,scenario);
      const observed=await result;
      if(late){
        assert.equal(observed.error.name,"TimeoutError");
        assert.equal(observed.error.request,request);
      } else if(scenario==="reply")assert.equal(observed.value,response);
      else assert.equal(observed.error,error);
      assert.equal(cancels,0);
      assert.equal(clears,1);
      assert.equal(armed,false);
      tick();
      if(scenario==="lateReply"||scenario==="lateWithoutController")deferred.resolve(response);
      else if(scenario==="lateReject")deferred.reject(error);
      await new Promise(resolve=>schedule(resolve,0));
      assert.equal(aborts,late&&controller?1:0,scenario);
      assert.equal(cancels,scenario==="lateReply"||scenario==="lateWithoutController"?1:0,scenario);
      assert.equal(clears,1,scenario);
      assert.equal(await result,observed);
    }
  } finally {
    globalThis.setTimeout=schedule;
    globalThis.clearTimeout=clear;
  }
}
