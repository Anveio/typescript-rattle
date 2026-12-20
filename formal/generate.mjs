import {readFileSync} from "node:fs";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";

export function model(rules) {
  const template=readFileSync(new URL("./order.antt.in",import.meta.url),"utf8");
  // Only the two tables and the cap are parameters of the audited model.
  // Any other edit must trigger a review of the recursive definitions.
  rules=rules.replaceAll("\r\n","\n");
  const skeleton=rules.replace(/^type Lower = .*$/m,"#lower")
    .replace(/^type AllowedOrders = .*$/m,"#policy")
    .replace(/Order<Decimal<N>, Decimal<\d+>>/,"#cutoff");
  assert.equal(createHash("sha256").update(skeleton).digest("hex"),
    "4c46acf6b7b7018eb1b45a01bade9cc2a6ec6acc61021fb69d044c4a207c775f",
    "Unreviewed change in mapper/rules.txt. Check the correspondence with order.antt.in.");
  const lower=JSON.parse(rules.match(/^type Lower = (.*)$/m)[1]);
  assert.ok(Array.isArray(lower) && lower.every(row=>typeof row==="string" && /^\d*$/.test(row)));
  assert.equal(lower.length,10);
  const entries=rules.match(/^type AllowedOrders = \{ (.*) \}$/m)[1].split(", ");
  assert.equal(entries.length,5);
  const policy=Object.fromEntries(entries.map(entry=>{
    const [,op,values]=entry.match(/^"([<≤>≥≡])": ((?:-1|0|1)(?: \| (?:-1|0|1))*)$/);
    return [op,values.split(" | ").map(Number)];
  }));
  assert.equal(Object.keys(policy).length,5);
  const cap=rules.match(/Order<Decimal<N>, Decimal<(\d+)>>/)[1];
  assert.match(cap,/^[1-9]\d{0,9}$/);
  const capSeq=[...cap].reduceRight((tail,d)=>"cons d"+d+" ("+tail+")","nil");
  const digits=Array.from({length:10},(_,n)=>n);
  const rels=["lt","eq","gt"];
  const table=["pub data Digit : Type 0 where",...digits.map(d=>"  d"+d+" : Digit"),
    "","abbrev numeral : Digit → ℕ",...digits.map(d=>"numeral d"+d+" = "+d),
    "","digitBound : (a : Digit) (k v : ℕ) → v < k → numeral a * k + v < 10 * k",
    ...digits.map(d=>"digitBound d"+d+" k v h = omega")];
  const choose=["abbrev choose : Digit → Digit → Rel → Rel"];
  const cases=[];
  for(const a of digits)for(const b of digits){
    const answer=a===b?"r":lower[b].includes(String(a))?"lt":"gt";
    const pair="d"+a+" d"+b;
    choose.push("choose "+pair+" r = "+answer);
    if(a!==b) cases.push("headCorrect "+pair+" r k l x y h hx hy hr = omega");
    else for(const r of rels) cases.push("headCorrect "+pair+" "+r+" k l x y h hx hy hr = omega");
  }
  const goals=[];
  const ops={"<":"x < y","≤":"x ≤ y",">":"y < x","≥":"y ≤ x","≡":"x ≡ y"};
  for(const [j,op] of Object.keys(ops).entries())for(const [i,rel] of rels.entries()){
    const label="policy"+j+"case"+i;
    const accepts=policy[op].includes(i-1);
    const result=accepts ? ops[op] : "("+ops[op]+") → 0 < 0";
    goals.push("pub "+label+" : (x y : ℕ) → Meaning "+rel+" x y → "+result,
      label+" x y h"+(accepts?"":" bad")+" = omega");
  }
  goals.push("", "abbrev cap : Sequence","cap = "+capSeq,
    "pub capCorrect : value cap ≡ 4294967295", "capCorrect = omega",
    "pub compareToLimit : (xs : Sequence) → Canonical xs → Meaning (order xs cap) (value xs) 4294967295",
    "compareToLimit xs h = orderCorrect xs cap h (omega, λ h100. omega)");
  return template.replace("-- DIGITS",table.join("\n"))
    .replace("-- LOWER",choose.join("\n")).replace("-- CASES",cases.join("\n"))
    .replace("-- POLICY",goals.join("\n"));
}
