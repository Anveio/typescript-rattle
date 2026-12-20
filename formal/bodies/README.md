# Audit the mapper proofs

The [report](report.json) covers **82 callable bodies**. Four Rattle functions have arithmetic contracts. Each of the 78 TypeScript bodies has a conditional property and a second check of its complete body under a specified model. The two checks share one coverage row. `scope.wholeProgramVerified` remains false.

## Replay the checks

From the repository root, use a trusted checkout. The compiler runs the mapper during type checking.

```sh
bun install --frozen-lockfile --ignore-scripts
bun run setup:antt
bun run verify:source
```

Setup requires Git, rustup and a C toolchain. Skip it if `ANTT` points to a trusted checker executable. Use `bun run verify` for the wider suite, including the [type-level ordering model](../README.md). The [native Linux verdict](../native/verdict.sh) runs separately on a closed Rattle client.

## Trace one claim

Find [`lowerBounds`](../../mapper/proof.ts#L34) in `coverage` by file and line. Read both `contract` and `assumes` at each level.

* The [property generator](prover.ts) produces `prover` goal `edgesExact`. It relates the emitted bounds to the original comparison over natural numbers.
* The nested `expression` entry points to [`operators`](operators.ts) goal [`boundTrace`](operators.antt.in#L145). It checks callback arguments, order and exceptions given the stated string and callback semantics.

Inspect each generated theorem in `.rattle-proofs/bodies/<group>/src/Lib.antt`. A complete translation accounts for the body's syntax. Trust still rests on the TypeScript parser, translators, model definitions, AnTT and its native natural numbers. For example, the [effect machine](certify.antt.in) represents host operations as state transitions. Its proofs do not establish that Bun, the filesystem or a subprocess implements those transitions, or that every loop terminates.

## Does the interpreter deliver the four Rattle contracts?

[bridge.ts](bridge.ts) parses the production helpers, instantiates the [TypeScript evaluator](evaluate.ts) with their actual expression trees, and uses the comparison table extracted from [holds](predicates.ts). It generates three theorems per helper. For example, open `.rattle-proofs/bodies/bridge/src/Lib.antt` and find the following names.

* `preMatchesRemaining` checks agreement between the declared input constraints and their runtime interpretation.
* `runRemaining` requires a **normal return** for all valid inputs. The result fits in a u32, adding it to the start recovers the original size, and it never exceeds that size. Missing variables, underflow and overflow cannot discharge the goal.
* `postMatchesRemaining` checks that the postcondition evaluated in the extended environment agrees with the mathematical predicate. The analogous theorems for the other helpers include guarded clauses and nested branches.

[The proof](bridge.antt.in) transports each result along the evaluator equivalence theorem. This check assumes the parsed tree, environment initialization, exact integers and ordinary primitive operations. It targets the arithmetic forms in the four helpers. Extending it to nested arithmetic would require proving safety of the intermediate results first. Changes in either language can break it. The controls reverse subtraction in Rattle and weaken or strengthen comparisons in TypeScript.

## What makes the check fail?

[check.ts](check.ts) compares discovered bodies, including nested callbacks, against the file, line and name columns of the [inventory](../../bench/self/callables.csv). It requires a goal for every row, a translation for every TypeScript row, and witnesses and obligations for [bounds.rt](../../mapper/bounds.rt) and [spans.rt](../../mapper/spans.rt). It invokes AnTT independently with caching disabled and requires a successful exit, matching positive declaration counts, zero rejections and zero holes.

The [startup](startup.ts) and [stream](stream.antt.in) proofs sit outside the callable count. They cover import and hook order under successful host calls, and ordered replies given correct decoder events, serialization and writes.

`rejected` counts negative tests across groups. Multiple edits can target one body. A changed proof must receive a recognized AnTT rejection. Unsupported syntax and timeouts do not count. `modules` includes helper declarations. Neither total measures coverage.

After an intentional change, review the model and assumptions, then regenerate and inspect the report. Normal runs require an exact match. Source and proof hashes detect drift.

```sh
bun formal/bodies/check.ts --update
git diff -- formal/bodies/report.json
bun run verify
```
