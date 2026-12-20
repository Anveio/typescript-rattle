// A shared, deliberately small grammar for the mapper, runtime and proof generator.
// JS string indices are UTF-16 offsets, as required by the mapper protocol.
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
const comparisons = new Set(["<", "≤", ">", "≥", "≡"]);

function fail(start, message) {
  throw Object.assign(new SyntaxError(message), { start });
}

function scanner(source) {
  const code = /[A-Za-z_][A-Za-z_0-9]*|[0-9][0-9_]*|->|[^]/y;
  // AnTT treats a+b as one name, unlike the arithmetic in a Rattle body.
  const contract = /[(){}]|[^(){} \n\r\t]+/y;
  let pos = 0;
  return function next(inClause) {
    while (pos < source.length) {
      if (/[ \n\r\t]/.test(source[pos])) {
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
        const text = pattern.exec(source)[0];
        pos = pattern.lastIndex;
        return { text, start };
      }
    }
    return { text: "", start: pos };
  };
}

function show(expr) {
  if (expr.type === "var") return expr.name;
  if (expr.type === "num") return String(expr.value);
  return "(" + show(expr.left) + " " + expr.op + " " + show(expr.right) + ")";
}

export function readModule(source) {
  const next = scanner(source);
  let inClause = false;
  let token = next(false);

  function take(value) {
    if (token.text !== value) return false;
    token = next(inClause);
    return true;
  }
  function expect(value) {
    if (!take(value)) fail(token.start, 'Expected "' + value + '" in the supported Rattle subset');
  }
  function declare(seen) {
    const { text: name, start } = token;
    if (!identifier.test(name) || reserved.has(name)) fail(start, "Expected a non-reserved identifier");
    if (seen.has(name)) fail(start, "Duplicate declaration of " + name);
    seen.add(name);
    token = next(false);
    return { name, start };
  }

  function expression(names, kind) {
    let nodes = 0;

    function atom() {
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

    function chain(parseOperand, operators) {
      let left = parseOperand();
      while (operators.includes(token.text)) {
        const { text: op, start } = token;
        token = next(inClause);
        left = { type: "binary", op, left, right: parseOperand(), start };
      }
      return left;
    }
    function product() { return chain(atom, ["*"]); }
    function sum() { return chain(product, ["+", "-"]); }
    const expr = sum();
    if (kind === "requires" && expr.type === "binary")
      fail(expr.start, "Preconditions only support comparisons of parameters and u32 literals");
    return expr;
  }

  function clause(names) {
    const { text: kind, start } = token;
    expect(kind);
    inClause = true;
    expect("{");
    function comparison() {
      const left = expression(names, kind);
      const op = token.text;
      if (!comparisons.has(op)) fail(token.start, "Expected <, ≤, >, ≥ or ≡ in a contract");
      expect(op);
      const right = expression(names, kind);
      return {left,op,right,text:show(left)+" "+op+" "+show(right)};
    }
    const when = [];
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
  function block(names, budget) {
    expect("{");
    let result;
    const start = token.start;
    if (take("if")) {
      if (--budget.remaining < 0) fail(start,"Too many branches");
      const left = expression(names,"requires");
      const op = token.text;
      if (!take("<") && !take(">")) fail(token.start,"Expected < or > in an if condition");
      const right = expression(names,"requires");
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

  const functions = [];
  const exports = new Set();
  while (token.text) {
    const total = take("#");
    if (total) { expect("["); expect("total"); expect("]"); }
    expect("pub");
    expect("fn");
    const fn = declare(exports);
    const names = new Set();
    const params = [];
    expect("(");
    do {
      params.push(declare(names));
      expect(":");
      expect("u32");
    } while (take(",") && token.text !== ")");
    expect(")");
    expect("->");
    expect("u32");
    const requires = [], ensures = [];
    while (token.text === "requires" || token.text === "ensures") {
      const clauses = token.text === "requires" ? requires : ensures;
      clauses.push(clause(names));
    }
    const body = block(names,{remaining:32});
    functions.push({ ...fn, params, requires, ensures, body, total });
  }
  if (!functions.length) fail(token.start, "Expected at least one public u32 function");
  return functions;
}
