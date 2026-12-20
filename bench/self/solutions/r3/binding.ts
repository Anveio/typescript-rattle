type Bit = 0 | 1;
type Index = 0 | 1 | 2 | 3 | 4;

// Accept a dynamic number, but check a literal union as a whole.
type Checked<N extends number, Domain extends number> =
  N & (number extends N ? unknown : [N] extends [Domain] ? unknown : never);

export function allow_timestamp<const N extends number>(index: Checked<N, Index>): Bit {
  if (!Number.isInteger(index) || index < 0 || index > 4) {
    throw new RangeError("index must be an integer from 0 to 4");
  }
  return index === 0 || index === 2 ? 0 : 1;
}

export function first_header<
  const A extends number,
  const B extends number,
  const C extends number,
  const D extends number,
  const E extends number,
>(
  a: Checked<A, Bit>,
  b: Checked<B, Bit>,
  c: Checked<C, Bit>,
  d: Checked<D, Bit>,
  e: Checked<E, Bit>,
): Index | 5 {
  for (const value of [a, b, c, d, e]) {
    if (value !== 0 && value !== 1) {
      throw new RangeError("each header flag must be 0 or 1");
    }
  }
  if (a) return 0;
  if (b) return 1;
  if (c) return 2;
  if (d) return 3;
  return e ? 4 : 5;
}
