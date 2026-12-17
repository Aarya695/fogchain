"""Minimal CP-SAT runtime proof; this is not the FogChain logistics optimizer."""

from typing import Any

from fogchain.api.lambda_handler import handler as _api_handler
from ortools.sat.python import cp_model

ITEMS = (
    {"id": "A", "weight": 4, "value": 9},
    {"id": "B", "weight": 3, "value": 6},
    {"id": "C", "weight": 2, "value": 5},
)
CAPACITY = 7


def solve_knapsack() -> dict[str, Any]:
    model = cp_model.CpModel()
    chosen = [model.new_bool_var(item["id"]) for item in ITEMS]

    model.add(
        sum(item["weight"] * variable for item, variable in zip(ITEMS, chosen))
        <= CAPACITY
    )
    model.maximize(
        sum(item["value"] * variable for item, variable in zip(ITEMS, chosen))
    )

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = 5.0
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = 0
    status = solver.solve(model)
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        raise RuntimeError(
            f"CP-SAT returned no feasible solution: {solver.status_name(status)}"
        )

    selected_items = [
        item["id"]
        for item, variable in zip(ITEMS, chosen)
        if solver.boolean_value(variable)
    ]
    return {
        "solver_status": solver.status_name(status),
        "selected_items": selected_items,
        "total_weight": sum(
            item["weight"] for item in ITEMS if item["id"] in selected_items
        ),
        "total_value": int(round(solver.objective_value)),
        "capacity": CAPACITY,
    }


def handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    """AWS Lambda entry point for the synchronous HTTP API."""
    return _api_handler(event, context)
