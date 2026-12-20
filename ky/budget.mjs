import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";

const template = readFileSync(new URL("./budget.antt.in",import.meta.url),"utf8");

function one(text,pattern) {
  const hits = [...text.matchAll(pattern)];
  assert.equal(hits.length,1,"Expected one match for "+pattern);
  return hits[0].slice(1);
}

// Parse whole declarations with a narrow, fail-closed grammar. The surrounding
// source inventory checks the unmodified Ky tree before these tests run.
function model(ky,constants,guards) {
  const compact = ky.split("\n").filter(line=>!line.trim().startsWith("//")).join(" ").replace(/\s+/g," ");
  const [first,second] = one(compact,/#getRemainingTotalTimeout\(\): number \{ return Math\.max\(0, (this\.#deadline|getCurrentTime\(\)) - (this\.#deadline|getCurrentTime\(\))\); \}/g);
  assert.notEqual(first,second);
  const swapped = first==="getCurrentTime()";
  const remaining = [
    "abbrev remaining : Observation → Budget",
    "remaining forever = "+(swapped?"drained":"unlimited"),
    "remaining due = drained",
    "remaining (ahead n) = "+(swapped?"drained":"positive n"),
    "remaining (past n) = "+(swapped?"positive n":"drained")
  ];

  const [operator,whenDisabled] = one(compact,/#getEffectiveTimeout\(\): number \| undefined \{ const remainingTotal = this\.#getRemainingTotalTimeout\(\); if \(remainingTotal === 0\) \{ throw new TimeoutError\(this\.#sentRequest\); \} const effectiveTimeout = Math\.(min|max)\(this\.#options\.timeout === false \? Number\.POSITIVE_INFINITY : this\.#options\.timeout, remainingTotal\); return effectiveTimeout === Number\.POSITIVE_INFINITY \? (undefined|0) : effectiveTimeout; \}/g);
  const minimum = operator==="min";
  const noTimer = whenDisabled==="undefined"?"omit_timer":"timer 0";
  const effective = [
    "abbrev effective : Attempt → Budget → Order → Wait",
    "effective a drained o = fail_now",
    "effective disabled unlimited o = "+noTimer,
    "effective (enabled m) unlimited o = "+(minimum?"timer m":noTimer),
    "effective disabled (positive n) o = "+(minimum?"timer (n + 1)":noTimer),
    "effective (enabled m) (positive n) o = timer (smaller o (n + 1) m)"
  ];
  const [fallback,readMin,tie] = one(compact,/#getErrorDataTimeout\(request: Request\): ErrorDataTimeout \{ const errorDataTimeout = this\.#options\.timeout === false \? ([0-9_]+) : this\.#options\.timeout; const remainingTotal = this\.#getRemainingTotalTimeout\(\); if \(remainingTotal === 0\) \{ throw new TimeoutError\(request\); \} return \{ milliseconds: Math\.(min|max)\(errorDataTimeout, remainingTotal\), fromTotalTimeout: remainingTotal (<=|<) errorDataTimeout, \}; \}/g);
  const read = [
    "abbrev body_cap : ℕ → Attempt → ℕ",
    "body_cap scale disabled = "+fallback.replaceAll("_","")+" * scale",
    "body_cap scale (enabled n) = n",
    "abbrev origin : Order → Origin",
    "origin below = total",
    "origin same = "+(tie==="<="?"total":"attempt"),
    "origin above = attempt",
    "abbrev body : ℕ → Attempt → Budget → Order → Read",
    "body scale a drained o = expired",
    "body scale a unlimited o = "+(readMin==="min"?"read_for (body_cap scale a) attempt":"unbounded_read"),
    "body scale a (positive n) o = read_for ("+(readMin==="min"?"read_min":"read_max")+" o (n + 1) (body_cap scale a)) (origin o)"
  ];
  const [eq] = one(compact,/#throwIfTotalTimeoutExhausted\(request: Request = this\.#sentRequest\): void \{ if \(this\.#getRemainingTotalTimeout\(\) (===|!==) 0\) \{ throw new TimeoutError\(request\); \} \}/g);
  const [not] = one(compact,/const throwIfTotalTimeoutReached = \(\{fromTotalTimeout\}: ErrorDataTimeout\): void => \{ if \((!?)fromTotalTimeout\) \{ throw new TimeoutError\(request\); \} this\.#throwIfTotalTimeoutExhausted\(request\); \};/g);
  const expired = eq==="==="?"raise_timeout":"proceed";
  const alive = eq==="==="?"proceed":"raise_timeout";
  const guard = [
    "abbrev guard : Budget → Guard",
    "guard drained = "+expired,
    "guard (positive n) = "+alive,
    "guard unlimited = "+alive,
    "abbrev error_guard : Origin → Budget → Guard",
    "error_guard total b = "+(not?"read_clock (guard b)":"raise_timeout"),
    "error_guard attempt b = "+(not?"raise_timeout":"read_clock (guard b)")
  ];
  const [max] = one(constants,/^export const maxSafeTimeout = ([0-9_]+);$/gm);
  one(guards,/^export const isNonNegativeNumber = \(value: unknown\): value is number => typeof value === 'number' && value >= 0;$/gm);
  const [strict] = one(compact,/const validateTimeoutOption = \(value: unknown, name: 'timeout' \| 'totalTimeout'\): void => \{ if \(value === false\) \{ return; \} if \(!isNonNegativeNumber\(value\)\) \{ throw new TypeError\([^;]+\); \} if \(value (>|>=) maxSafeTimeout\) \{ throw new RangeError\([^;]+\); \} \};/g);
  const validation = [
    "abbrev maximum : ℕ",
    "maximum = "+max.replaceAll("_",""),
    "abbrev validate : Input → Validation",
    "validate off = ok",
    "validate invalid = type_error",
    "validate (numeric below) = ok",
    "validate (numeric same) = "+(strict===">"?"ok":"range_error"),
    "validate (numeric above) = range_error",
    "validate infinity = range_error"
  ];
  return template.replace("-- GAP",swapped?"t - d":"d - t")
    .replace("-- MIN","smaller below x y = "+(minimum?"x":"y")+"\nsmaller same x y = x\nsmaller above x y = "+(minimum?"y":"x"))
    .replace("-- REMAINING",remaining.join("\n")).replace("-- EFFECTIVE",effective.join("\n"))
    .replace("-- READ PLAN",read.join("\n")).replace("-- GUARDS",guard.join("\n"))
    .replace("-- VALIDATE",validation.join("\n"));
}

export function testBudget(root,checkAnTT) {
  const load=file=>readFileSync(join(root,"source",file),"utf8").replaceAll("\r\n","\n");
  const input=[load("core/Ky.ts"),load("core/constants.ts"),load("utils/is.ts")];
  const proof=model(...input);
  checkAnTT(proof);
  for(const [index,before,after,goal] of [
    [0,"this.#deadline - getCurrentTime()","getCurrentTime() - this.#deadline",/drops|timeout|no_deadline/],
    [0,"Math.min(this.#options.timeout === false","Math.max(this.#options.timeout === false",/bounded/],
    [0,"? undefined : effectiveTimeout","? 0 : effectiveTimeout",/both_disabled/],
    [0,"=== false ? 10_000 :","=== false ? 1_000 :",/default_body/],
    [0,"remainingTotal <= errorDataTimeout","remainingTotal < errorDataTimeout",/tie_is_total/],
    [0,"Math.min(errorDataTimeout","Math.max(errorDataTimeout",/uncapped_read/],
    [0,"if (fromTotalTimeout)","if (!fromTotalTimeout)",/no_extra_read/],
    [0,"void {\n\t\tif (this.#getRemainingTotalTimeout() === 0)","void {\n\t\tif (this.#getRemainingTotalTimeout() !== 0)",/exhausted/],
    [0,"if (value > maxSafeTimeout)","if (value >= maxSafeTimeout)",/accepts_limit/],
    [1,"2_147_483_647","2_147_483_648",/cap_value/]
  ]) {
    const values=input.slice();
    values[index]=input[index].replace(before,after);
    assert.notEqual(values[index],input[index]);
    const changed=model(...values);
    assert.throws(()=>checkAnTT(changed),goal);
  }
  return {proof,ids:["230:31","834:38","873:2","887:2","1020:2","1270:2"].map(p=>"source/core/Ky.ts:"+p),assumptions:[
    "Validated stable timeout values, native Math.min and Math.max, finite clock readings and either a finite deadline or the disabled +Infinity marker. No NaN. A backwards clock can increase remaining time.",
    "Finite durations use non-negative ticks at a shared scale. The clamp uses the observed signed difference when subtraction rounds. Exact deadline-minus-clock arithmetic is proved for exact ticks. Comparisons use the host ordering, identifying signed zeros.",
    "TimeoutError construction and request lookup are assumed to succeed. Proofs cover the decision to throw and the selected timeout, not exception text, request identity, event-loop scheduling or clock accuracy."
  ]};
}
