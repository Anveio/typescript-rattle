The target is the real priority and timestamp decisions in Ky's getRetryTimingHeader, in original.ts. The host provides Headers.get strings. A separate harness tests every possible presence mask and index. You supply policy.rt only, no wrappers or test changes. Names and parameter order below are mandatory. No dependency or environment changes. Run sh check.sh for an actual AnTT proof check. Maximum 3 attempts. Keep all failures, if any, and report attempts.

Use exactly the given requires (one per input); write guarded ensures that fully specify every result, with at least one clause for each distinct index. One guarded postcondition for each priority outcome is sufficient. Use identifiers and numbers, no calls or imports. Rattle subset example for a different two-way decision:
#[total]
pub fn missing(x: u32) -> u32
    requires { x ≤ 1 }
    ensures { x ≡ 0 → result ≡ 1 }
    ensures { 0 < x → result ≡ 0 }
{
    if x > 0 { 0 } else { 1 }
}
Only < or > in runtime conditions; nested if statements must be inside braces: else { if ... }. Use ≡ for specification equality, ≤ for bounds, multiple implications by chaining A → B → C. Use spaces around operators. u32 arithmetic + - *.

Implement allow_timestamp(index: u32) -> u32. The zero-based header index must be ≤ 4. Return 1 or 0 consistent with Ky's allowTimestamp column. Include five postconditions keyed by index. Use #[total] on every function.
Move all decision logic for this header policy to Rattle. Also implement first_header(a: u32, b: u32, c: u32, d: u32, e: u32) -> u32. Each flag must be ≤ 1 and indicates the presence of that header in the original order. Return the zero-based index of the first present header, or sentinel 5 if absent. Include six conditional postconditions for the six outcomes.
