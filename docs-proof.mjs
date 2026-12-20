// Render only the reviewed proof inventory. No network or runtime toolchain
// is required to read the claims and assumptions, including offline.
import {mkdirSync,readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";

export function renderProofReport(repo,url,common) {
  const file="formal/bodies/report.json";
  const {hashes,coverage,scope,rejected,failures}=JSON.parse(readFileSync(file,"utf8"));
  for(const [path,digest] of Object.entries(hashes)){
    assert.equal(createHash("sha256").update(readFileSync(path)).digest("hex"),digest,"Stale proof report for "+path);
  }
  const total=coverage.length, direct=coverage.filter(r=>r.file.endsWith(".rt")).length;
  assert.equal(scope.directRattle,direct);
  assert.equal(coverage.filter(r=>r.expression).length,scope.conditionalTypeScript);
  assert.equal(total,direct+scope.conditionalTypeScript);
  assert.equal(scope.wholeProgramVerified,false);
  assert.equal(rejected,Object.values(failures).reduce((x,y)=>x+y,0));
  const src=repo+"/blob/main/";
  const esc=Bun.escapeHTML;
  function claim(name,item,rattle=false){
    const statement=rattle?item.contract.split(" and ").map(c=>"<code>"+esc(c)+"</code>").join("<br>"):esc(item.contract);
    return `<section><div class="tag">${name}</div><p>${statement}</p>
      <p class="assumes"><strong>${rattle?"Requires":"Assumes"}</strong> ${esc(item.assumes)}</p>
      <code class="goal">${esc(item.group)}/src/Lib.antt · ${esc(item.goal)}</code></section>`;
  }
  const files=[...new Set(coverage.map(r=>r.file))];
  const options=files.map(f=>'<option value="'+esc(f)+'">'+esc(f)+' ('+coverage.filter(r=>r.file===f).length+')</option>').join("");
  const entries=coverage.map(r=>{
    const rt=r.file.endsWith(".rt");
    const name=r.name==="<anonymous>"?"Callback · "+r.expression.goal:r.name;
    const location=r.file+":"+r.line;
    const anchor=r.file.replace(/[^a-zA-Z0-9]/g,"-")+"-"+r.line;
    return `<details data-file="${esc(r.file)}" id="${anchor}">
      <summary><span class="marking ${rt?'native':''}">${rt?"RT":"TS"}</span><b>${esc(name)}</b><code>${esc(location)}</code></summary>
      <div class="claim">${claim(rt?"Rattle contract":"Conditional property",r,rt)}
      ${rt?"":claim("TypeScript body",r.expression)}
      <p class="refs"><a href="${src}${esc(r.file)}#L${r.line}">View source ↗</a> <a href="#${anchor}">Link to proof entry</a></p></div>
    </details>`;
  }).join("\n");
  const html=`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>TypeScript and Rattle mapper proof report</title>
<meta name="description" content="Explore the mapper’s checked Rattle contracts and conditional TypeScript proofs by function, file, goal and assumption.">
<link rel="canonical" href="${url}proofs/">
<style>
${common}
.wrap{max-width:990px}.hero{padding:45px 0 30px}.hero p{max-width:860px;font-size:18px}
h1{font-size:clamp(38px,5vw,60px);margin:13px 0 16px}.shortcuts{font-size:15px;display:flex;gap:10px 23px;flex-wrap:wrap;margin-top:18px}
.stats{display:grid;grid-template-columns:repeat(3,1fr);background:#103737;color:#fff;margin-top:26px;padding:18px 0;border-radius:10px}
.stats div{padding:4px clamp(16px,3vw,38px);font-size:14px;line-height:1.4}.stats div+div{border-left:1px solid #486462}
.stats b{display:block;font:500 clamp(27px,4vw,40px)/1.15 ui-monospace,monospace;letter-spacing:-.055em;color:#e7fbbe;margin-bottom:5px}
.panel{margin-top:28px;display:grid;grid-template-columns:1fr minmax(180px,290px);gap:16px}
input,select{display:block;width:100%;height:44px;font:400 16px/1.4 system-ui;color:#173534;border:1px solid #a2b6b1;background:white;border-radius:6px;padding:0 12px;margin:5px 0}
label{font-weight:620;font-size:14px;min-width:0}#count,.hint{font-size:14px;color:#4a6561;line-height:1.6}
details{border-top:1px solid #c9d9cf;scroll-margin-top:10px}summary{list-style:none;cursor:pointer;display:grid;grid-template-columns:max-content minmax(0,1fr) max-content max-content;align-items:center;gap:14px;padding:16px 3px}
summary::-webkit-details-marker{display:none}summary:after{content:"+";font:22px monospace;color:#136550}details[open]>summary:after{content:"−"}
summary b{font:600 16px/1.4 ui-monospace,monospace;overflow-wrap:anywhere}summary code{color:#39635c;font-size:13px}
summary:hover,details[open]{background:#edf4ef}.marking{background:#e0e9f1;color:#264969;border-radius:5px;padding:4px 7px;font:600 12px/1.3 ui-monospace,monospace}
.marking.native{background:#c9ebd3;color:#135137}.claim{padding:0 54px 20px;overflow-wrap:anywhere}.claim section{margin:12px 0 22px}.claim p{margin:4px 0 10px;line-height:1.55}
.tag{font:650 12px/1.6 ui-monospace,monospace;letter-spacing:.08em;text-transform:uppercase;color:#116b59}.assumes,.refs{font-size:15px;color:#385853}.assumes strong{margin-right:5px;color:#203d36}.refs a{margin-right:16px}
.goal{font-size:13px;color:#4a6561}footer{margin-bottom:90px;border-top:1px solid #c9d9cf}footer h2{font-size:24px;margin-top:32px!important}
@media(max-width:640px){.stats div{font-size:12px;padding:0 11px}.panel{grid-template-columns:1fr;gap:9px}summary{grid-template-columns:max-content minmax(0,1fr) max-content;gap:4px 10px}summary code{grid-area:2 / 2 / 3 / 4}summary:after{grid-area:1 / 3}.claim{padding:0 15px 14px}.hero{padding:26px 0 19px}.hero p{font-size:16px}.shortcuts{gap:8px 14px}}
</style></head>
<body>
<header><div class="wrap"><a href="${url}"><span class="mark">ts → rt</span>Migration guide</a><a href="${repo}">GitHub ↗</a></div></header>
<div class="wrap">
<section class="hero">
<div class="label">typescript-rattle · Proof report</div>
<h1>What does the mapper prove?</h1>
<p>Each production function has a checked claim. Expand a row to see its assumptions. <strong>Whole-program verification remains open.</strong> The TypeScript proofs rely on the translators, host operations and contracts of called functions.</p>
<div class="stats"><div><b>${direct}</b>Direct Rattle contracts</div><div><b>${scope.conditionalTypeScript}</b>TypeScript bodies with conditional proofs</div><div><b>${rejected}</b>Rejected proof mutations</div></div>
<div class="shortcuts"><a href="${src}formal/bodies/README.md">Audit guide</a><a href="${src}${file}">Proof data</a><a href="${repo}/actions/workflows/mapper.yml">CI results</a><a href="#scope">What’s outside the count?</a></div>
</section>
<div class="panel"><label>Search functions and claims<input type="search" id="query" placeholder="Try remaining, parser or overflow"></label><label>Source file<select id="file"><option value="">All files</option>${options}</select></label></div>
<p id="count" role="status">${total} functions and callbacks</p>
<div id="list">${entries}</div>
<footer id="scope"><h2>What’s outside the count?</h2>
<p><a href="${src}formal/bodies/startup.ts">Startup</a> and <a href="${src}formal/bodies/stream.antt.in">reply ordering</a> have additional checks. The <a href="${src}formal/bodies/bridge.ts">interpreter proof</a> checks normal returns and contract agreement for all four parsed helpers. It assumes correct variable bindings and exact integer operations.</p>
<p>The <a href="${repo}/actions/runs/50627582505">verified Linux client</a> uses the four Rattle helpers and five callback translations. Those callbacks appear once under their TypeScript source. The client does not implement the entire mapper.</p>
<p class="hint">Build-time proof tooling, type aliases and JavaScript engines are outside the callable count. Multiple mutations can test one goal. Inspect generated proofs under <code>.rattle-proofs/bodies/</code> after running <code>bun run verify:source</code>.</p></footer>
</div>
<script>
const q=document.querySelector("#query"),f=document.querySelector("#file"),count=document.querySelector("#count");
const rows=[...document.querySelectorAll("details")].map(row=>[row,row.textContent.toLowerCase()]);
function filter(){
 const words=q.value.trim().toLowerCase().split(/\\s+/);
 let total=0;
 for(const [row,text] of rows){
   row.hidden=!!(f.value&&row.dataset.file!==f.value)||!words.every(word=>text.includes(word));
   if(!row.hidden)total++;
 }
 count.textContent=total?total+" of "+rows.length+" functions and callbacks":"No matches. Try another term or choose all files.";
}
function reveal(){
 const target=document.getElementById(location.hash.slice(1));
 if(!target||target.tagName!=="DETAILS")return;
 q.value=f.value="";filter();target.open=true;target.scrollIntoView();
}
q.addEventListener("input",filter);f.addEventListener("change",filter);
addEventListener("hashchange",reveal);filter();reveal();
</script></body></html>`;
  mkdirSync("docs/proofs",{recursive:true});
  writeFileSync("docs/proofs/index.html",html.replace(/[ \t]+$/gm,""));
}
