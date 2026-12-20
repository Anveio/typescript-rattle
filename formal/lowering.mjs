// Instantiate the actual mapper operator rules with symbolic operands. Each
// emitted inequality represents a constraint right >= left + delta used when
// finding witnesses. Verify both implications to detect over- and under-checking.
import assert from "node:assert/strict";
import {lowerBounds,proposition} from "../mapper/proof.mjs";

export function lowering(bounds=lowerBounds,translate=proposition) {
  const specs={"<":"x < y","≤":"x ≤ y",">":"y < x","≥":"y ≤ x","≡":"x ≡ y"};
  const lines=["-- Equivalence of production bound constraints and proof predicates."];
  function implication(label,conditions,results){
    const goals=results.map(g=>"("+g+")").join(" × ");
    const term=conditions.map(h=>"("+h+") → ").join("")+goals;
    const hs=conditions.map((_,i)=>"h"+i).join(" ");
    lines.push("pub "+label+" : (x y : ℕ) → "+term,label+" x y "+hs+" = omega");
  }
  for (const [index,[op,spec]] of Object.entries(specs).entries()) {
    const constraints=[];
    bounds("x","y",op,(from,to,delta)=>{
      assert.ok([from,to].every(x=>x==="x"||x==="y") && [0,1].includes(delta));
      constraints.push(from+" + "+delta+" ≤ "+to);
    });
    assert.ok(constraints.length>0);
    const predicate=translate("x","y",op);
    assert.match(predicate,/^[xy] [<≤≡] [xy]$/);
    implication("boundsSound"+index,constraints,[spec]);
    implication("boundsComplete"+index,[spec],constraints);
    implication("predicateSound"+index,[predicate],[spec]);
    implication("predicateComplete"+index,[spec],[predicate]);
  }
  return lines.join("\n")+"\n";
}
