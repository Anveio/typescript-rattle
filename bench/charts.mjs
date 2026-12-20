// Regenerate the public figures using only Node and the recorded trial rows.
import {readFileSync,writeFileSync,existsSync} from "node:fs";
process.chdir(import.meta.dirname);
const [headers,...lines]=readFileSync("runs.csv","utf8").trim().split(/\r?\n/);
const fields=headers.split(",");
const trials=lines.map(line=>Object.fromEntries(line.split(",").map((x,i)=>[fields[i],Number.isNaN(+x)?x:+x])));
const port=trials.filter(t=>t.mode==="port");
const slice=trials.filter(t=>t.mode==="slice");
const total=(rows,k)=>rows.reduce((n,r)=>n+r[k],0);
const median=nums=>{
  const x=[...nums].sort((a,b)=>a-b);
  return (x[Math.floor(x.length/2)]+x[Math.floor((x.length-1)/2)])/2;
};
const navy="#203760", teal="#007361", muted="#52637b", ink="#102543", pale="#e1e8ee";
const rect=(x,y,w,h,c,r=0)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`;
const text=(x,y,s,n,c=ink,w=500,a="start")=>`<text x="${x}" y="${y}" font-size="${s}" fill="${c}" font-weight="${w}" text-anchor="${a}">${n}</text>`;
const fmt=n=>n.toLocaleString("en-US");
const savings=(a,b)=>(100*(1-b/a)).toFixed(1)+"%";
function figure(file,kicker,title,desc,inner,caption){
  writeFileSync(file+".svg",`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 520" role="img" aria-labelledby="title desc">
  <title id="title">${title}</title><desc id="desc">${desc}</desc>
  <g font-family="Arial, Helvetica, sans-serif" style="font-variant-numeric:tabular-nums">
  ${rect(0,0,960,520,"#f8fafc",16)}
  ${text(42,44,16,kicker,teal,700)}
  ${text(918,44,16,"Anveio / typescript-rattle",muted,500,"end")}
  ${text(42,94,36,title,ink,700)}
  ${text(42,129,20,desc,muted)}
  ${inner}
  ${rect(42,457,876,1,pale)}
  ${text(42,491,17,caption,muted)}
  </g>
</svg>\n`);
}
function bars(y,label,a,b,metric,keys=["All eight","One function"]){
  const scale=462/Math.max(a,b);
  return text(42,y,21,label,ink,700)+text(918,y,20,metric,teal,700,"end")+
    [a,b].map((v,i)=>{
      const dy=y+34+i*34, color=i?teal:navy;
      return text(42,dy,18,keys[i],color,600)+rect(231,dy-16,462,18,pale,4)+
        rect(231,dy-16,+(v*scale).toFixed(2),18,color,4)+text(918,dy,20,fmt(v),color,700,"end");
    }).join("");
}
const o=[total(port,"output_tokens"),total(slice,"output_tokens")];
const t=[total(port,"total_tokens"),total(slice,"total_tokens")];
figure("tokens","01   /   AGENT USAGE","How many tokens did each port take?",
  "Five runs per approach, summed. Both groups started with the same TypeScript module.",
  bars(186,"Generated tokens",...o,savings(...o)+" fewer")+
  bars(340,"Total tokens including cached input",...t,savings(...t)+" fewer"),
  "Different coverage. The smaller port checks 1 of 8 functions and leaves 7 in TypeScript.");

const seconds=t=>(t.ms/1000).toFixed(1);
const lane=(r,y)=>{
  const base=port.find(x=>x.replicate===r), small=slice.find(x=>x.replicate===r);
  const x=a=>198+a.ms*0.029;
  return text(42,y+6,18,"Pair "+r,muted,600)+rect(x(small),y-2,x(base)-x(small),4,"#cbd7df",2)+
    [[small,teal,-1],[base,navy,1]].map(([item,c,side])=>
      `<circle cx="${x(item)}" cy="${y}" r="8" fill="${c}"/>`+
      text(x(item)+side*18,y+7,19,seconds(item)+" s",c,700,side===1?"start":"end")).join("");
};
const timeSaved=savings(total(port,"ms"),total(slice,"ms"));
figure("time","02   /   AGENT TIME",timeSaved+" less agent time for the smaller port",
  "All ten submissions passed on the first attempt. Each row pairs two independent runs.",
  text(42,184,17,"Elapsed time",muted,600)+text(540,184,18,"One function",teal,700,"end")+
  text(747,184,18,"All eight",navy,700)+[1,2,3,4,5].map((r,i)=>lane(r,222+i*43)).join(""),
  "Linear scale. Timings include local checks and exclude harness development and native CI.");

if(existsSync("feedback.json")){
  const samples=JSON.parse(readFileSync("feedback.json","utf8")).filter(r=>!r.warmup);
  const med=(accept,key)=>median(samples.filter(r=>r.valid===accept).map(r=>r[key]));
  const latency=(y,accept)=>{
    const a=med(accept,"native_ms"), b=med(accept,"tsc_ms");
    return bars(y,(accept?"Valid":"Invalid")+" calls · median ms",a,b,(a/b).toFixed(1)+"× time ratio",["Native Bazel","TypeScript"]);
  };
  figure("feedback","03   /   COMPILER FEEDBACK","How long until a changed call gets a verdict?",
    "Same literal arguments, one Linux runner. Warm-up excluded. Both tools agreed on every call.",
    latency(186,false)+latency(340,true),
    "TypeScript checks the call. Native Bazel also builds and verifies the Rattle library.");
}
