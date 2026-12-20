import assert from "node:assert/strict";
import {checkAnTT, prove} from "../mapper/proof.mjs";

// The lower bound on d must propagate against declaration order to reach a.
const source = `
pub fn chain(a: u32, b: u32, c: u32, d: u32) -> u32
    requires { a ≡ b }
    requires { b > c }
    requires { c ≥ d }
    requires { 7 < d }
    requires { a ≤ 9 }
    ensures { result ≡ 9 }
{ a }

pub fn identity(x: u32) -> u32 { x }

pub fn upper(x: u32) -> u32
    requires { x ≡ 4294967295 }
{ x }
`;

const {proof} = prove(source);
assert.match(proof, /witness0 = \(9, 9, 8, 8, omega\)/);
assert.match(proof, /witness1 = \(0, omega\)/);
assert.match(proof, /witness2 = \(4294967295, omega\)/);
console.log("PASS all five comparison operators, unconstrained input and maximum u32");

// Only change the proposed assignments. Keep the predicates and theorems
// fixed, and bypass the JS solver so the proof checker must catch the edit.
function reject(index, values) {
  const bad = proof.replace(new RegExp("^witness" + index + " = .*", "m"),
    "witness" + index + " = (" + values.join(", ") + ", omega)");
  assert.notEqual(bad, proof);
  assert.throws(() => checkAnTT(bad), new RegExp("TacticRefused: in .witness" + index));
}
reject(0, [9, 9, 8, 7]);
reject(1, [4294967296]);
reject(2, [0]);
console.log("PASS AnTT rejects a strict-bound violation, a u32 overflow and a false equality");

assert.throws(() => prove(source.replace("a ≤ 9", "a < 9")), /no valid u32 inputs/);
assert.throws(() => prove(source.replace("7 < d", "a < d")), /no valid u32 inputs/);
console.log("PASS impossible upper bound and positive cycle rejected before proof generation");
