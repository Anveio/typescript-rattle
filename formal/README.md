# Which parts of the mapper have proofs?

`bun run test:mapper` checks the algorithm that orders numeric literals, the comparison rules used to translate contracts, and the input witnesses. It also runs the real TypeScript 7.1.2 compiler on the mapper's type aliases. Run `bun install --frozen-lockfile --ignore-scripts` and `bun run setup:antt` once or set `ANTT` to the checker executable.

## 1. Does the literal checker order the numbers correctly?

For canonical unsigned decimals `xs` and `ys`, the [AnTT theorem](order.antt.in) states

```text
orderCorrect : (xs ys : Sequence) → Canonical xs → Canonical ys →
  Meaning (order xs ys) (value xs) (value ys)
```

Here `Meaning` requires the returned ordering to agree with natural-number arithmetic. The proof covers arbitrary lengths, including zero represented as a single digit. It first proves a suffix cannot outweigh a larger leading digit at equal length. It then proves that length settles the comparison when lengths differ and longer numerals have no leading zero.

[The generator](generate.mjs) reads `Lower`, `AllowedOrders` and the `u32` limit directly from [the shipped aliases](../mapper/rules.ts). It checks all 100 digit pairs with symbolic suffixes, the 15 operator and ordering combinations, and comparison against 4,294,967,295. The recursive definitions are modeled by hand. A digest rejects edits to the surrounding TypeScript until that correspondence is reviewed. A digest cannot prove the correspondence.

## 2. Does translation preserve each comparison?

[The second generator](lowering.mjs) calls the production [bound and predicate translation functions](../mapper/proof.ts) with symbolic operands. For every operator it proves both implications between the source relation and each of the two emitted forms. For instance, `x < y` must hold exactly when `x + 1 ≤ y`. Equality must impose both directions. All **20 implications** quantify over arbitrary naturals. This checks the constraints produced by operator dispatch. The solver model below also checks the effect of each update.

## 3. Can a function pass because its preconditions are impossible?

In proof mode every accepted function has two obligations. AnTT checks a concrete input tuple against the very same bounds and hypotheses used by the universal theorem. Then it checks arithmetic safety and the declared postconditions for every valid input. If the search proposes a bad tuple, the witness proof fails. This rules out vacuous success for the emitted hypotheses. For an empty domain, the checker must establish a contradiction from the hypotheses. The search can still time out or fail to construct a certificate.

## How to audit the checks

* Inspect `.rattle-proofs/ordering/src/Lib.antt` after running `bun run test:mapper`. It contains the full generated model, tables, policy cases and translation theorems. Inspect `.rattle-proofs/` after `bun run prove` for the example input witness and universal proof.
* [Proof mutations](check.mjs) must fail at specific goals. They remove a digit, admit equality under `<`, change the maximum, weaken a strict bound and strengthen a non-strict predicate. [Witness tests](../scripts/test-witness.mjs) corrupt three proposed assignments.
* [Compiler tests](../scripts/test-comparator.mjs) check 1,187 assertions against the real TypeScript aliases. Each of five mutated files must fail at the intended assertion. These tests cover unions, non-integers and boundaries in addition to the single-decimal theorem.

## Where does the mapper use itself?

The production mapper runs directly from strict TypeScript sources on Bun. Its workspace manifest launches `bun index.ts`. The [runtime](../mapper/runtime.ts) registers a loader before the mapper imports [spans.rt](../mapper/spans.rt) and [bounds.rt](../mapper/bounds.rt). This lets the parser load the first module without assuming the very arithmetic that it needs to check. The Node compatibility entry is generated from [register.ts](../register.ts).

```sh
bun run check:mapper                  # TypeScript 7.1.2, including both mapped modules
RATTLE_PROVE=1 bun run check:mapper   # also check their bodies with AnTT
bun run test:mapper                   # ordering, operators, compiler and witness tests
bun run test:self                     # model proofs, source mutations and real compiler runs
```

**Four of four production Rattle functions have checked contracts.** The [native x86-64 job](https://github.com/Anveio/typescript-rattle/actions/runs/50622455285) independently built both modules with proof checking enabled. [The inventory](self.mjs) reads every mapper module, requires a total annotation and postcondition for every Rattle function, and checks for witnesses and universal obligations. The four functions calculate the byte position after a header, remaining length, a clamped source offset and the new lower bound in a constraint solver.

**Whole-program verification is open.** Seven TypeScript files remain in scope. A model proof checks a stated property under assumptions. A source digest or an extracted operator helps detect drift between a model and its implementation. Neither proves that arbitrary TypeScript behaves like its model.

| Production source | Property checked | What still needs to be trusted or proved |
|---|---|---|
| [interface.ts](../mapper/interface.ts) | [Scanner progress, nesting, limits and precedence](parser.mjs) | Token recognition, complete grammar and fidelity of the parsed tree |
| [rules.ts](../mapper/rules.ts) | [Ordering and operator policies](generate.mjs), [finite literal unions](signatures.mjs) | TypeScript inference, distribution and behavior at compiler limits |
| [generate.ts](../mapper/generate.ts) | [Both call signatures and 25 comparison cases](signatures.mjs), [span bounds](transport.mjs) | Rendering, symbol correspondence and editor behavior |
| [proof.ts](../mapper/proof.ts) | [Comparison lowering](lowering.mjs), [least admissible update and conflicts](solver.mjs), [exhaustive branch obligations](paths.mjs) | Translation from parsed expressions to proof terms, outer loop, process execution and checker output |
| [runtime.ts](../mapper/runtime.ts) | [Inductive evaluation model](runtime.mjs) for checked arithmetic, branches, comparisons, guards and inputs | Bindings, JS numeric conversions, host loaders and interpreter correspondence |
| [index.ts](../mapper/index.ts) | [Complete frames consume the right bytes and make progress, incomplete frames wait](transport.mjs) | Delimiter detection, header and JSON decoding, I/O and dispatch. Buffer size must fit a u32. |
| [register.ts](../register.ts) | [Generated entry consistency](../scripts/node-entry.mjs) and installation tests only | Node module hooks, type stripping and platform behavior |

Inspect the checked models under `.rattle-proofs/self/*/src/Lib.antt`. AnTT, its native naturals, the host toolchains and the model-to-source correspondence remain in the trust base.

[The integration test](dogfood.mjs) compiles copies of the actual implementation. Three incorrect literal calls must fail at their call sites. Four edited Rattle bodies must still type-check and then fail in proof mode for the intended function. [The protocol test](protocol.mjs) exercises a UTF-8 sequence split across writes, UTF-16 mapping slices, recovery and malformed frames. These are executable regression tests.
