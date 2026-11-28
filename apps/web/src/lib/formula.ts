/**
 * The Stepwise formula language, evaluated in the browser from the student's own values.
 * Mirrors services/engine/src/stepwise_engine/formula.py; both must pass
 * packages/schema/formula-vectors.json.
 */

export class FormulaError extends Error {}

type Node =
  | { t: "num"; v: number }
  | { t: "field"; f: string }
  | { t: "cell"; f: string; row: string; col: string }
  | { t: "row"; col: string }
  | { t: "neg"; x: Node }
  | { t: "bin"; op: "+" | "-" | "*" | "/" | "^"; l: Node; r: Node }
  | { t: "call"; name: string; args: Node[] };

type Token = { kind: "num" | "name" | "dollar" | "op"; value: string };

const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };
const FUNCTIONS = new Set([
  "mean",
  "sum",
  "min",
  "max",
  "count",
  "stdev",
  "abs",
  "sqrt",
  "round",
  "ln",
  "log10",
  "exp",
  "pow",
]);
const TOKEN =
  /(\d+(?:\.\d*)?(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?)|([A-Za-z_][A-Za-z0-9_]*)|(\$[A-Za-z_][A-Za-z0-9_]*)|([-+*/^(),[\]])/y;
const MAX_LENGTH = 500;
const MAX_DEPTH = 40;

export function tokenize(source: string): Token[] {
  if (source.length > MAX_LENGTH) throw new FormulaError("Formula is too long.");
  const src = source.trimEnd();
  const tokens: Token[] = [];
  let pos = 0;
  while (pos < src.length) {
    while (/\s/.test(src[pos] ?? "")) pos++;
    TOKEN.lastIndex = pos;
    const m = TOKEN.exec(src);
    if (m?.index !== pos) {
      throw new FormulaError(`Unexpected character at position ${pos}: '${src[pos] ?? ""}'`);
    }
    if (m[1] !== undefined) tokens.push({ kind: "num", value: m[1] });
    else if (m[2] !== undefined) tokens.push({ kind: "name", value: m[2] });
    else if (m[3] !== undefined) tokens.push({ kind: "dollar", value: m[3] });
    else tokens.push({ kind: "op", value: m[4] ?? "" });
    pos = TOKEN.lastIndex;
  }
  return tokens;
}

class Parser {
  private i = 0;
  private depth = 0;
  constructor(private readonly tokens: Token[]) {}

  private peek(): Token | undefined {
    return this.tokens[this.i];
  }

  private take(): Token {
    const tok = this.tokens[this.i];
    if (!tok) throw new FormulaError("Formula ended unexpectedly.");
    this.i++;
    return tok;
  }

  private expect(value: string) {
    const tok = this.take();
    if (tok.value !== value)
      throw new FormulaError(`Expected '${value}' but found '${tok.value}'.`);
  }

  private nest() {
    this.depth++;
    if (this.depth > MAX_DEPTH) throw new FormulaError("Formula is nested too deeply.");
  }

  parse(): Node {
    const node = this.expr();
    const rest = this.peek();
    if (rest) throw new FormulaError(`Unexpected '${rest.value}'.`);
    return node;
  }

  private expr(): Node {
    this.nest();
    let node = this.term();
    for (
      let tok = this.peek();
      tok && (tok.value === "+" || tok.value === "-");
      tok = this.peek()
    ) {
      this.take();
      node = { t: "bin", op: tok.value, l: node, r: this.term() };
    }
    this.depth--;
    return node;
  }

  private term(): Node {
    let node = this.unary();
    for (
      let tok = this.peek();
      tok && (tok.value === "*" || tok.value === "/");
      tok = this.peek()
    ) {
      this.take();
      node = { t: "bin", op: tok.value, l: node, r: this.unary() };
    }
    return node;
  }

  private unary(): Node {
    const tok = this.peek();
    if (tok?.value === "-") {
      this.take();
      this.nest();
      const node: Node = { t: "neg", x: this.unary() };
      this.depth--;
      return node;
    }
    if (tok?.value === "+") {
      this.take();
      return this.unary();
    }
    return this.power();
  }

  private power(): Node {
    const base = this.primary();
    if (this.peek()?.value === "^") {
      this.take();
      this.nest();
      const node: Node = { t: "bin", op: "^", l: base, r: this.unary() };
      this.depth--;
      return node;
    }
    return base;
  }

  private key(): string {
    const tok = this.take();
    if (tok.kind === "name" || (tok.kind === "num" && /^\d+$/.test(tok.value))) return tok.value;
    if (tok.value === "*") return "*";
    throw new FormulaError(`Expected a row or column key but found '${tok.value}'.`);
  }

  private primary(): Node {
    const tok = this.take();
    if (tok.kind === "num") return { t: "num", v: Number(tok.value) };
    if (tok.kind === "dollar") return { t: "row", col: tok.value.slice(1) };
    if (tok.kind === "op" && tok.value === "(") {
      const node = this.expr();
      this.expect(")");
      return node;
    }
    if (tok.kind === "name") {
      const next = this.peek();
      if (next?.value === "(") {
        if (!FUNCTIONS.has(tok.value)) throw new FormulaError(`Unknown function '${tok.value}'.`);
        this.take();
        const args: Node[] = [];
        if (this.peek() && this.peek()?.value !== ")") {
          args.push(this.expr());
          while (this.peek()?.value === ",") {
            this.take();
            args.push(this.expr());
          }
        }
        this.expect(")");
        return { t: "call", name: tok.value, args };
      }
      if (next?.value === "[") {
        this.take();
        const row = this.key();
        this.expect("]");
        this.expect("[");
        const col = this.key();
        if (col === "*") throw new FormulaError("A column key cannot be '*'.");
        this.expect("]");
        return { t: "cell", f: tok.value, row, col };
      }
      if (tok.value in CONSTANTS) return { t: "num", v: CONSTANTS[tok.value] ?? 0 };
      return { t: "field", f: tok.value };
    }
    throw new FormulaError(`Unexpected '${tok.value}'.`);
  }
}

export function parse(source: string): Node {
  return new Parser(tokenize(source)).parse();
}

export type FormulaEnv = {
  numbers: Record<string, number>;
  tables: Record<string, Record<string, Record<string, number>>>;
  row?: Record<string, number>;
};

type Value = number | number[];

function scalar(v: Value): number {
  if (Array.isArray(v)) {
    throw new FormulaError("A list of values was used where a single number is needed.");
  }
  return v;
}

function flatten(values: Value[]): number[] {
  return values.flatMap((v) => (Array.isArray(v) ? v : [v]));
}

function need(xs: number[], name: string): number[] {
  if (xs.length === 0) throw new FormulaError(`${name}() needs at least one value.`);
  return xs;
}

function stdev(xs: number[]): number {
  if (xs.length < 2) throw new FormulaError("Standard deviation needs at least two values.");
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}

/** Python's built-in sum() adds left to right; so does this, to keep results bit-identical. */
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

const AGGREGATES: Record<string, (xs: number[]) => number> = {
  mean: (xs) => sum(need(xs, "mean")) / xs.length,
  sum,
  min: (xs) => Math.min(...need(xs, "min")),
  max: (xs) => Math.max(...need(xs, "max")),
  count: (xs) => xs.length,
  stdev,
};

function roundHalfAway(x: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.sign(x) * (Math.floor(Math.abs(x) * factor + 0.5) / factor) || 0;
}

function missing(what: string) {
  return new FormulaError(`Enter ${what} first.`);
}

function ev(node: Node, env: FormulaEnv): Value {
  switch (node.t) {
    case "num":
      return node.v;
    case "field": {
      const v = env.numbers[node.f];
      if (v === undefined) throw missing(`a value for ${node.f}`);
      return v;
    }
    case "cell": {
      const table = env.tables[node.f] ?? {};
      if (node.row === "*") {
        const col = Object.values(table)
          .map((r) => r[node.col])
          .filter((x): x is number => x !== undefined);
        if (col.length === 0) throw missing(`values in column ${node.col} of ${node.f}`);
        return col;
      }
      const v = table[node.row]?.[node.col];
      if (v === undefined) throw missing(`${node.f} row ${node.row}, column ${node.col}`);
      return v;
    }
    case "row": {
      const v = env.row?.[node.col];
      if (v === undefined) throw missing(`this row's ${node.col}`);
      return v;
    }
    case "neg":
      return -scalar(ev(node.x, env));
    case "bin": {
      const a = scalar(ev(node.l, env));
      const b = scalar(ev(node.r, env));
      switch (node.op) {
        case "+":
          return a + b;
        case "-":
          return a - b;
        case "*":
          return a * b;
        case "/":
          if (b === 0) throw new FormulaError("Division by zero.");
          return a / b;
        case "^": {
          const r = a ** b;
          if (!Number.isFinite(r)) throw new FormulaError("The power cannot be computed.");
          return r;
        }
      }
      throw new FormulaError("Invalid formula.");
    }
    case "call": {
      const values = node.args.map((a) => ev(a, env));
      const agg = AGGREGATES[node.name];
      if (agg) return agg(flatten(values));
      const x = scalar(values[0] ?? 0);
      switch (node.name) {
        case "abs":
          return Math.abs(x);
        case "sqrt":
          if (x < 0) throw new FormulaError("Square root of a negative number.");
          return Math.sqrt(x);
        case "ln":
        case "log10":
          if (x <= 0) throw new FormulaError("Logarithm of a non-positive number.");
          return node.name === "ln" ? Math.log(x) : Math.log10(x);
        case "exp":
          return Math.exp(x);
        case "pow":
          return x ** scalar(values[1] ?? 0);
        case "round":
          return roundHalfAway(x, values.length > 1 ? Math.trunc(scalar(values[1] ?? 0)) : 0);
      }
      throw new FormulaError(`Unknown function '${node.name}'.`);
    }
  }
}

export function evaluate(source: string, env: FormulaEnv): number {
  const value = scalar(ev(parse(source), env));
  if (!Number.isFinite(value)) throw new FormulaError("The result is not a finite number.");
  return value;
}

/** Format a computed value for the answer field, honoring the field's decimals when known. */
export function formatResult(value: number, decimals: number | null | undefined): string {
  if (decimals !== null && decimals !== undefined) return value.toFixed(Math.max(0, decimals));
  const abs = Math.abs(value);
  if (abs !== 0 && (abs < 1e-4 || abs >= 1e7)) return value.toExponential(3);
  return String(Number(value.toPrecision(6)));
}
