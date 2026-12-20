// Check a literal union as a whole. A widened number is checked at runtime.
type Checked<N extends number, Domain extends number> =
  N & (number extends N ? unknown : [N] extends [Domain] ? unknown : never);

type Flag<N extends number> = Checked<N, 0 | 1>;

export function allow_timestamp<const N extends number>(
  index: Checked<N, 0 | 1 | 2 | 3 | 4>,
): 0 | 1 {
  if (!Number.isInteger(index) || index < 0 || index > 4) {
    throw new RangeError("Expected an integer index from 0 to 4");
  }
  return index === 0 || index === 2 ? 0 : 1;
}

export function first_header<
  const A extends number,
  const B extends number,
  const C extends number,
  const D extends number,
  const E extends number,
>(a: Flag<A>, b: Flag<B>, c: Flag<C>, d: Flag<D>, e: Flag<E>): 0 | 1 | 2 | 3 | 4 | 5 {
  for (const value of [a, b, c, d, e]) {
    if (value !== 0 && value !== 1) {
      throw new RangeError("Expected each header flag to be 0 or 1");
    }
  }
  if (a) return 0;
  if (b) return 1;
  if (c) return 2;
  if (d) return 3;
  if (e) return 4;
  return 5;
}
