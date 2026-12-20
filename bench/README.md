# How much does it cost to add one proof?

For a direct comparison of using the mapper and writing bindings by hand, see [five paired Ky trials, the source count and the cost of building the mapper](self/README.md).

For actual Ky source, see the [production proof costs and retry policy trial](../ky/README.md#what-did-the-agent-work-cost). The measurements below use Node on a separate small module. Run the current project with [Bun](../README.md).

We tested a choice an agent faces when adding verification to an existing TypeScript program. Should it move only the function that needs a guarantee into Rattle, or port the whole module?

In this small experiment, getting one function checked took **61% fewer generated tokens** and **39% less agent time**. The complete port cost 2.55 times as many generated tokens for eight times as many functions. Which one is worth doing depends on how much of the program needs a proof.

## What changed

The [fixture](timeline.ts) is an eight-function, hand-written TypeScript module for a 60 fps editing timeline with 48 kHz audio. It is a controlled example. We have no measurement here for migrating an entire production app.

* **One function.** Move `frame_count` into a `.rt` file with a checked contract. Keep seven functions in TypeScript.
* **All eight.** Reimplement the entire module in Rattle with one or more preconditions and a postcondition per function. All eight functions now have proofs within the specified domains.

We gave both groups the same TypeScript source, a small syntax example, the exact requirements for their assigned functions and a ready-to-run harness. The harness uses the content mapper in both groups so callers stay the same. This measures the effect of **migration scope**. It cannot isolate the mapper's contribution against writing bindings by hand.

![Generated and total tokens across both groups](tokens.svg)

| Five runs per group, summed unless noted | All eight | One function | Reduction |
|---|---:|---:|---:|
| First-attempt passes | 5/5 | 5/5 | — |
| Generated tokens | 3,199 | 1,256 | 60.7% |
| Uncached input plus output | 10,828 | 7,688 | 29.0% |
| All tokens including cached input | 399,265 | 373,250 | 6.5% |
| Agent time | 96.80 s | 58.91 s | 39.1% |
| Generated tokens per checked function | 80.0 | 251.2 | — |

A strong reason to port the whole module is that the agent can spread the cost of reading the task and using tools across eight similar functions. The smaller port left the other seven functions outside the proof. We also provided all the contracts. On a new project, working out the right specification could cost more than writing the code.

![Elapsed seconds for all five pairs of agent sessions](time.svg)

## How we measured it

Each of the ten independent Codex sessions used the same model with a fresh conversation and a different work directory. Assignments alternated within five pairs in a fixed [order](prepare.mjs). Some sessions overlapped. Each agent had a maximum of four attempts. [All submissions](solutions) are included, including duplicates.

The [local checker](check.mjs) compares each signature and contract with the [supplied specification](spec.mjs), checks known valid and invalid calls through TypeScript, and compares results against the TypeScript original on 23 valid input tuples across the eight functions. It checks rejection at runtime for every migrated function. The unmodified functions run directly in TypeScript. AnTT checks the translated arithmetic obligations. Results are scoped to the specified `u32` domains. For example, the trim function has explicit bounds on the original duration and amounts removed.

The [CSV](runs.csv) records final task duration and usage counters for each agent session. Total tokens include cached input once. Uncached input plus output subtracts the cached input. The totals include the agent environment and tool responses, which explains the large input counts. Median total tokens fell only 1.7%. Usage is sensitive to caching and one short input history in the smaller group. The timed work includes local checking and excludes preparation, installing dependencies, integration wiring, native CI, evaluation and writing this report. Seconds are summed across sessions. Neither token counts nor wall time measure CPU or monetary cost.

## How quickly does an agent get feedback?

On [the TypeScript port](https://github.com/Anveio/typescript-rattle/actions/runs/50623442074), the median invalid call took 199 ms to reject with the mapper and 1,774 ms with native proof builds, a ratio of 8.9×. Valid calls took 203 ms and 2,318 ms respectively. The [raw rows](self/feedback.json) include the excluded warm-up. This run used the Bun mapper on x86-64 Linux and the same timing harness as the earlier runs below.

### Earlier runs with the JavaScript mapper

In the [first run](https://github.com/Anveio/typescript-rattle/actions/runs/50615823064), TypeScript rejected invalid literal calls in a median **170 ms** versus **1,719 ms** for the native proof build. In the [repeat](https://github.com/Anveio/typescript-rattle/actions/runs/50617233897) the medians were **141 ms** and **1,314 ms**. That gives **9.3–10.1× faster feedback** at the TypeScript call site. For valid calls the ratios were 13.0× and 12.6×. Both paths agreed on all 11 edits in both runs.

![Paired call feedback latencies](feedback.svg)

The [timing harness](feedback.mjs) changes only the arguments of a call to `frame_count`, alternating tool order. We excluded a valid warm-up pair and the initial toolchain and library build. There were seven invalid and four valid edits per run. Each TypeScript measurement launches a fresh `tsc` process with the mapper enabled and proofs off. Each native measurement invokes the same warmed Bazel workspace, with compiler proofs enabled. The commands do different work. The ratio describes how quickly an agent can learn whether the call is legal. It cannot establish a faster prover or a 10× saving in tokens. Raw rows include warm-up for the [first run](feedback.json) and [repeat](feedback-repeat.json).

After the agent trials, the same runner checked all four byte-distinct submissions with native Rattle. The ten files include duplicate solutions. The earlier agent timing measurements exclude those independent native checks. [Workflow](../.github/workflows/native.yml) · [successful run](https://github.com/Anveio/typescript-rattle/actions/runs/50615823064)

## Reproduce

From the [repo root](../README.md), install dependencies and build AnTT or set `ANTT` to an absolute path. These commands recheck the submitted solutions and regenerate the charts using the historical measurements. They make no agent calls.

```sh
bun bench/replay.mjs
bun bench/charts.mjs
```

To collect new measurements, run `bun bench/prepare.mjs` in a clean checkout and assign each `bench/run/kNN` directory to a fresh agent. Give it only the following prompt with the directory substituted. Filesystem isolation in the pilot was by instruction.

> Independent coding trial. In <directory> read TASK.md and complete it. Work only in that directory, use no web, memory or other directories, and do not inspect the checker implementation. Report success or failure and attempt count.

Capture each session's final counters, including failed work. For a stronger follow-up, choose the module before inspecting the results, supply the same target coverage to both groups and add an agent writing its own TypeScript bindings.
