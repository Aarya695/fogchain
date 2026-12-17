from lambda_handler import handler, solve_knapsack


def test_knapsack_returns_unique_mathematical_optimum() -> None:
    result = solve_knapsack()

    assert result == {
        "solver_status": "OPTIMAL",
        "selected_items": ["A", "B"],
        "total_weight": 7,
        "total_value": 15,
        "capacity": 7,
    }


def test_lambda_handler_returns_solver_result() -> None:
    assert handler({}, None) == solve_knapsack()
