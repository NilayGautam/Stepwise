"""The Stepwise formula language.

A tiny, safe arithmetic language for values a manual defines by formula. The AI writes formulas;
it never computes results. The browser evaluates formulas from the student's own data
(``apps/web/src/lib/formula.ts``). Both implementations are tested against
``packages/schema/formula-vectors.json`` so they cannot drift.

Grammar::

    expr     := term (('+' | '-') term)*
    term     := unary (('*' | '/') unary)*
    unary    := '-' unary | power
    power    := primary ('^' unary)?
    primary  := NUMBER | ref | call | '(' expr ')'
    call     := NAME '(' (expr (',' expr)*)? ')'
    ref      := FIELD_ID                      # a number field, e.g. s2_mass_khp
              | FIELD_ID '[' KEY ']' '[' KEY ']'   # one table cell: row key, column key
              | FIELD_ID '[' '*' ']' '[' KEY ']'   # a whole table column (a list)
              | '$' KEY                      # same-row column, only in table column formulas

Functions: mean, sum, min, max, count, stdev (sample), abs, sqrt, round(x, digits), ln, log10,
exp, pow(x, y). Constants: pi, e.
"""

from __future__ import annotations

import math
import re
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass

type Number = float
type Value = float | list[float]


class FormulaError(ValueError):
    pass


# ---------------------------------------------------------------------------
# AST
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Num:
    value: float


@dataclass(frozen=True)
class FieldRef:
    field: str


@dataclass(frozen=True)
class CellRef:
    field: str
    row: str  # "*" means every row
    col: str


@dataclass(frozen=True)
class RowRef:
    col: str


@dataclass(frozen=True)
class Unary:
    op: str
    operand: Node


@dataclass(frozen=True)
class Binary:
    op: str
    left: Node
    right: Node


@dataclass(frozen=True)
class Call:
    name: str
    args: tuple[Node, ...]


type Node = Num | FieldRef | CellRef | RowRef | Unary | Binary | Call

CONSTANTS = {"pi": math.pi, "e": math.e}
FUNCTIONS = {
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
}

_TOKEN = re.compile(
    r"\s*(?:(?P<num>\d+(?:\.\d*)?(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?)"
    r"|(?P<name>[A-Za-z_][A-Za-z0-9_]*)"
    r"|(?P<dollar>\$[A-Za-z_][A-Za-z0-9_]*)"
    r"|(?P<op>[-+*/^(),\[\]]))"
)
MAX_LENGTH = 500
MAX_DEPTH = 40


def tokenize(source: str) -> list[tuple[str, str]]:
    if len(source) > MAX_LENGTH:
        msg = "Formula is too long."
        raise FormulaError(msg)
    tokens: list[tuple[str, str]] = []
    pos = 0
    source = source.rstrip()
    while pos < len(source):
        while source[pos].isspace():
            pos += 1
        m = _TOKEN.match(source, pos)
        if not m or m.end() == pos:
            msg = f"Unexpected character at position {pos}: {source[pos]!r}"
            raise FormulaError(msg)
        kind = m.lastgroup
        assert kind is not None
        tokens.append((kind, m.group(kind)))
        pos = m.end()
    return tokens


class _Parser:
    def __init__(self, tokens: list[tuple[str, str]]) -> None:
        self.tokens = tokens
        self.i = 0
        self.depth = 0

    def peek(self) -> tuple[str, str] | None:
        return self.tokens[self.i] if self.i < len(self.tokens) else None

    def take(self) -> tuple[str, str]:
        tok = self.peek()
        if tok is None:
            msg = "Formula ended unexpectedly."
            raise FormulaError(msg)
        self.i += 1
        return tok

    def expect(self, value: str) -> None:
        tok = self.take()
        if tok[1] != value:
            msg = f"Expected '{value}' but found '{tok[1]}'."
            raise FormulaError(msg)

    def parse(self) -> Node:
        node = self.expr()
        if self.peek() is not None:
            msg = f"Unexpected '{self.peek()[1]}'."  # type: ignore[index]
            raise FormulaError(msg)
        return node

    def nest(self) -> None:
        self.depth += 1
        if self.depth > MAX_DEPTH:
            msg = "Formula is nested too deeply."
            raise FormulaError(msg)

    def expr(self) -> Node:
        self.nest()
        node = self.term()
        while (tok := self.peek()) and tok[1] in ("+", "-"):
            self.take()
            node = Binary(tok[1], node, self.term())
        self.depth -= 1
        return node

    def term(self) -> Node:
        node = self.unary()
        while (tok := self.peek()) and tok[1] in ("*", "/"):
            self.take()
            node = Binary(tok[1], node, self.unary())
        return node

    def unary(self) -> Node:
        tok = self.peek()
        if tok and tok[1] == "-":
            self.take()
            self.nest()
            node = Unary("-", self.unary())
            self.depth -= 1
            return node
        if tok and tok[1] == "+":
            self.take()
            return self.unary()
        return self.power()

    def power(self) -> Node:
        base = self.primary()
        tok = self.peek()
        if tok and tok[1] == "^":
            self.take()
            self.nest()
            node = Binary("^", base, self.unary())
            self.depth -= 1
            return node
        return base

    def key(self) -> str:
        kind, value = self.take()
        if kind == "name" or (kind == "num" and value.isdigit()):
            return value
        if value == "*":
            return "*"
        msg = f"Expected a row or column key but found '{value}'."
        raise FormulaError(msg)

    def primary(self) -> Node:
        kind, value = self.take()
        if kind == "num":
            return Num(float(value))
        if kind == "dollar":
            return RowRef(value[1:])
        if kind == "op" and value == "(":
            node = self.expr()
            self.expect(")")
            return node
        if kind == "name":
            nxt = self.peek()
            if nxt and nxt[1] == "(":
                if value not in FUNCTIONS:
                    msg = f"Unknown function '{value}'."
                    raise FormulaError(msg)
                self.take()
                args: list[Node] = []
                if self.peek() and self.peek()[1] != ")":  # type: ignore[index]
                    args.append(self.expr())
                    while self.peek() and self.peek()[1] == ",":  # type: ignore[index]
                        self.take()
                        args.append(self.expr())
                self.expect(")")
                return Call(value, tuple(args))
            if nxt and nxt[1] == "[":
                self.take()
                row = self.key()
                self.expect("]")
                self.expect("[")
                col = self.key()
                if col == "*":
                    msg = "A column key cannot be '*'."
                    raise FormulaError(msg)
                self.expect("]")
                return CellRef(value, row, col)
            if value in CONSTANTS:
                return Num(CONSTANTS[value])
            return FieldRef(value)
        msg = f"Unexpected '{value}'."
        raise FormulaError(msg)


def parse(source: str) -> Node:
    return _Parser(tokenize(source)).parse()


# ---------------------------------------------------------------------------
# Validation against the fields that exist
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class TableShape:
    rows: frozenset[str]
    numeric_cols: frozenset[str]


@dataclass(frozen=True)
class Scope:
    numbers: frozenset[str]
    tables: Mapping[str, TableShape]
    row_columns: frozenset[str] | None = None  # set only for table column formulas


def references(node: Node) -> set[str]:
    match node:
        case FieldRef(field=f) | CellRef(field=f):
            return {f}
        case Unary(operand=o):
            return references(o)
        case Binary(left=lhs, right=rhs):
            return references(lhs) | references(rhs)
        case Call(args=args):
            out: set[str] = set()
            for a in args:
                out |= references(a)
            return out
        case _:
            return set()


def validate(source: str, scope: Scope) -> Node:
    """Parse and check every reference; raise FormulaError with a precise message."""
    node = parse(source)

    def check(n: Node) -> None:
        match n:
            case FieldRef(field=f):
                if f not in scope.numbers:
                    msg = f"'{f}' is not a number field."
                    raise FormulaError(msg)
            case CellRef(field=f, row=r, col=c):
                shape = scope.tables.get(f)
                if shape is None:
                    msg = f"'{f}' is not a table field."
                    raise FormulaError(msg)
                if r != "*" and r not in shape.rows:
                    msg = f"Table '{f}' has no row '{r}'."
                    raise FormulaError(msg)
                if c not in shape.numeric_cols:
                    msg = f"Table '{f}' has no numeric column '{c}'."
                    raise FormulaError(msg)
            case RowRef(col=c):
                if scope.row_columns is None or c not in scope.row_columns:
                    msg = f"'${c}' can only refer to a numeric column of the same table."
                    raise FormulaError(msg)
            case Unary(operand=o):
                check(o)
            case Binary(left=lhs, right=rhs):
                check(lhs)
                check(rhs)
            case Call(name=name, args=args):
                arity = {"round": (1, 2), "pow": (2, 2), "abs": (1, 1), "sqrt": (1, 1)}
                arity |= {"ln": (1, 1), "log10": (1, 1), "exp": (1, 1)}
                lo, hi = arity.get(name, (1, 99))
                if not lo <= len(args) <= hi:
                    msg = f"{name}() takes {lo}-{hi} arguments."
                    raise FormulaError(msg)
                for a in args:
                    check(a)
            case Num():
                pass

    check(node)
    return node


# ---------------------------------------------------------------------------
# Evaluation (reference implementation; the browser has its own, tested against the same vectors)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class Env:
    numbers: Mapping[str, float]
    tables: Mapping[str, Mapping[str, Mapping[str, float]]]  # field -> row -> col -> value
    row: Mapping[str, float] | None = None


def _scalar(v: Value) -> float:
    if isinstance(v, list):
        msg = "A list of values was used where a single number is needed."
        raise FormulaError(msg)
    return v


def _flatten(values: Sequence[Value]) -> list[float]:
    out: list[float] = []
    for v in values:
        out.extend(v if isinstance(v, list) else [v])
    return out


def _stdev(xs: list[float]) -> float:
    if len(xs) < 2:
        msg = "Standard deviation needs at least two values."
        raise FormulaError(msg)
    m = sum(xs) / len(xs)
    return math.sqrt(sum((x - m) ** 2 for x in xs) / (len(xs) - 1))


def _need(xs: list[float], name: str) -> list[float]:
    if not xs:
        msg = f"{name}() needs at least one value."
        raise FormulaError(msg)
    return xs


AGGREGATES: dict[str, Callable[[list[float]], float]] = {
    "mean": lambda xs: sum(_need(xs, "mean")) / len(xs),
    "sum": sum,
    "min": lambda xs: min(_need(xs, "min")),
    "max": lambda xs: max(_need(xs, "max")),
    "count": lambda xs: float(len(xs)),
    "stdev": _stdev,
}


def evaluate(node: Node, env: Env) -> float:
    result = _eval(node, env)
    value = _scalar(result)
    if math.isnan(value) or math.isinf(value):
        msg = "The result is not a finite number."
        raise FormulaError(msg)
    return value


def _missing(what: str) -> FormulaError:
    return FormulaError(f"Enter {what} first.")


def _eval(node: Node, env: Env) -> Value:
    match node:
        case Num(value=v):
            return v
        case FieldRef(field=f):
            if f not in env.numbers:
                raise _missing(f"a value for {f}")
            return env.numbers[f]
        case CellRef(field=f, row=r, col=c):
            table = env.tables.get(f, {})
            if r == "*":
                col = [row[c] for row in table.values() if c in row]
                if not col:
                    raise _missing(f"values in column {c} of {f}")
                return col
            if r not in table or c not in table[r]:
                raise _missing(f"{f} row {r}, column {c}")
            return table[r][c]
        case RowRef(col=c):
            if env.row is None or c not in env.row:
                raise _missing(f"this row's {c}")
            return env.row[c]
        case Unary(operand=o):
            return -_scalar(_eval(o, env))
        case Binary(op=op, left=lhs, right=rhs):
            a, b = _scalar(_eval(lhs, env)), _scalar(_eval(rhs, env))
            if op == "+":
                return a + b
            if op == "-":
                return a - b
            if op == "*":
                return a * b
            if op == "/":
                if b == 0:
                    msg = "Division by zero."
                    raise FormulaError(msg)
                return a / b
            try:
                return math.pow(a, b)
            except (OverflowError, ValueError) as exc:
                msg = "The power cannot be computed."
                raise FormulaError(msg) from exc
        case Call(name=name, args=args):
            values = [_eval(a, env) for a in args]
            if name in AGGREGATES:
                return AGGREGATES[name](_flatten(values))
            x = _scalar(values[0])
            match name:
                case "abs":
                    return abs(x)
                case "sqrt":
                    if x < 0:
                        msg = "Square root of a negative number."
                        raise FormulaError(msg)
                    return math.sqrt(x)
                case "ln" | "log10":
                    if x <= 0:
                        msg = "Logarithm of a non-positive number."
                        raise FormulaError(msg)
                    return math.log(x) if name == "ln" else math.log10(x)
                case "exp":
                    return math.exp(x)
                case "pow":
                    return math.pow(x, _scalar(values[1]))
                case "round":
                    digits = int(_scalar(values[1])) if len(values) > 1 else 0
                    return _round_half_away(x, digits)
                case _:
                    msg = f"Unknown function '{name}'."
                    raise FormulaError(msg)
        case _:
            msg = "Invalid formula."
            raise FormulaError(msg)


def _round_half_away(x: float, digits: int) -> float:
    factor = 10.0**digits
    return math.copysign(math.floor(abs(x) * factor + 0.5) / factor, x)
