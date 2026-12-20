// Compare natural number literals in decimal. Depth scales with the digit count.
type Digit = "0"|"1"|"2"|"3"|"4"|"5"|"6"|"7"|"8"|"9"
type Digits<S extends string, D extends Digit[] = []> =
  S extends `${infer H extends Digit}${infer T}` ? Digits<T, [...D,H]> :
  S extends "" ? D : []
type LengthOrder<A extends Digit[], B extends Digit[]> =
  A extends [Digit,...infer X extends Digit[]] ?
    B extends [Digit,...infer Y extends Digit[]] ? LengthOrder<X,Y> : 1 :
    B extends [] ? 0 : -1
type Lower = ["","0","01","012","0123","01234","012345","0123456","01234567","012345678"]
type LexOrder<A extends Digit[], B extends Digit[]> =
  A extends [infer H extends Digit,...infer X extends Digit[]] ?
    B extends [infer K extends Digit,...infer Y extends Digit[]] ?
      H extends K ? LexOrder<X,Y> : Lower[K] extends `${string}${H}${string}` ? -1 : 1
    : 1 : 0
type Order<A extends Digit[], B extends Digit[]> =
  LengthOrder<A,B> extends 0 ? LexOrder<A,B> : LengthOrder<A,B>
type Decimal<N extends number> = Digits<`${N}`>
// Distribute over literal unions so that every possible value must fit.
type U32<N extends number> = N extends unknown ?
  number extends N ? true :
  Decimal<N> extends [] ? false :
  Order<Decimal<N>, Decimal<4294967295>> extends 1 ? false : true
  : never
type U32Arg<N extends number> =
  false extends U32<N> ? { "expected u32 arguments": never } : unknown

// Independent arguments may be any pair from their respective unions.
type PairOrders<A extends number, B extends number> =
  A extends unknown ? B extends unknown ? Order<Decimal<A>, Decimal<B>> : never : never
type AllowedOrders = { "<": -1, "≤": -1 | 0, ">": 1, "≥": 1 | 0, "≡": 0 }
type Requirement<A extends number, B extends number, Op extends keyof AllowedOrders, Msg extends string> =
  false extends U32<A> | U32<B> ? unknown :
  number extends A | B ? unknown :
  [PairOrders<A, B>] extends [AllowedOrders[Op]] ? unknown : { [Key in Msg]: never }
