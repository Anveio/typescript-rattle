# Extending TypeScript × Rattle

The repo contains a [TypeScript content mapper](https://www.typescriptlang.org/docs/handbook/content-mappers/implementation.html), a Bun and Node runtime and a proof generator. Read [the migration guide](docs/typescript-to-rattle-migration.md) and [the example](src/cuts.rt) before editing. Test with the latest stable Bun and the pinned TypeScript version.

```sh
bun install --frozen-lockfile --ignore-scripts
bun run check
bun run demo
bun run test
```

Use `bun docs-build.mjs` after editing the migration guide. Check the generated page into `docs/` with its Markdown source.

## Where to make a change

| File | Responsibility |
|---|---|
| [mapper/interface.ts](mapper/interface.ts) | Parse the supported grammar into one shared representation. Keep UTF-16 source positions and reject unsupported syntax. |
| [mapper/generate.ts](mapper/generate.ts) and [rules.ts](mapper/rules.ts) | Produce virtual TypeScript declarations, source mappings and type-level checks for numeric literals. |
| [mapper/index.ts](mapper/index.ts) | Serve JSON-RPC on stdio. Keep stdout reserved for framed responses. Emit syntax diagnostics as `rattle101` and proof failures as `rattle102`. |
| [mapper/runtime.ts](mapper/runtime.ts) | Interpret the parsed tree in Bun and Node. Validate dynamic inputs and all intermediate operations. `.check` only validates inputs. |
| [register.ts](register.ts) | Node bootstrap for installed dependencies. Run `bun run build:node` to regenerate `register.mjs`. |
| [mapper/spans.rt](mapper/spans.rt) and [bounds.rt](mapper/bounds.rt) | Keep the mapper's own framing, source positions and solver updates checked in both AnTT and native Rattle. |
| [mapper/proof.ts](mapper/proof.ts) | Translate each function into an AnTT theorem over natural numbers. Check intermediate arithmetic safety and every postcondition. |
| [scripts/prove.mjs](scripts/prove.mjs) | Rebuild proof files from disk, run AnTT with its cache disabled and record digests on success. |
| [test.mjs](test.mjs) | Exercise the real compiler and runtime in temporary projects, including negative cases. |
| [formal/](formal/README.md) | Prove decimal ordering and both directions of the bound and predicate rules. Run `bun run test:mapper` and `bun run test:self`. Review every model and its assumptions before changing source digests. |
| [ky/](ky/README.md) | Run `bun run test:ky`. Preserve the original production inventory. Document assumptions and add a source mutation that breaks each new proof. |
| [dogfood/](dogfood/README.md) | Replay legacy Node stress tests with `npm run test:fixtures` on disposable pinned projects. Keep production coverage distinct from generated probes. |

The root package manifest serves consumers installing from GitHub. The local `file:mapper` development dependency lets this repository run the same mapper before installation elsewhere. The development manifest runs TypeScript directly with Bun. The public manifest also supports Node via the generated compatibility entry. Run `RATTLE_PROVE=1 bun run check:mapper` to check the mapper with itself.

## Extension checklist

1. Select a small rule from the pinned [Rattle guide](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/docs/GUIDE.md). Write a passing example, a bad literal, a bad dynamic argument, and a type-correct implementation that violates its contract.
2. Update the shared parser first. Keep code expressions and specification expressions distinct. A subtraction in a `u32` body needs a proof that the result cannot be negative. A subtraction in a natural-number specification saturates at zero.
3. Implement the change in every affected layer. Preserve literal inference, function and argument spans, and conservative checks on unions. Avoid evaluating user-provided source or inserting unparsed text into proof terms.
4. Test `bun run verify` and `bun run test:proof` with `ANTT` set to the absolute checker path, or build it with `bun run setup:antt` first. Inspect the generated theorem. The pinned upstream revision is in [scripts/setup-antt.sh](scripts/setup-antt.sh).
5. Check that an invalid edit produces the intended failure. A tactic refusal may indicate a missing lemma. Never treat that alone as a concrete bug. Do not skip a clause or enable unproved builds to make a test pass.

## Changing the mapper itself

Run `bun run verify` with Bun installed. It also checks the generated Node entry, runs the compiler in proof mode and checks the [production proof report](formal/bodies/report.json). Run `bun run test:self` for the protocol tests and `bun run test:mapper` for the compiler checks.

* Match each original body to its source, independent contract and [AST translation](formal/bodies/README.md). Add a mutation that fails at the intended theorem. Preserve the original inventory when moving code and document line changes. The checker rejects unknown, missing and duplicate rows.
* Changes to a mapper-owned Rattle helper must preserve its input witness, arithmetic obligations, [interpreter agreement](formal/bodies/bridge.ts) and native proof. Update both language paths when changing evaluation.
* Review the generated AnTT and all assumptions before `bun formal/bodies/check.ts --update`. Review the report diff, then rerun `bun run verify` without the update flag. An updated hash alone never establishes a property.
* Keep `bun bench/self/inventory.mjs --require-full` separate. It requires direct Rattle contracts for every production callable. It still fails while TypeScript bodies remain.

## Proof boundaries

Only the recognized expression language is modeled. `requires` compares individual parameters or constants with `<`, `≤`, `>`, `≥` or `≡`. Separate AnTT operators from names with spaces. Multiple clauses are conjunctive. Function bodies may use parentheses. Each expression has a limit of 128 atoms or groups. Tail-position `if x < y { ... } else { ... }` also supports `>` with atomic operands. The limit is 32 conditions per function. Up to 16 implications may guard a postcondition. Prove each branch’s arithmetic without its postcondition guards. Loops, user-defined types, imports between Rattle modules and execution of native binaries by the JS loaders remain unsupported.

For each function, AnTT checks a concrete witness against the same bounds and preconditions used by the universal theorem. That theorem proves every operation is in range and substitutes the result into each postcondition. A function with no `ensures` has only arithmetic safety obligations in the universal theorem. AnTT’s `omega` tactic may fail on nonlinear expressions. AnTT and its native natural-number extension, the parser, the source translation and the Node implementation are trusted. Check both the model correspondence and the running TypeScript after edits.

When changing an operator, keep dispatch independent of operand values. Update the independent specification in [formal/lowering.mjs](formal/lowering.mjs) and check both soundness and completeness. If the aliases change, compare the recursive rules with [formal/order.antt.in](formal/order.antt.in) before updating the reviewed digest. The model extracts the two tables and numeric cap on every run.

## Native verification

On x86-64 Linux with AVX2, prepare a trusted, writable [upstream checkout](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/README.md) at the pinned revision. Follow upstream bootstrapping instructions and make Bazelisk available as `bazel`. Set `RATTLE_ROOT` to the `rattle/` subdirectory containing `build/rattle`.

```sh
RATTLE_ROOT=/path/to/checkout/rattle bun run verify:native
RATTLE_ROOT=/path/to/checkout/rattle bun scripts/native.mjs src/cuts.rt
```

The command runs two checks. [The closed program](formal/native/verdict.sh) combines all mapper Rattle helpers, five generated projections and a client in `rattle_binary` with `proved = True` and `axioms = []`. It executes the verified client, changes one reachable predicate in a temporary copy and requires a return-proof failure. [The Linux run](https://github.com/Anveio/typescript-rattle/actions/runs/50627582505) records both outcomes. The [upstream trust model](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/docs/THREAT_MODEL.md) explains why a library build alone cannot supply the whole-program verdict.

The standalone module wrapper copies each trusted file into a temporary standalone `rattle_library` inside that checkout and invokes a proof-enabled Bazel build with the default tactic. It cleans up the temporary package. [The first x86-64 run](https://github.com/Anveio/typescript-rattle/actions/runs/50615388220) proved both examples and rejected the false postcondition on the expected return goal. The workflow only runs on a manual dispatch or selected changes on main. For new trusted examples, add the files explicitly to the native verification step. Keep a known bad case that must fail on its intended goal.

The [workflow](.github/workflows/native.yml) uses a [pinned community setup action](https://github.com/CS21B043/setup-rattle/blob/904e1c6fca6a3562a1964d2b281451dd12ba0316/action.yml) and an unofficial bootstrap of Rattle revision `3237c1496bb7566637d2bacf51c67d8c984d4e56`. It independently checks the [reported compiler SHA-256](https://github.com/anthropics/rattle/issues/13) and fetches upstream sources at that revision. The binary has no Anthropic release signature. To avoid trusting a community binary, bootstrap it locally following upstream’s instructions. The Linux job uses read-only repository permissions, no persisted checkout credentials and no shared proof cache. Do not run arbitrary PR code with secrets.

### Going beyond arithmetic

For a complete crate, preserve the project's own dependencies, `proofs/`, `specs/` and Bazel rules. Follow [upstream’s external module example](https://github.com/anthropics/rattle/tree/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/tests/outside) and build its proof-enabled target with `bazel build --override_module=rattle="$RATTLE_ROOT" //your/package:target`. Our single-file helper only covers standalone modules with the default tactic.

Keep complex code behind a narrow public interface. A compiler-backed declaration generator could read the packed [interface data](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/compiler/cli/src/disk.rt#L110-L120). [Those interfaces omit source positions](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/compiler/resolve/src/interface.rt#L37-L43). Type and contract mappings, editor locations and a runtime bridge to the compiled artifact each need separate work. The JavaScript implementations are outside the native library proof.
