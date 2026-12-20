# A Rattle precondition in TypeScript

This feasibility demo asks whether an edit to a Rattle function's precondition can change which TypeScript calls compile, even when the argument types stay the same. It focuses on the half-open frame interval [first, end).

Use a trusted checkout with Node 26 and npm. Tested with Node 26.15.1, TypeScript 7.1.2 and macOS arm64. Only the TypeScript compiler and its platform package come from npm. The mapper lives in this directory. The --runExternalCode flag allows tsc to execute the local mapper.

```sh
npm ci --ignore-scripts
npm run check
node --import ./register.mjs src/example.ts
npm test
```

## Try the change

1. In src/example.ts change the two arguments to (2, 2). Both the check command and the Node command reject this empty clip.
2. In src/cuts.rt change only the precondition from `first < end` to `first ≤ end`. Run both commands again. They accept the same clip.
3. Try `frame_count.check(Number("32"), Number("2"))`. TypeScript sees two numbers and allows the call. The runtime guard rejects it.

Restore the original example before running the tests. The tests make their own temporary copies of the original and change the comparison in one case.

## What the example does

The mapper parses a single signature in src/cuts.rt, exposes a virtual TypeScript module and supplies source offsets for identifiers. Its generated types compare decimal digits for concrete unsigned 32-bit literals. The Node import hook uses the same interface parser to build an independent JavaScript runtime guard. The guard returns a frozen pair of validated arguments. The tests exercise the stock compiler and the Node hook in fresh processes.

This is a preflight check only. It never evaluates the Rattle body, computes the frame count, runs a compiler for Rattle, checks an AnTT proof or invokes a native worker. No claims are made about whether the fixture compiles or satisfies its postcondition. Editor navigation has not been tested.

## Limits

The recognizer expects the shape in src/cuts.rt with two u32 arguments, one < or ≤ comparison in argument order, and no nested braces or comments. It treats the body and optional ensures clause as opaque text. It is not a general parser. Unsupported layouts can trigger a mapper diagnostic. The TypeScript checks are illustrative for single numeric literals. Widening, unions, assertions and any can defeat inference. Use the runtime checks for every call. Do not use this demo as a security boundary.

A full implementation would derive the interface from compiler data, report any unsupported requirements, check decoded arguments again inside a Rattle executable and tie build evidence to the executable and its inputs.

## References

- [Colin McDonnell on content mappers](https://colinhacks.com/essays/typescript-content-mappers)
- [TypeScript mapper protocol](https://www.typescriptlang.org/docs/handbook/content-mappers/implementation.html)
- [Rattle contracts and limitations](https://github.com/anthropics/rattle/blob/main/rattle/docs/GUIDE.md)
