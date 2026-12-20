# TypeScript × Rattle

[![Native Rattle](https://github.com/Anveio/typescript-rattle/actions/workflows/native.yml/badge.svg)](https://github.com/Anveio/typescript-rattle/actions/workflows/native.yml)
[![Mapper proofs](https://github.com/Anveio/typescript-rattle/actions/workflows/mapper.yml/badge.svg)](https://github.com/Anveio/typescript-rattle/actions/workflows/mapper.yml)

Import a `.rt` file from TypeScript. Catch invalid literal arguments with `tsc` and use [AnTT](https://github.com/anthropics/rattle/tree/3237c1496bb7566637d2bacf51c67d8c984d4e56/antt) to prove arithmetic bounds and postconditions at build time.

```rust
// src/cuts.rt
#[total]
pub fn frame_count(first: u32, end: u32) -> u32
    requires { first < end }
    ensures { first + result ≡ end }
{
    end - first
}
```

```ts
import { frame_count } from "./cuts.rt";

frame_count(2, 32);  // 30
frame_count(32, 2);  // TypeScript error. Requires first < end.
```

## Try it

Use Node 26 and npm. Only enable external compiler code in a trusted project.

```sh
git clone https://github.com/Anveio/typescript-rattle.git
cd typescript-rattle
npm ci --ignore-scripts
npm run check
npm run demo
npm test
```

Change the call to `frame_count(2, 2)`. The compiler rejects the empty interval. Change only the contract to `first ≤ end` and the same call passes.

## Prove the implementation

```sh
npm run setup:antt   # one-time build using Git, rustup and a native toolchain
npm run verify       # type-check, then prove the .rt files under src/
npm run test:proof
```

Try replacing `end - first` with `end - first - 1`. The signature still type-checks. AnTT rejects the postcondition. Inspect the generated proofs in `.rattle-proofs/`. To see failures directly in `tsc` for mapped files, run `RATTLE_PROVE=1 npm run check`. Set `ANTT` to an existing checker executable to skip setup.

## Use in another TypeScript project

Install from GitHub with `npm install github:Anveio/typescript-rattle`. With TypeScript 7.1.2, add this top-level property to `tsconfig.json`.

```json
{
  "contentMappers": [{ "package": "typescript-rattle", "extensions": [".rt"] }]
}
```

Run `npx tsc --noEmit --runExternalCode` and `node --import typescript-rattle/register src/example.ts`. For proofs, point `ANTT` at the built executable and set `RATTLE_PROVE=1` when running `tsc`.

## Scope

This experimental [content mapper](https://www.typescriptlang.org/docs/handbook/content-mappers/implementation.html) supports public `u32` functions with straight-line `+`, `-` and `*` expressions. It recognizes comparisons of arguments and constants in `requires` and arithmetic comparisons in `ensures`. Unsupported syntax produces a diagnostic.

TypeScript checks literal calls. The Node hook interprets the parsed arithmetic with exact integers and checks dynamic inputs, intermediate bounds and postconditions. AnTT checks a concrete witness that the preconditions can be satisfied, then checks the translated arithmetic for all valid inputs. The rest of the TypeScript program is outside the proof.

## What checks the mapper?

`npm run test:mapper` [proves the decimal comparison model and checks both directions of the mapper’s comparison translations](formal/README.md). It also runs 1,187 assertions through TypeScript. The parser, the correspondence between the model and the type aliases, and the Node runtime remain trusted.

`npm run test:fixtures` [replays 200 configurations on Ky and ts-pattern](dogfood/README.md) using TypeScript 7.1.2. Each project passed every step from 1% to 100% of a **100-function test panel**. Each panel includes one production calculation and 99 generated helpers. Most of each upstream project stays in TypeScript outside the proof.

## Native Rattle on GitHub Actions

The [Linux workflow](.github/workflows/native.yml) runs Rattle’s own compiler with proofs enabled. It [verified](https://github.com/Anveio/typescript-rattle/actions/runs/50617233897) the imported example, a [branching function](native/distance.rt) outside the mapper grammar, both production helpers and all 99 generated functions. It also rejected a deliberately false postcondition. Native verification can cover code the TypeScript mapper cannot yet expose.

The workflow uses a pinned, unofficial compiler build with a [checksum reported by independent builders](https://github.com/anthropics/rattle/issues/13). See [AGENTS.md](AGENTS.md#native-verification) to use a local source build. The Node hook still executes the JavaScript interpreter.

## How much agent work does a smaller port save?

The mapper rejected invalid literal calls **9.3–10.1× faster** than a warm native proof build in the [first Linux run](https://github.com/Anveio/typescript-rattle/actions/runs/50615823064) and [a repeat](https://github.com/Anveio/typescript-rattle/actions/runs/50617233897). That measures call feedback. The native build also verifies the implementation.

We asked five agents to migrate one function and five to port all eight functions of a small TypeScript module. The one-function change used **61% fewer generated tokens** and **6.5% fewer total tokens**. It also left seven functions outside the proof. [Charts, source, timings and reproduction instructions](bench/README.md).

[Extending the mapper](AGENTS.md) · [Rattle guide](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/docs/GUIDE.md) · [MIT license](LICENSE)
