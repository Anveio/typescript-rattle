import {readFileSync} from "node:fs";
import assert from "node:assert/strict";

let checks=0;
for(const [name,files] of [["ky",31],["ts-pattern",20]]){
  const read=dir=>readFileSync(new URL("./"+dir+"/"+name+".csv",import.meta.url),"utf8").trim();
  const latest=read("run");
  const [header,...rows]=latest.split("\n");
  assert.equal(header,"panel_percent,production_ts_files,production_helpers,generated_proved,generated_ts,proofs,witnesses,validation");
  assert.equal(rows.length,100);
  for(const [i,row] of rows.entries()){
    const n=i+1;
    assert.equal(row,[n,files,1,n-1,100-n,n,n,"pass"].join(","));
    checks+=Number(row.split(",")[5]);
  }
  assert.equal(latest,read("results"),"Replay differs from archived results for "+name);
  console.log(name,"matched all 100 archived rows with",files,"original TS files in the program");
}
console.log(checks,"function checks and the same number of input witnesses, including repeated checks");
