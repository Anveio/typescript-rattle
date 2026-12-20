// A shared, deliberately small grammar for the mapper, runtime and proof generator.
// JS string indices are UTF-16 offsets, as required by the mapper protocol.
type Token = { text: string; start: number };
export type Identifier = { name: string; start: number };
export type Op = "<" | "≤" | ">" | "≥" | "≡";
export type Atom =
  | { type: "num"; value: number; start: number }
  | ({ type: "var" } & Identifier);
export type Expr = Atom | {
  type: "binary"; op: "+" | "-" | "*"; left: Expr; right: Expr; start: number;
};
export type Comparison<T extends Expr = Expr> = { left: T; op: Op; right: T };
type Printed<T extends Expr> = Comparison<T> & { text: string };
export type Clause<T extends Expr = Expr> = Printed<T> & {
  when: Printed<T>[]; start: number;
};
export type Body = Expr | {
  type: "if"; condition: Comparison<Atom> & { op: "<" | ">" };
  yes: Body; no: Body; start: number;
};
export type Fn = Identifier & {
  params: Identifier[]; requires: Clause<Atom>[]; ensures: Clause[]; body: Body; total: boolean;
};

const reserved = new Set((
  "_ as break continue else ensures false fn if let loop mut pub requires return true use while " +
  "Self abstract async await become box const crate do dyn enum extern final for gen ghost impl " +
  "in macro match mod move override priv ref self static struct super trait try type typeof " +
  "unsafe unsized virtual where yield " +
  "data record deriving module package open unfoldable abbrev axiom unfold unfolding ruleset " +
  "mutual infix infixl infixr elim Type coe fcoe tcoe hcom com " +
  "arguments case catch class debugger default delete eval export extends finally function " +
  "implements import instanceof interface new null private protected public switch this throw " +
  "var void with result u32 __proto__"
).split(" "));
const identifier = /^[A-Za-z_][A-Za-z_0-9]*$/;
const decimal = /^[0-9](?:_?[0-9])*$/;

function fail(start: number, message: string): never {
  throw Object.assign(new SyntaxError(message), { start });
}

function scanner(source: string) {
  const code = /[A-Za-z_][A-Za-z_0-9]*|[0-9][0-9_]*|->|[^]/y;
  // AnTT treats a+b as one name, unlike the arithmetic in a Rattle body.
  const contract = /[(){}]|[^(){} \n\r\t]+/y;
  let pos = 0;
  return function next(inClause: boolean): Token {
    while (pos < source.length) {
      if (/[ \n\r\t]/.test(source.charAt(pos))) {
        pos++;
      } else if (!inClause && source.startsWith("//", pos)) {
        const end = source.indexOf("\n", pos);
        pos = end < 0 ? source.length : end + 1;
      } else if (!inClause && source.startsWith("/*", pos)) {
        const start = pos;
        pos += 2;
        let depth = 1;
        while (depth) {
          if (pos === source.length) fail(start, "Unterminated block comment");
          if (source.startsWith("/*", pos)) { depth++; pos += 2; }
          else if (source.startsWith("*/", pos)) { depth--; pos += 2; }
          else pos++;
        }
      } else {
        const pattern = inClause ? contract : code;
        const start = pattern.lastIndex = pos;
        const match = pattern.exec(source);
        if (!match || pattern.lastIndex <= pos) fail(start, "Expected a nonempty token");
        const text = match[0];
        pos = pattern.lastIndex;
        return { text, start };
      }
    }
    return { text: "", start: pos };
  };
}

function show(expr: Expr): string {
  if (expr.type === "var") return expr.name;
  if (expr.type === "num") return String(expr.value);
  return "(" + show(expr.left) + " " + expr.op + " " + show(expr.right) + ")";
}

export function readModule(source: string): Fn[] {
  const next = scanner(source);
  let inClause = false;
  let token = next(false);

  function take(value: string) {
    if (token.text !== value) return false;
    token = next(inClause);
    return true;
  }
  function expect(value: string) {
    if (!take(value)) fail(token.start, 'Expected "' + value + '" in the supported Rattle subset');
  }
  function declare(seen: Set<string>): Identifier {
    const { text: name, start } = token;
    if (!identifier.test(name) || reserved.has(name)) fail(start, "Expected a non-reserved identifier");
    if (seen.has(name)) fail(start, "Duplicate declaration of " + name);
    seen.add(name);
    token = next(false);
    return { name, start };
  }

  function expression(names: Set<string>, kind: "requires" | "ensures" | "body"): Expr {
    let nodes = 0;

    function atom(): Expr {
      const { text, start } = token;
      if (++nodes > 128) fail(start, "Expression exceeds the mapper's 128-atom limit");
      if (take("(")) {
        const value = sum();
        expect(")");
        return value;
      }
      if (decimal.test(text)) {
        const value = Number(text.replaceAll("_", ""));
        if (value > 4294967295) fail(start, "Expected an unsigned 32-bit literal");
        token = next(inClause);
        return { type: "num", value, start };
      }
      if (names.has(text) || (kind === "ensures" && text === "result")) {
        token = next(inClause);
        return { type: "var", name: text, start };
      }
      fail(start, "Expected a parameter or u32 literal" +
        (kind === "ensures" ? " or result" : "") +
        (inClause ? ". Separate contract operators with spaces" : ""));
    }

    function chain(parseOperand: () => Expr, level: "sum" | "product"): Expr {
      let left = parseOperand();
      for (;;) {
        const { text: op, start } = token;
        if (op !== "*" && op !== "+" && op !== "-") return left;
        if ((level === "product") !== (op === "*")) return left;
        token = next(inClause);
        left = { type: "binary", op, left, right: parseOperand(), start };
      }
    }
    function product() { return chain(atom, "product"); }
    function sum() { return chain(product, "sum"); }
    return sum();
  }

  function operand(names: Set<string>): Atom {
    const expr = expression(names, "requires");
    if (expr.type === "binary")
      fail(expr.start, "Preconditions only support comparisons of parameters and u32 literals");
    return expr;
  }

  function clause<T extends Expr>(kind: "requires" | "ensures", parse: () => T): Clause<T> {
    const { start } = token;
    expect(kind);
    inClause = true;
    expect("{");
    function comparison(): Printed<T> {
      const left = parse();
      const op = token.text;
      if (op !== "<" && op !== "≤" && op !== ">" && op !== "≥" && op !== "≡")
        fail(token.start, "Expected <, ≤, >, ≥ or ≡ in a contract");
      expect(op);
      const right = parse();
      return {left,op,right,text:show(left)+" "+op+" "+show(right)};
    }
    const when: Printed<T>[] = [];
    let goal = comparison();
    while (kind === "ensures" && take("→")) {
      if (when.length === 16) fail(start,"Too many implications");
      when.push(goal);
      goal = comparison();
    }
    inClause = false;
    expect("}");
    return {...goal,when,text:[...when,goal].map(c=>c.text).join(" → "),start};
  }

  // Only a tail-position conditional, with an atomic test on each side.
  // Conditions themselves cannot perform unchecked arithmetic.
  function block(names: Set<string>, budget: { remaining: number }): Body {
    expect("{");
    let result: Body;
    const start = token.start;
    if (take("if")) {
      if (--budget.remaining < 0) fail(start,"Too many branches");
      const left = operand(names);
      const op = token.text;
      if (op !== "<" && op !== ">") fail(token.start,"Expected < or > in an if condition");
      expect(op);
      const right = operand(names);
      const yes = block(names,budget);
      expect("else");
      const no = block(names,budget);
      result = {type:"if",condition:{left,op,right},yes,no,start};
    } else {
      result = expression(names,"body");
    }
    expect("}");
    return result;
  }

  const functions: Fn[] = [];
  const exports = new Set<string>();
  while (token.text) {
    const total = take("#");
    if (total) { expect("["); expect("total"); expect("]"); }
    expect("pub");
    expect("fn");
    const fn = declare(exports);
    const names = new Set<string>();
    const params: Identifier[] = [];
    expect("(");
    do {
      params.push(declare(names));
      expect(":");
      expect("u32");
    } while (take(",") && token.text !== ")");
    expect(")");
    expect("->");
    expect("u32");
    const requires: Clause<Atom>[] = [], ensures: Clause[] = [];
    while (token.text === "requires" || token.text === "ensures") {
      if (token.text === "requires") requires.push(clause("requires", () => operand(names)));
      else ensures.push(clause("ensures", () => expression(names,"ensures")));
    }
    const body = block(names,{remaining:32});
    functions.push({ ...fn, params, requires, ensures, body, total });
  }
  if (!functions.length) fail(token.start, "Expected at least one public u32 function");
  return functions;
}
