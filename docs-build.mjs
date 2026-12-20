// Build the static GitHub Pages guide from the same Markdown shown on GitHub.
import {readFileSync,writeFileSync} from "node:fs";
import {renderProofReport} from "./docs-proof.mjs";
import assert from "node:assert/strict";
process.chdir(import.meta.dirname);
const url="https://anveio.github.io/typescript-rattle/";
const repo="https://github.com/Anveio/typescript-rattle";
const title="Incremental TypeScript to Rattle migration with Bun";
const description="Migrate TypeScript to Rattle one function at a time with Bun, TypeScript 7.1 content mappers and AnTT. Check preconditions in tsc and prove contracts in CI.";
const source=readFileSync("docs/typescript-to-rattle-migration.md","utf8");
const article=Bun.markdown.html(source)
  .replaceAll('href="../','href="'+repo+'/blob/main/');
const intro=article.indexOf("<h2>");
const toc=["Choose a contract","Install the mapper","Move a function","Prove it in CI","Expand coverage","Common questions"];
const sections=["contract","setup","migrate","proofs","coverage","faq"];
let i=0;
const body=article.slice(intro).replaceAll("<h2>",()=>'<h2 id="'+sections[i++]+'">');
assert.equal(i,sections.length);
const nav=toc.map((name,j)=>'<a href="#'+sections[j]+'"><span>0'+(j+1)+'</span>'+name+'</a>').join("");
const schema={"@context":"https://schema.org","@type":"TechArticle",headline:title,description,
  url,inLanguage:"en",author:{"@type":"Organization",name:"Anveio",url:"https://github.com/Anveio"},
  about:{"@type":"SoftwareSourceCode",name:"typescript-rattle",codeRepository:repo,programmingLanguage:["TypeScript","Rattle"]}};
const html=`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta name="description" content="${description}">
<link rel="canonical" href="${url}">
<meta property="og:title" content="${title}"><meta property="og:type" content="article">
<meta property="og:description" content="${description}"><meta property="og:url" content="${url}">
<meta name="twitter:card" content="summary">
<script type="application/ld+json">${JSON.stringify(schema)}</script>
<style>
*{box-sizing:border-box}body{margin:0;color:#192c31;background:#fbfcf8;font:17px/1.68 system-ui,sans-serif}
a{color:#086754;text-decoration-thickness:1px;text-underline-offset:3px}a:hover{color:#003838}
.wrap{width:min(1090px,90%);margin:auto}header{border-bottom:1px solid #d7e0da}
header div{display:flex;justify-content:space-between;align-items:center;min-height:76px;gap:18px}
header a{color:#182f34;text-decoration:none;font-weight:650;font-size:15px;letter-spacing:-.02em}
.mark{display:inline-block;background:#113c39;color:#e7fbbe;border-radius:7px;font:bold 15px/32px monospace;padding:0 9px;margin-right:10px}
.hero{padding:62px 0 41px;border-bottom:1px solid #c9d9cf}
.label,nav b{font:600 12px/1.5 ui-monospace,monospace;color:#0b7059;text-transform:uppercase;letter-spacing:.1em}
h1,h2,h3{line-height:1.14;letter-spacing:-.036em;text-wrap:balance}
h1{font-size:clamp(40px,5.5vw,68px);max-width:970px;margin:20px 0}
.hero p{font-size:clamp(18px,2vw,21px);color:#3c5858;max-width:790px;margin:0}
main{display:grid;grid-template-columns:235px minmax(0,740px);gap:clamp(30px,6vw,90px);padding:42px 0 72px}
nav{position:sticky;top:32px;align-self:start}nav b{display:block;padding:4px 0 15px}
nav a{display:block;text-decoration:none;font-size:14px;font-weight:560;color:#304b4c;padding:7px 0}
nav a:hover,nav a.current{color:#006842;text-decoration:underline}nav a span{color:#687e78;font-size:12px;margin-right:12px;font-family:monospace}
h2{font-size:clamp(28px,3vw,36px);margin:60px 0 20px;scroll-margin-top:24px}h2:first-child{margin-top:0}
h3{margin:38px 0 15px;font-size:24px}p{margin:16px 0}
article{min-width:0}article>p:last-child{border-top:1px solid #ccd9d4;padding-top:26px;margin-top:48px;font-size:15px}
code{font: .89em/1.65 ui-monospace,SFMono-Regular,Consolas,monospace}
p code{color:#125d4b;background:#e9f1eb;border-radius:4px;padding:.12em .3em;overflow-wrap:anywhere}
pre{margin:22px 0;background:#102d31;color:#e0f7e9;padding:22px;border-radius:10px;overflow:auto;line-height:1.45;tab-size:2}
pre code{font-size:14px}
@media(max-width:820px){main{display:block;padding-top:26px}nav{position:static;margin-bottom:35px;display:grid;grid-template-columns:1fr 1fr;gap:0 8px}
nav b{grid-column:1/-1}nav a{font-size:13px}nav a span{margin-right:6px}.hero{padding:34px 0}
header div{min-height:62px}body{font-size:16px}.mark{font-size:12px;margin-right:6px}header a{font-size:13px}
pre{padding:16px}pre code{font-size:13px}}
</style></head>
<body>
<header><div class="wrap"><a href="${repo}"><span class="mark">ts → rt</span>typescript-rattle</a><a href="${repo}">GitHub ↗</a></div></header>
<div class="wrap"><section class="hero"><div class="label">Migration guide · Bun &amp; TypeScript 7.1</div>${article.slice(0,intro)}</section>
<main><nav aria-label="Contents"><b>In this guide</b>${nav}</nav><article>${body}</article></main></div>
<script>
const headings=[...document.querySelectorAll("h2")],links=[...document.querySelectorAll("nav a")];
function highlight(){
 const index=Math.max(0,headings.findLastIndex(h=>h.getBoundingClientRect().top<innerHeight*.38));
 links.forEach((link,i)=>link.classList.toggle("current",i===index));
}
highlight();addEventListener("scroll",highlight,{passive:true});
</script></body></html>
`;
writeFileSync("docs/index.html",html);
writeFileSync("docs/.nojekyll","");
writeFileSync("docs/sitemap.xml",'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>'+url+'</loc></url><url><loc>'+url+'proofs/</loc></url></urlset>\n');
renderProofReport(repo,url,html.split("<style>")[1].split("</style>")[0]);
