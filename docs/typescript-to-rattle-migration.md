# How to migrate TypeScript to Rattle one function at a time

An incremental migration keeps your TypeScript application running while you move individual decisions into Rattle. Start with a function whose allowed inputs and outputs you can describe precisely. Keep the original tests and callers. Use the [Ky case study](../ky/README.md) to see where this works in an HTTP client.

## 1. Choose a contract you can defend

Suppose an editor stores frame positions as unsigned 32-bit integers, rejects empty ranges, and treats the end position as exclusive. Its existing TypeScript function is small.

```ts
export function frame_count(first: number, end: number) {
  return end - first;
}
```

The TypeScript signature also accepts fractional, negative and reversed inputs. Before migrating, check whether any caller depends on those inputs. If it does, the contract below changes the API. Keep that caller in TypeScript or define the behavior first.

## 2. Install the TypeScript content mapper with Bun

From the application directory, install the adapter and the tested TypeScript release. Commit the resolved Git revision in the Bun lockfile.

```sh
bun add github:Anveio/typescript-rattle
bun add --dev --exact typescript@7.1.2
```

In a new project, use the following `tsconfig.json`. For an existing project, merge the top-level `contentMappers` entry and preserve the application's compiler options. Keep `.ts` callers in the program's include paths.

```json
{
  "compilerOptions": {
    "strict": true,
    "noEmit": true,
    "module": "ESNext",
    "moduleResolution": "bundler"
  },
  "contentMappers": [
    { "package": "typescript-rattle", "extensions": [".rt"] }
  ],
  "include": ["src/**/*.ts"]
}
```

TypeScript [content mappers](https://www.typescriptlang.org/docs/handbook/content-mappers/implementation.html) provide virtual TypeScript declarations for other file formats. The compiler runs trusted code from the mapper when you opt into `--runExternalCode`. Bun uses a separate [runtime plugin](https://bun.com/docs/runtime/plugins) to load the same file.

## 3. Move the implementation and keep the call sites

Create `src/cuts.rt`.

```rust
#[total]
pub fn frame_count(first: u32, end: u32) -> u32
    requires { first < end }
    ensures { first + result ≡ end }
{
    end - first
}
```

Change the original TypeScript module to re-export `frame_count` from `"./cuts.rt"` so existing imports continue to work. For a new project, create `src/example.ts` directly.

```ts
import { frame_count } from "./cuts.rt";

console.log(frame_count(2, 32));
// Uncomment the next line to make tsc reject a reversed interval.
// frame_count(32, 2);
```

```sh
bun --bun run tsc --noEmit --runExternalCode
bun --preload typescript-rattle/register src/example.ts
```

The example prints `30`. A dynamic `number` is checked when the function runs. You can call `frame_count.check(first, end)` to validate inputs separately. If you emit JavaScript into another directory, copy the imported `.rt` file beside it with the same relative path.

## 4. Add proof checking to CI

From the application root on Linux or macOS, build the pinned checker once with Git, rustup and a native build toolchain. A separate checkout keeps generated tools out of your installed package.

```sh
git clone https://github.com/Anveio/typescript-rattle.git .tools/typescript-rattle
(cd .tools/typescript-rattle && bun run setup:antt)
export ANTT="$PWD/.tools/typescript-rattle/.tools/rattle/antt/target/debug/antt"
RATTLE_PROVE=1 bun --bun run tsc --noEmit --runExternalCode
```

Pin the checkout to the same mapper revision as your lockfile. Proof mode checks mapped files reached by the TypeScript program. To check a standalone module too, run `bun .tools/typescript-rattle/scripts/prove.mjs src/cuts.rt`.

Change the body to `end - first - 1`. Its type stays the same, but its result violates the postcondition. The proof build must now fail. Restore the original body before proceeding. A tactic refusal means that the checker could not establish the claim. Investigate before concluding that the code has a bug.

## 5. Expand coverage deliberately

For each implementation, write a successful example, an invalid literal, a bad dynamic input and a type-correct mutation that breaks the proof. Compare valid behavior with the original. Check changes to exception behavior and the order of observable effects. Keep a list of original functions and module initializers so newly generated helper code cannot increase the denominator.

In [Ky's retry-header migration](../ky/policy/both.rt), `first_header` selects the first present header and `allow_timestamp` decides whether a value may be an epoch. The TypeScript wrapper still retrieves strings from Fetch. It can throw and must stop reading after the first match. The [production harness](../ky/production.mjs) checks both behaviors independently.

The [mapper itself](../mapper/index.ts) takes this approach. Its TypeScript implementation uses Rattle to calculate byte and source offsets and update solver bounds. In a repository clone, run `RATTLE_PROVE=1 bun run check:mapper` after setup. Then `bun run test:self` checks the proofs and rejects deliberately broken copies. Run `bun run verify:source` for the [per-function checks](https://anveio.github.io/typescript-rattle/proofs/). The four Rattle helpers have direct contracts. The 78 TypeScript bodies have conditional proofs, including a check that the runtime evaluator delivers the four helpers’ contracts for every valid input. These proofs rely on the translations, host operations and assumptions about called functions. Whole-program verification remains open.

## Common questions

### Can I verify my existing TypeScript without rewriting it?

You can prove properties of a model derived from existing code. Ky's string and timeout examples do that with specialized extractors and AnTT. A model needs an explicit argument that it represents the source. Installing the mapper alone does not verify an arbitrary TypeScript function.

### Which Rattle features work through this adapter?

It supports `u32` inputs and results, arithmetic, comparisons, nested tail-position branches with atomic `<` or `>` conditions, and guarded `ensures` clauses. Each branch's arithmetic must be safe independently of the postcondition guards. See [the supported grammar](../AGENTS.md#proof-boundaries). Native Rattle can verify additional language features in a [proof-enabled Linux build](../AGENTS.md#native-verification). Calling that code from JavaScript needs a supported interface and runtime bridge.

### Can I use Node.js instead of Bun?

Yes. With Node 26, install the same dependencies with npm, run `npx tsc --noEmit --runExternalCode`, then `node --import typescript-rattle/register src/example.ts`. The Bun and Node loaders share the same interpreter.

### Does this save AI agent tokens?

In [five paired trials](../bench/self/README.md), agents exposed the same two Ky retry functions to TypeScript. With the Rattle code and dependencies supplied, reusing the mapper reduced generated tokens by 57.4% and agent time by 32.9% compared with writing bindings by hand. Uncached input plus output fell 11.7%. Counting cached input too, the difference was 0.7%.

After a policy edit, all five mapper bindings tracked the new result. All five handwritten copies needed an update. The [replay script](../bench/self/replay.mjs) checks both versions locally.

For a fair comparison, give both agents the same specification, required coverage and acceptance tests. Include retries, proof failures and integration work. Report generated tokens separately from cached input. A proof of one component cannot establish the total cost of verifying or rewriting an entire application.

[Project home](../README.md) · [Instructions for coding agents](../AGENTS.md) · [Check the mapper itself](../formal/README.md)
