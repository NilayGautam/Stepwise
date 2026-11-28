"""The formula language, checked against the vectors shared with the web app."""

from __future__ import annotations

import json
from typing import Any

import pytest

from stepwise_engine import formula
from stepwise_engine.formula import Env, FormulaError, Scope, TableShape

from .conftest import SCHEMA_DIR

VECTORS: dict[str, Any] = json.loads((SCHEMA_DIR / "formula-vectors.json").read_text())
ENV = Env(numbers=VECTORS["env"]["numbers"], tables=VECTORS["env"]["tables"])


@pytest.mark.parametrize("case", VECTORS["cases"], ids=[c["formula"] for c in VECTORS["cases"]])
def test_vectors(case: dict[str, Any]) -> None:
    env = Env(numbers=ENV.numbers, tables=ENV.tables, row=case.get("row"))
    if "error" in case:
        with pytest.raises(FormulaError) as exc:
            formula.evaluate(formula.parse(case["formula"]), env)
        assert str(exc.value) == case["error"]
    else:
        assert formula.evaluate(formula.parse(case["formula"]), env) == pytest.approx(
            case["result"], rel=1e-12, abs=1e-12
        )


SCOPE = Scope(
    numbers=frozenset({"s1_mass", "s1_molar_mass"}),
    tables={
        "s2_data": TableShape(
            rows=frozenset({"trial_1", "trial_2"}), numeric_cols=frozenset({"volume"})
        )
    },
)


@pytest.mark.parametrize(
    ("source", "message"),
    [
        ("s1_nope * 2", "'s1_nope' is not a number field."),
        ("s2_data[trial_9][volume]", "Table 's2_data' has no row 'trial_9'."),
        ("mean(s2_data[*][mass])", "Table 's2_data' has no numeric column 'mass'."),
        ("s1_mass[a][b]", "'s1_mass' is not a table field."),
        ("$volume * 2", "'$volume' can only refer to a numeric column of the same table."),
        ("round(1, 2, 3)", "round() takes 1-2 arguments."),
        ("pow(2)", "pow() takes 2-2 arguments."),
    ],
)
def test_validate_rejects(source: str, message: str) -> None:
    with pytest.raises(FormulaError) as exc:
        formula.validate(source, SCOPE)
    assert str(exc.value) == message


def test_validate_accepts_and_reports_references() -> None:
    node = formula.validate("mean(s2_data[*][volume]) / s1_mass", SCOPE)
    assert formula.references(node) == {"s2_data", "s1_mass"}


def test_limits() -> None:
    with pytest.raises(FormulaError, match="too long"):
        formula.parse("1+" * 300 + "1")
    with pytest.raises(FormulaError, match="nested too deeply"):
        formula.parse("(" * 60 + "1" + ")" * 60)
