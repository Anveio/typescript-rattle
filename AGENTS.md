# TypeScript content mapper for Rattle

Start with Node 26. Run `npm ci --ignore-scripts`, `npm run check` and `npm test`. The check allows TypeScript to execute the local mapper. Inspect it before running code from an unfamiliar checkout.

1. Read `src/cuts.rt` and `src/example.ts`. The demo exposes a precondition check on a TypeScript import of a Rattle file.
2. Edit `mapper/interface.mjs` to recognize more signatures or contracts. The compiler and the Node loader share this parser.
3. Keep the virtual module in `mapper/index.mjs`, type rules in `mapper/rules.txt` and runtime checks in `register.mjs` consistent. Report unsupported contracts explicitly.
4. Add tests in `test.mjs` for accepted calls, rejected calls and dynamic values. Check that an edit to the Rattle contract changes the TypeScript result.

The current mapper recognizes one two-argument u32 signature and an ordering precondition. It does not compile a Rattle body, verify a postcondition or execute a Rattle function.
