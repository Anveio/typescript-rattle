# Synthetic compatibility stress test

For the Bun-first production-only measurement, [use the Ky case study](../ky/README.md). This earlier Node-only stress test intentionally uses generated arithmetic probes.

The mapper passed every step on Ky and ts-pattern. **The percentage measures a fixed panel of 100 functions inside each fixture.** It contains one extracted production calculation and 99 generated arithmetic functions. We have no whole-repository proof percentage for either project.

## What ran on real code

Both fixtures fetch exact upstream commits into disposable directories. They change the checkout's TypeScript development dependency to 7.1.2 and run the pinned compiler from this repository. They type-check and emit the original production source, wire the mapper into the build, then repeat after the change. The tests leave upstream repositories untouched.

| Project | Production TS files | Change | Runtime comparison |
|---|---:|---|---|
| [Ky 2.3.0](https://github.com/sindresorhus/ky/blob/1feef4d0774c3704a5bf1e36f3c9f4e10367b72a/source/utils/body.ts) · [fixture](ky.mjs) | 31 | Replace `usualFormBoundarySize + 4` inside `getBodySize` with [part_boundary](boundary.rt). Prove addition fits for size ≤ 4,294,967,291. | Compare five multipart forms with the original, from empty to 100 fields. |
| [ts-pattern 5.9.2](https://github.com/gvergnaud/ts-pattern/blob/f11be73acb18e1d653d4f252e7d75981d873a2e6/src/match.ts) · [fixture](ts-pattern.mjs) | 20 | Replace both `args.length - 1` expressions in `.with` with [handler_index](handler.rt). For positive counts, prove the index is below the count and adding one recovers that count. | Compare six dispatch cases with the original, including multiple patterns, guards and fallbacks. |

Both fixtures require rejection of an invalid literal, a dynamic invalid input, and a type-correct implementation with a broken postcondition. For instance, changing `count - 1` to `count - 2` leaves the signature intact. AnTT rejects that implementation. Those are seeded errors. We found no confirmed upstream defect. A dynamic call such as `handler_index(args.length)` still needs a runtime check.

The fixtures exercise production configurations and selected behavior. They do not migrate every upstream development dependency, refresh release lockfiles, run the full upstream test suites, or publish packages.

## What varies from 1 to 100

[The sweep](sweep.mjs) adds 33 additions, 33 subtractions and 33 multiplications by constants 2 through 34. It starts with the production helper in Rattle and all 99 probes in TypeScript, then moves one probe per step. At each step the compiler must list every original production file and the rollout module. The test exercises valid calls at runtime and requires a TypeScript diagnostic for an invalid literal for every mapped function.

| Panel share | Production helpers proved | Generated helpers proved | Generated helpers still in TS | Checks per project |
|---:|---:|---:|---:|---:|
| 1% | 1 | 0 | 99 | 1 theorem + 1 witness |
| 25% | 1 | 24 | 75 | 25 + 25 |
| 50% | 1 | 49 | 50 | 50 + 50 |
| 75% | 1 | 74 | 25 | 75 + 75 |
| 100% | 1 | 99 | 0 | 100 + 100 |

A [wrapper](trace.mjs) counts theorems and input witnesses only after the fresh AnTT check succeeds with zero rejections or holes. Across both projects there are **200 configurations and 10,100 function checks**, plus 10,100 witness checks. These include repeated checks of 101 distinct helper definitions. The [native workflow](../.github/workflows/native.yml) separately feeds both production helpers and the complete generated set to the Rattle compiler.

## Reproduce

Use Git, npm and Node 26 on Linux or macOS. The fixture run needs network access for the pinned checkouts and Ky's TypeScript configuration dependencies.

```sh
npm ci --ignore-scripts
npm run setup:antt    # or set ANTT to an existing checker
npm run test:fixtures
```

[Ky results](results/ky.csv) · [ts-pattern results](results/ts-pattern.csv) · [Replay checks](report.mjs)

Fresh CSVs go to `dogfood/run/`. The command checks every row against the expected counts and the archived CSVs. Use `KEEP_FIXTURES=1 node dogfood/sweep.mjs ky` or substitute `ts-pattern` to inspect a modified temporary checkout.
