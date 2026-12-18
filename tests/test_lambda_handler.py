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


def test_lambda_handler_routes_health_request(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("FOGCHAIN_DB_PATH", str(tmp_path / "lambda.sqlite3"))
    response = handler(
        {
            "version": "2.0",
            "rawPath": "/health",
            "requestContext": {"http": {"method": "GET", "path": "/health"}},
        },
        None,
    )

    assert response["statusCode"] == 200
    assert '"status":"ok"' in response["body"]
