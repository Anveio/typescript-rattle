type Bit = 0 | 1;
type HeaderIndex = 0 | 1 | 2 | 3 | 4;

// Check the whole union, allowing wide numbers through for runtime validation.
type Checked<T extends number, Domain extends number> =
  T & (number extends T ? unknown : [T] extends [Domain] ? unknown : never);

export function allow_timestamp<const I extends number>(
  index: Checked<I, HeaderIndex>,
): Bit {
  if (!Number.isInteger(index) || index < 0 || index > 4) {
    throw new RangeError("Expected a header index from 0 to 4");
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
): HeaderIndex | 5 {
  for (const flag of [a, b, c, d, e]) {
    if (flag !== 0 && flag !== 1) {
      throw new RangeError("Expected each header flag to be 0 or 1");
    }
  }
  if (a) return 0;
  if (b) return 1;
  if (c) return 2;
  if (d) return 3;
  return e ? 4 : 5;
}
