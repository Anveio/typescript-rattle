# What does an agent save by reusing the mapper?

For **one binding task** with the dependencies and Rattle code supplied, agents using this mapper generated **57.4% fewer tokens** and finished in **32.9% less time** across five pairs. Counting all input, including cache hits, the token reduction was **0.7%**. All ten agents passed on the first attempt.

![Agent time and token totals across five paired trials of two Ky retry functions](reuse.svg)

## What the agents did

Expose [two existing Ky retry policy functions](../../ky/policy/both.rt) to a TypeScript 7.1.2 application on Bun 1.5.0. Both groups had identical fixed Rattle source, an independent proof command, compiler settings, and the same acceptance tests. The original Ky HTTP client was outside this task.

* **Reuse**. The mapper was installed and the runtime plugin preloaded. The task supplied the compiler configuration entry. Agents [re-exported the functions](solutions/r1/binding.ts) and [enabled the mapper](solutions/r1/tsconfig.json).
* **Manual**. Agents wrote the smallest [TypeScript equivalent](solutions/r2/binding.ts) they wanted for that fixed policy. They could hard-code the domains and results. They had no requirement to implement a parser or general mapper.

AnTT checked the same Rattle file for both groups. The real compiler checked legal calls and ten expected static errors, including mixed dynamic and invalid literal arguments. Bun tested **all 37 valid input tuples** across both functions and 41 dynamic rejections. For the handwritten bindings these tests compare observable behavior with an independent oracle. The Rattle proof alone cannot certify a separate TypeScript implementation.

[All submissions](solutions) · [Raw usage counters](trials.csv) · [Tasks and harness](prepare.mjs) · [Replay](replay.mjs)

| Sum across five runs | Manual | Reuse | Reduction |
|---|---:|---:|---:|
| Generated tokens | 3,270 | 1,393 | 57.4% |
| Uncached input plus output | 13,358 | 11,792 | 11.7% |
| Total tokens including cached input | 403,330 | 400,509 | 0.7% |
| Agent time | 103.96 s | 69.71 s | 32.9% |

That works out to **375 fewer generated tokens and 6.85 seconds saved per binding task** on average. Median generated tokens were 641 for manual and 267 for reuse. Median times were 20.37 s and 13.76 s. Reuse used less output and time in all five pairs. Uncached input plus output increased in the first pair.

A separate follow-up test changed the policy for header index 2, updated its postcondition, and changed the test oracle. We kept the bindings fixed. AnTT accepted the new policy. All five mapper bindings followed the edit. All five manual copies still returned the old value and failed the updated test. This demonstrates a concrete maintenance risk of duplicated logic. The follow-up was outside the timed runs.

## Measurement limits

Each trial used a fresh coding agent with the same model, alternating assignment order within successive pairs. Some trials ran concurrently on the same Mac. The first three pairs were followed by two more using the same task. This is a small pilot. Wall time includes tool calls and waiting. The counts include the agent environment and final response. Each agent was told to work only inside its assigned directory, avoid external references and leave the checker uninspected. Isolation relied on instructions.

We excluded installation, formalizing the original policy, wiring the harness, integration with the rest of Ky, and the follow-up mutation. Users starting from a blank project may spend more on setup than they save on the first binding. The trials measure the incremental cost of exposing an existing verified policy. They provide no estimate for a complete Ky rewrite, CPU cost or a universal token saving.

## How big is the reusable implementation?

The [file inventory](source-tokens.csv) records UTF-8 bytes, SHA-256 and text tokens per file at [the tested source revision](https://github.com/Anveio/typescript-rattle/tree/666c26b4a0e5651d86235a06b8322c8735f2d78a). Each file is encoded independently with `o200k_base`, including comments and whitespace.

| Source scope | Text tokens |
|---|---:|
| TypeScript implementation and Node entry source | 8,044 |
| Production Rattle modules | 414 |
| **Production source** | **8,458** |
| Mapper tests, AnTT models and proof tests | 24,305 |
| Build, setup and verification scripts | 1,655 |
| **Total across these files** | **34,418** |

We excluded the generated Node entry to avoid double counting, along with dependencies, manifests, documentation, CI configuration, examples, benchmark harnesses and third-party fixtures. Agents can import the package without reading every source file.

[Development usage](build.csv) for the TypeScript port and its verification work through the code commit was **60,883 output tokens**, **384,310 uncached input plus output**, and **30,671,591 tokens including cache hits**. These are cumulative-counter deltas for the coordinating session and final counters for three supporting sessions. Of those, 30,287,281 were cached input tokens, including repeated conversation history. The work started with the earlier JavaScript mapper. Earlier development, subsequent benchmarking, publication and monitoring are excluded. The cost of building a reusable tool and the marginal saving from one use are different quantities.

### Current source after adding the TypeScript proofs

The [updated inventory](current-tokens.csv) measures [the implementation with the interpreter agreement proofs](https://github.com/Anveio/typescript-rattle/tree/fa38b5d97061be5e4a1730b14878d748c3dc20c7). It keeps the earlier table and trial counters intact.

| Source scope | Text tokens |
|---|---:|
| TypeScript implementation and Node entry source | 8,074 |
| Production Rattle modules | 414 |
| **Production source** | **8,488** |
| Proofs, generators, tests and native client | 150,785 |
| Build, setup and verification scripts | 1,659 |
| **Total across these files** | **160,932** |

The larger verification suite includes specialized TypeScript translators, closed grammars, AnTT templates and the native client, including its generated projections. It excludes reports and generated AnTT output. Most of these checks describe this particular implementation. A new project needs its own contracts and evidence. These source counts cannot predict a user's token savings or the cost of a Rattle rewrite.

## What did it cost to check the mapper itself?

Adding the typed body translations and interpreter proofs took **239,264 generated tokens**. This includes the related frame fix, later negative controls and audit work through [the interpreter proof commit](https://github.com/Anveio/typescript-rattle/commit/fa38b5d97061be5e4a1730b14878d748c3dc20c7). The [usage counters](verification-build.csv) show 1,064,877 uncached input plus output tokens. Including 78,460,994 cached input tokens brings the total to 79,525,871. The measurement uses the coordinating session’s counter delta and the counters of three supporting agents from 12:23:45 to 12:58:55 UTC on December 20, 2026. The window lasted just over 35 minutes with agents working concurrently. It excludes the earlier port, further documentation, benchmarking and later CI monitoring.

Once written, the proofs can be **rechecked locally without model calls**. Three consecutive [runs of `bun run verify`](verification-runs.csv) took **46.59 seconds** at the median on an Apple M3 Max. We used Bun 1.5.0 with Node absent from PATH, TypeScript 7.1.2, and the pinned AnTT debug build. Dependencies and the checker were already installed. Each run regenerated proofs with AnTT caching disabled and included 264 negative tests. The time includes TypeScript compilation. It excludes native Rattle builds, agent time and separate test commands. A warm machine and concurrent workloads can affect timing.

[Replay on a real host](check-host.mjs) with `bun bench/self/check-host.mjs` or `node bench/self/check-host.mjs`. Bun 1.5.0 and Node 26.15.1 each returned 47,461 expected values and rejected 5,508 invalid calls. The tests cover a boundary grid, 10,000 deterministic input pairs, invalid argument types and missing or extra arguments. They also check `.check` on each input. These tests exercise the host assumptions independently of the formal claims.

## How much of the mapper has direct proofs?

[The inventory](callables.csv) includes every TypeScript callable body in `mapper/` and `register.ts`, including anonymous callbacks, and every function in the mapper's Rattle modules. **4 of 82 bodies** have direct Rattle contract proofs. Those four are all the Rattle functions used by the mapper. All 78 TypeScript bodies have [conditional proofs](../../formal/bodies/README.md). The proofs depend on assumptions about host operations, called functions and the translation from TypeScript. The [report](../../formal/bodies/report.json) also records startup and protocol properties separately. The [native client](https://github.com/Anveio/typescript-rattle/actions/runs/50627582505) includes five callback translations, counted once under their original TypeScript locations. Whole-program verification remains open.

## Reproduce the checks

From a clone with [Bun and AnTT set up](../../README.md#prove-the-implementation), run the following. Replaying the ten submissions and the policy edit makes no agent requests. Usage counters remain historical.

```sh
bun run verify:source
bun run test:self
bun bench/self/inventory.mjs
bun bench/self/replay.mjs
bun bench/self/plot.mjs
```

`bun bench/self/inventory.mjs --require-full` exits with failure while any callable body is open. That gate currently fails. For an independent recount of the current source, install `tiktoken==0.14.0` in a Python environment and run `python3 bench/self/count.py --check`.

To collect fresh data, use `bun bench/self/prepare.mjs` once in a clean checkout. Assign each directory under `bench/run/reuse/` to a fresh agent in numeric order. The timed trials ran with Node available on the host. The replay script also supports Bun-only machines by launching the compiler via `bun --bun run tsc`. Supply this prompt, substituting the absolute trial directory.

> Independent coding trial. Work only inside `<directory>`. Read TASK.md and complete it. Use no web, memory, other directories or other agents. Do not inspect the checker implementation. Report success or failure and attempt count.
