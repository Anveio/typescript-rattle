import {readFileSync,writeFileSync} from "node:fs";
process.chdir(import.meta.dirname);
const [header,...records]=readFileSync("trials.csv","utf8").trim().split("\n").map(line=>line.split(","));
const data=records.map(r=>Object.fromEntries(header.map((k,i)=>[k,r[i]])));
const sum=(mode,key)=>data.reduce((n,d)=>n+(d.mode===mode?Number(d[key]):0),0);
const ink="#152e32", muted="#445d62", green="#00755e";
const text=(x,y,size,label,color=ink,bold=false,end=false)=>
  '<text x="'+x+'" y="'+y+'" fill="'+color+'" font-size="'+size+'" font-weight="'+(bold?700:400)+'" text-anchor="'+(end?"end":"start")+'">'+label+'</text>';
const rect=(x,y,w,h,fill)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" fill="'+fill+'" rx="3"/>';
const svg=['<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 960 510" role="img" aria-labelledby="title description">',
  '<title id="title">Binding two Ky retry policies to TypeScript</title>',
  '<desc id="description">Each row compares five agents reusing the mapper with five writing a binding by hand. Relative bars start at zero. Totals include all attempts.</desc>',
  '<g font-family="Arial, Helvetica, sans-serif" style="font-variant-numeric:tabular-nums">',
  rect(0,0,960,510,"#f8faf6"),
  text(40,42,15,"TYPESCRIPT 7.1    /    BUN 1.5    /    5 RUNS PER APPROACH",green,true),
  text(40,87,34,"Binding two Ky retry policies to TypeScript",ink,true),
  text(40,123,18,"All ten agents passed the same checks on their first attempt. Values are group totals.",muted),
  text(40,174,16,"Metric",muted,true),
  text(278,174,16,"Relative to manual",muted,true),
  text(642,174,16,"Manual",muted,true,true),text(777,174,16,"Mapper",green,true,true),text(915,174,16,"Reduction",muted,true,true)];
for(const [i,[key,label]] of [["output_tokens","Generated tokens"],["ms","Agent time"],["uncached_plus_output","Uncached input + output"],["total_tokens","Total including cache"]].entries()){
  const m=sum("manual",key), r=sum("reuse",key), y=218+i*59;
  const fmt=n=>key==="ms"?(n/1000).toFixed(2)+" s":n.toLocaleString("en-US");
  svg.push(rect(40,y-30,875,1,"#d5dfd8"),text(40,y+6,18,label,ink,i===0),
    rect(278,y-8,244,16,"#d6e0db"),rect(278,y-8,244*r/m,16,green),
    text(642,y+6,19,fmt(m),ink,false,true),text(777,y+6,19,fmt(r),green,true,true),
    text(915,y+6,19,(100-100*r/m).toFixed(1)+"%",ink,true,true));
}
svg.push(rect(40,433,875,1,"#d5dfd8"),text(40,469,17,"Both groups received the Rattle code, proof command and tests. Setup time is excluded.",muted),"</g></svg>");
writeFileSync("reuse.svg",svg.join("\n")+"\n");
