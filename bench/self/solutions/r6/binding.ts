// Dynamic numbers are checked at runtime. A literal union must fit as a whole.
type Checked<N extends number, Domain extends number> =
  N & (number extends N ? unknown : [N] extends [Domain] ? unknown : never);

type Flag = 0 | 1;
type HeaderIndex = 0 | 1 | 2 | 3 | 4;

export function allow_timestamp<const I extends number>(
  index: Checked<I, HeaderIndex>,
): Flag {
  if (!Number.isInteger(index) || index < 0 || index > 4) {
    throw new RangeError("Expected a header index from 0 through 4");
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
  a: Checked<A, Flag>,
  b: Checked<B, Flag>,
  c: Checked<C, Flag>,
  d: Checked<D, Flag>,
  e: Checked<E, Flag>,
): HeaderIndex | 5 {
  for (const flag of [a, b, c, d, e]) {
    if (flag !== 0 && flag !== 1) {
      throw new RangeError("Expected each header flag to be 0 or 1");
    }
  }

  if (a === 1) return 0;
  if (b === 1) return 1;
  if (c === 1) return 2;
  if (d === 1) return 3;
  return e === 1 ? 4 : 5;
}
