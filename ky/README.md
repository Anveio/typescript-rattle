# Incremental TypeScript to Rattle migration in Ky

We took [Ky 2.3.0](https://github.com/sindresorhus/ky/tree/1feef4d0774c3704a5bf1e36f3c9f4e10367b72a), a Fetch-based HTTP client, from TypeScript 5.9 to 7.1.2 in a disposable checkout. We used Bun 1.5.0 to run the original client and two versions of its retry-header policy. We also wrote AnTT proofs for selected properties of the original TypeScript.

**Ky is partially verified.** We did not complete a full Rattle rewrite. There is no measured whole-project token saving.

## How much of the real production code has a proof?

[The inventory](inventory.mjs) pins the contents of all 31 original production files before any edits. It finds 178 callable bodies and 21 module initialization units. Ten files contain only types. No synthetic helpers enter the counts. Each token of TypeScript 7.1.2's ESNext JavaScript output is assigned to its innermost callable or module so nested functions cannot be counted twice.

| Measure | With a checked property | Total | Share |
|---|---:|---:|---:|
| Callable bodies | 44 | 178 | 24.72% |
| Module initializations | 0 | 21 | 0% |
| All production units | 44 | 199 | 22.11% |
| Emitted JS syntax tokens in those units | 1,400 | 13,907 | 10.07% |

The last row measures the size of the units that have at least one checked property. It does not measure how many individual statements have been proved correct. JavaScript syntax tokens are unrelated to the model usage counters below. [Every unit and its status](coverage.json) is public. The remaining 134 callable bodies and 21 module initializations are open.

## What was proved?

**The mapper path** moves two real decisions from [getRetryTimingHeader](https://github.com/sindresorhus/ky/blob/1feef4d0774c3704a5bf1e36f3c9f4e10367b72a/source/core/retry-timing.ts#L25-L41) to Rattle. [The first version](policy/partial.rt) proves which header indices permit epochs. [The second](policy/both.rt) also proves which of five headers takes precedence, including the no-header case. [Native Rattle](https://github.com/Anveio/typescript-rattle/actions/runs/50619373064) and the mapper's AnTT verifier accepted both. JavaScript still performs the lazy reads, preserves strings and forwards exceptions. The full callable stays outside the numerator.

**The source-model path** uses custom extractors and AnTT to check properties of the original TypeScript. Each extractor recognizes specific source constructs. A change to an operator, branch, class, or value changes the generated proof or requires review. These models are separate from the Rattle content mapper.

| Source-linked model | Bodies | JS tokens | Property and boundary |
|---|---:|---:|---|
| [Multipart strings](body.antt.in) | 2 | 38 | Canonical CRLF and exact escaping of CR, LF and quotes for arbitrary input strings under standard replacement semantics. |
| [Value guards](guards.antt.in) | 3 | 40 | Results over 14 input classes including NaN, signed zeros, infinity and revoked object proxies. |
| [Cross-realm guards](guards.mjs) | 10 | 171 | Order and short-circuit behavior given JS brand, name, tag and instance observations. A brand may be forged. |
| [Timeout race](timeout.antt.in) | 4 | 129 | A late successful response triggers one cancellation attempt. All finite modeled timer, response and rejection schedules agree with a reference policy. Requires ordinary promises and cleanup before the next timer. |
| [Options and methods](options.antt.in) | 8 | 281 | Own-key forwarding, search parameter decisions, method normalization and four callbacks with standard host operations. The enclosing retry normalizer remains open. |
| [Error creation](errors.antt.in) | 8 | 301 | Message assembly, identity and field writes with ordinary construction and stable reads. |
| [Timeout budgets](budget.antt.in) | 6 | 274 | Clamping, limits, ties and timeout decisions under ordered numeric observations. Monotonicity assumes a nondecreasing clock. |
| [Progress reporting](progress.antt.in) | 3 | 166 | Ordered finite chunks, exact cumulative bytes under representable sums and a final 100% event. Assumes normal completion and no reentrancy. |

The models trust the extractors, correspondence with JavaScript, and the stated host observations. AnTT does not supply a complete operational semantics for Bun, Fetch, promises, regexes or streams here. We cannot infer whole-program correctness by adding the rows. No new upstream bug is claimed from seeded mutations.

## What did the agent work cost?

[Recorded proof work](proof-usage.csv) uses differences in cumulative usage counters at completed agent task boundaries. The five source-model tasks include extraction, proofs and mutation tests. The inventory is a separate measurement.

| Work | Generated tokens | Input including cache | Cached input | Total tokens |
|---|---:|---:|---:|---:|
| Five proof tasks for 44 bodies | 44,717 | 10,262,552 | 10,141,663 | 10,307,269 |
| Production inventory and its tests | 8,235 | 3,091,535 | 3,053,680 | 3,099,770 |
| Combined | 52,952 | 13,354,087 | 13,195,343 | 13,407,039 |

Long inherited contexts and repeated tool calls dominate the input count. The combined uncached input plus output is 211,696 tokens. These figures exclude coordination, the shared mapper and Bun implementation, the integration harness, native CI, documentation and the following two trials. They are partial engineering costs, with no extrapolation to 100%.

### One real policy, two migration scopes

Two independent sessions each received the original function, a syntax example, an assignment and an AnTT check command. Each passed on its first attempt. The agent supplied the Rattle policy. We supplied the host wrapper, acceptance tests and compiler setup separately.

| Assignment | Generated | Total incl. cached input | Agent time |
|---|---:|---:|---:|
| [Timestamp interpretation](policy/partial.md) | 386 | 59,587 | 13.30 s |
| [Timestamp and header priority](policy/both.md) | 645 | 60,213 | 18.15 s |

[Raw usage](policy/usage.csv) · [Integration harness](production.mjs)

Each trial measures one policy-writing task, with different obligations and only one observation per assignment. Both implementations retain TypeScript host code. An equivalent full rewrite comparison requires a Rattle implementation of the public API, hooks, cancellation, streaming, parsing and error paths that passes the same acceptance criteria. Neither the cost nor the savings for that comparison are known.

## Reproduce on Bun

From the repository root, use Git and the latest stable Bun. The first setup builds the pinned AnTT checker with rustup. You can instead point `ANTT` at an existing checker.

```sh
bun install --frozen-lockfile --ignore-scripts
bun run setup:antt
bun run test:ky
```

The command checks the production inventory against an independent Bun emit, runs the source-linked proofs and their mutation controls, and builds the entire pinned production tree before and after both changes. It tests all 32 header presence masks with real Headers and instrumented reads, five exception points, seven timeout scenarios and public HTTP success and retry through an in-process transport. It also requires a bad literal and a broken Rattle implementation to fail. This is a focused suite. It does not run Ky's entire upstream test suite.

```sh
KY_MIN_PROPERTY_PERCENT=1 bun run test:ky
KY_MIN_PROPERTY_PERCENT=100 bun run test:ky  # currently fails
```

The optional threshold measures emitted-token weight in original units having a checked property. Raising it never adds generated functions. A passing threshold alone would still require review of the guarantees and assumptions. Inspect `ky/run/coverage.json` and `ky/run/proofs/`. Set `KEEP_FIXTURES=1` to inspect the migrated copy. Set `KY_SOURCE` to a pristine checkout for an offline source replay.

[Migration guide](../docs/typescript-to-rattle-migration.md) · [Ky license](UPSTREAM-LICENSE) · [Earlier synthetic stress test](../dogfood/README.md)
