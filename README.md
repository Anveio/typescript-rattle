# Incremental TypeScript to Rattle migration

[![Mapper proofs](https://github.com/Anveio/typescript-rattle/actions/workflows/mapper.yml/badge.svg)](https://github.com/Anveio/typescript-rattle/actions/workflows/mapper.yml)
[![Native Rattle](https://github.com/Anveio/typescript-rattle/actions/workflows/native.yml/badge.svg)](https://github.com/Anveio/typescript-rattle/actions/workflows/native.yml)

Move one function to [Rattle](https://github.com/anthropics/rattle) and keep its callers in TypeScript. This open-source TypeScript 7.1 content mapper checks literal arguments at compile time. Bun runs the function and checks dynamic inputs. AnTT can prove its arithmetic contracts at build time.

[TypeScript to Rattle migration guide](https://anveio.github.io/typescript-rattle/) · [Ky production case study](ky/README.md) · [Agent instructions](AGENTS.md) · [Benchmark data](bench/README.md)

```ts
import { frame_count } from "./cuts.rt";

frame_count(2, 32);  // 30
frame_count(32, 2);  // Type error. Requires first < end.
```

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

## Try it with Bun

Tested on Bun 1.5.0 and TypeScript 7.1.2. Only allow external compiler code from trusted projects.

```sh
git clone https://github.com/Anveio/typescript-rattle.git
cd typescript-rattle
bun install --frozen-lockfile --ignore-scripts
bun run check
bun run demo
bun test bun.test.mjs
```

Change a call to `frame_count(2, 2)`. The compiler rejects the empty interval. Now change the contract to `first ≤ end` and the same call passes.

## Prove the implementation

```sh
bun run setup:antt  # once, with Git, rustup and a native build toolchain
bun run verify
bun run test:mapper
bun run test:ky
```

If you already built [AnTT](https://github.com/anthropics/rattle/tree/3237c1496bb7566637d2bacf51c67d8c984d4e56/antt), set `ANTT` to the executable's absolute path. Try replacing `end - first` with `end - first - 1`. The signature still type-checks. `RATTLE_PROVE=1 bun run check` rejects the implementation. Inspect the generated proofs in `.rattle-proofs/` after `bun run verify`.

## Add Rattle to an existing TypeScript project

```sh
bun add github:Anveio/typescript-rattle
bun add --dev --exact typescript@7.1.2
```

Add this top-level property to `tsconfig.json`.

```json
{
  "contentMappers": [{ "package": "typescript-rattle", "extensions": [".rt"] }]
}
```

Run `bun --bun run tsc --noEmit --runExternalCode` and `bun --preload typescript-rattle/register src/example.ts`. [Follow the full migration guide](docs/typescript-to-rattle-migration.md) for proofs, CI, and Node compatibility.

## What can I verify?

The adapter supports public `u32` functions, `+`, `-`, `*`, tail-position `if` / `else`, bounded inputs and conditional postconditions. Unsupported syntax produces a diagnostic. Bun and Node interpret the supported expressions using exact integers. The [native Linux workflow](.github/workflows/native.yml) separately verifies trusted Rattle modules with a pinned [community compiler build](https://github.com/anthropics/rattle/issues/13).

* [Ky on TypeScript 7.1](ky/README.md) shows a working migration of retry-header decisions and checks additional properties against Ky's original TypeScript. The 44 functions with checked properties account for 10.07% of emitted JavaScript tokens. The full client remains unverified.
* [A five-byte progress counterexample](examples/ky-progress/README.md) shows how a malformed header can make the reported percentage decrease by one floating-point step.
* [Mapper proofs](formal/README.md) cover the decimal comparison model and both directions of the comparison translations. Another 1,187 TypeScript assertions exercise real compiler behavior. The parser, source translation, correspondence with the models and JavaScript runtime remain trusted.
* [Timing and token experiments](bench/README.md) measured 9.3–10.1× faster invalid-call feedback than warm native proof builds in two runs. Native builds also verify the implementation. The eight-function benchmark measures different migration scopes. It cannot predict the cost of rewriting Ky.

[Extend the mapper](AGENTS.md) · [Rattle language guide](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/docs/GUIDE.md) · [MIT license](LICENSE)
