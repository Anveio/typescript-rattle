# Which parts of the mapper have proofs?

`bun run test:mapper` checks the algorithm that orders numeric literals, the comparison rules used to translate contracts, and the input witnesses. It also runs the real TypeScript 7.1.2 compiler on the mapper's type aliases. Run `bun install --frozen-lockfile --ignore-scripts` and `bun run setup:antt` once or set `ANTT` to the checker executable.

## 1. Does the literal checker order the numbers correctly?

For canonical unsigned decimals `xs` and `ys`, the [AnTT theorem](order.antt.in) states

```text
orderCorrect : (xs ys : Sequence) → Canonical xs → Canonical ys →
  Meaning (order xs ys) (value xs) (value ys)
```

Here `Meaning` requires the returned ordering to agree with natural-number arithmetic. The proof covers arbitrary lengths, including zero represented as a single digit. It first proves a suffix cannot outweigh a larger leading digit at equal length. It then proves that length settles the comparison when lengths differ and longer numerals have no leading zero.

[The generator](generate.mjs) reads `Lower`, `AllowedOrders` and the `u32` limit directly from [the shipped aliases](../mapper/rules.txt). It checks all 100 digit pairs with symbolic suffixes, the 15 operator and ordering combinations, and comparison against 4,294,967,295. The recursive definitions are modeled by hand. A digest rejects edits to the surrounding TypeScript until that correspondence is reviewed. A digest cannot prove the correspondence.

## 2. Does translation preserve each comparison?

[The second generator](lowering.mjs) calls the production [bound and predicate translation functions](../mapper/proof.mjs) with symbolic operands. For every operator it proves both implications between the source relation and each of the two emitted forms. For instance, `x < y` must hold exactly when `x + 1 ≤ y`. Equality must impose both directions. All **20 implications** quantify over arbitrary naturals. This checks the constraints produced by operator dispatch. The loop that searches for a solution remains ordinary JavaScript.

## 3. Can a function pass because its preconditions are impossible?

In proof mode every accepted function has two obligations. AnTT checks a concrete input tuple against the very same bounds and hypotheses used by the universal theorem. Then it checks arithmetic safety and the declared postconditions for every valid input. If the search proposes a bad tuple, the witness proof fails. This rules out vacuous success for the emitted hypotheses. It does not prove that the search will always find an existing solution.

## How to audit the checks

* Inspect `.rattle-proofs/ordering/src/Lib.antt` after running `bun run test:mapper`. It contains the full generated model, tables, policy cases and translation theorems. Inspect `.rattle-proofs/` after `bun run prove` for the example input witness and universal proof.
* [Proof mutations](check.mjs) must fail at specific goals. They remove a digit, admit equality under `<`, change the maximum, weaken a strict bound and strengthen a non-strict predicate. [Witness tests](../scripts/test-witness.mjs) corrupt three proposed assignments.
* [Compiler tests](../scripts/test-comparator.mjs) check 1,187 assertions against the real TypeScript aliases. Each of five mutated files must fail at the intended assertion. These tests cover unions, non-integers and boundaries in addition to the single-decimal theorem.

The trusted components include AnTT with native naturals, the correspondence between TypeScript and its model, extraction and rendering, the parser, compiler and runtime. These proofs do not cover the entire mapper, JSON-RPC framing, source positions, JavaScript execution or arbitrary TypeScript programs.
