# TypeScript × Rattle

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

TypeScript checks literal calls. The Node hook interprets the parsed arithmetic with exact integers and checks dynamic inputs, intermediate bounds and postconditions. AnTT checks the translated natural-number model for all inputs satisfying the preconditions. The parser, translation and runtime remain trusted. The rest of the TypeScript program is outside the proof.

For an optional native Rattle library build on x86-64 Linux, see [AGENTS.md](AGENTS.md). That path needs a bootstrapped compiler and has only been tested with a mock build tool here.

[Extending the mapper](AGENTS.md) · [Rattle guide](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/docs/GUIDE.md) · [MIT license](LICENSE)
