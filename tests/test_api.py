import json
from concurrent.futures import ThreadPoolExecutor

from fogchain.api.errors import SessionExpired
from fogchain.api.lambda_handler import handle_api_event
from fogchain.api.sqlite_repository import SQLiteSessionRepository
from fogchain.domain.models import DecisionSensitivity
from fogchain.engine.decision import (
    compute_budget_sensitivity,
    compute_delay_sensitivity,
)
from fogchain.scenarios.canonical import canonical_scenario
from fogchain.weather.open_meteo import OpenMeteoAdapter


def event(method: str, path: str, body: dict | None = None, query: dict | None = None) -> dict:
    return {
        "version": "2.0",
        "rawPath": path,
        "requestContext": {"http": {"method": method, "path": path}, "requestId": "test-request"},
        "queryStringParameters": query or {},
        "body": None if body is None else json.dumps(body),
        "isBase64Encoded": False,
    }


def body(response: dict) -> dict:
    return json.loads(response["body"])


def create_session(repository: SQLiteSessionRepository) -> dict:
    response = handle_api_event(
        event("POST", "/sessions", {"scenario_id": "CANONICAL-30", "seed": 0}),
        repository=repository,
    )
    assert response["statusCode"] == 201
    return body(response)


def solve_session(repository: SQLiteSessionRepository, session_id: str) -> dict:
    response = handle_api_event(
        event(
            "POST",
            f"/sessions/{session_id}/solve",
            {
                "request_id": "solve-001",
                "expected_state_version": 1,
                "expected_approval_revision": 0,
                "max_solve_time_seconds": 1,
            },
        ),
        repository=repository,
    )
    assert response["statusCode"] == 200
    return body(response)


def test_health_and_seeded_scenario_catalog(tmp_path) -> None:
    repository = SQLiteSessionRepository(tmp_path / "api.sqlite3")

    health = handle_api_event(event("GET", "/health"), repository=repository)
    scenarios = handle_api_event(event("GET", "/scenarios"), repository=repository)

    assert health["statusCode"] == 200
    assert body(health)["status"] == "ok"
    assert body(scenarios)["scenarios"][0]["provenance"]["kind"] == "synthetic"
    assert body(scenarios)["scenarios"][0]["shipment_count"] == 30


def test_session_solve_is_verified_and_idempotent(tmp_path) -> None:
    repository = SQLiteSessionRepository(tmp_path / "api.sqlite3")
    session = create_session(repository)
    session_id = session["session_id"]

    first = solve_session(repository, session_id)
    repeated = solve_session(repository, session_id)

    assert first["plan"]["checked"] is True
    assert first["plan"]["metrics"]["on_time_count"] == 25
    assert repeated["plan"]["plan_id"] == first["plan"]["plan_id"]
    assert repeated["deduplicated"] is True


def test_duplicate_request_id_with_changed_payload_is_conflict(tmp_path) -> None:
    repository = SQLiteSessionRepository(tmp_path / "api.sqlite3")
    session_id = create_session(repository)["session_id"]
    solve_session(repository, session_id)

    response = handle_api_event(
        event(
            "POST",
            f"/sessions/{session_id}/solve",
            {
                "request_id": "solve-001",
                "expected_state_version": 1,
                "expected_approval_revision": 0,
                "budget_rupees": 0,
                "max_solve_time_seconds": 1,
            },
        ),
        repository=repository,
    )

    assert response["statusCode"] == 409
    assert body(response)["error"]["code"] == "idempotency_conflict"


def test_approval_is_conditional_and_rejects_duplicate_revision(tmp_path) -> None:
    repository = SQLiteSessionRepository(tmp_path / "api.sqlite3")
    session_id = create_session(repository)["session_id"]
    solved = solve_session(repository, session_id)
    plan_id = solved["plan"]["plan_id"]
    approval_request = {
        "request_id": "approve-001",
        "plan_id": plan_id,
        "expected_state_version": 1,
        "expected_approval_revision": 0,
    }

    first = handle_api_event(
        event("POST", f"/sessions/{session_id}/approve", approval_request),
        repository=repository,
    )
    repeated = handle_api_event(
        event("POST", f"/sessions/{session_id}/approve", approval_request),
        repository=repository,
    )
    competing = handle_api_event(
        event(
            "POST",
            f"/sessions/{session_id}/approve",
            {**approval_request, "request_id": "approve-002"},
        ),
        repository=repository,
    )

    assert first["statusCode"] == 200
    assert body(first)["approved"] is True
    assert body(repeated)["approval_revision"] == 1
    assert competing["statusCode"] == 409


def test_concurrent_approvals_only_commit_one_revision(tmp_path) -> None:
    repository = SQLiteSessionRepository(tmp_path / "api.sqlite3")
    session_id = create_session(repository)["session_id"]
    plan_id = solve_session(repository, session_id)["plan"]["plan_id"]

    def approve(request_id: str) -> dict:
        return handle_api_event(
            event(
                "POST",
                f"/sessions/{session_id}/approve",
                {
                    "request_id": request_id,
                    "plan_id": plan_id,
                    "expected_state_version": 1,
                    "expected_approval_revision": 0,
                },
            ),
            repository=repository,
        )

    with ThreadPoolExecutor(max_workers=2) as executor:
        responses = tuple(executor.map(approve, ("approval-a", "approval-b")))

    assert sorted(response["statusCode"] for response in responses) == [200, 409]
    assert repository.get_session(session_id).approved_revision == 1


def test_solve_rejects_stale_scenario_version_and_invalid_json(tmp_path) -> None:
    repository = SQLiteSessionRepository(tmp_path / "api.sqlite3")
    session_id = create_session(repository)["session_id"]
    stale = handle_api_event(
        event(
            "POST",
            f"/sessions/{session_id}/solve",
            {
                "request_id": "stale-solve",
                "expected_state_version": 99,
                "expected_approval_revision": 0,
            },
        ),
        repository=repository,
    )
    malformed = handle_api_event(
        {**event("POST", "/sessions", None), "body": "{"},
        repository=repository,
    )

    assert stale["statusCode"] == 409
    assert malformed["statusCode"] == 400


def test_comparison_returns_all_three_dispatch_options(tmp_path) -> None:
    repository = SQLiteSessionRepository(tmp_path / "api.sqlite3")
    session_id = create_session(repository)["session_id"]

    response = handle_api_event(
        event(
            "POST",
            f"/sessions/{session_id}/compare",
            {"expected_state_version": 1, "max_solve_time_seconds": 1},
        ),
        repository=repository,
    )
    assert response["statusCode"] == 200
    alternatives = body(response)["comparison"]["alternatives"]
    assert {item["kind"] for item in alternatives} >= {"leave", "hold", "spare"}
    assert all(item["plan"]["checked"] for item in alternatives if item["available"])


def test_changed_inputs_advance_version_and_make_prior_plan_stale(tmp_path) -> None:
    repository = SQLiteSessionRepository(tmp_path / "api.sqlite3")
    session_id = create_session(repository)["session_id"]
    first_plan = solve_session(repository, session_id)["plan"]

    changed = handle_api_event(
        event(
            "POST",
            f"/sessions/{session_id}/solve",
            {
                "request_id": "solve-new-delay",
                "expected_state_version": 1,
                "expected_approval_revision": 0,
                "estimated_delay_minutes": 150,
                "max_solve_time_seconds": 1,
            },
        ),
        repository=repository,
    )
    prior_detail = handle_api_event(
        event("GET", f"/sessions/{session_id}/plans/{first_plan['plan_id']}"),
        repository=repository,
    )

    assert changed["statusCode"] == 200
    assert body(changed)["state_version"] == 2
    assert body(prior_detail)["is_current"] is False


def test_repository_rejects_expired_sessions(tmp_path) -> None:
    from datetime import datetime, timedelta, timezone

    repository = SQLiteSessionRepository(tmp_path / "api.sqlite3")
    repository.create_session(
        "expired-session",
        canonical_scenario(),
        expires_at=datetime.now(timezone.utc) - timedelta(seconds=1),
    )

    try:
        repository.get_session("expired-session")
    except SessionExpired:
        pass
    else:
        raise AssertionError("expired session was returned")


def test_sensitivity_results_are_versioned_and_retrievable(tmp_path) -> None:
    repository = SQLiteSessionRepository(tmp_path / "api.sqlite3")
    session_id = create_session(repository)["session_id"]
    scenario = repository.get_session(session_id).scenario
    sensitivity = DecisionSensitivity(
        scenario_id=scenario.scenario_id,
        scenario_version=scenario.state_version,
        delay=compute_delay_sensitivity(
            scenario,
            estimated_delays_minutes=(120,),
            max_time_per_solve_seconds=1,
        ),
        budget=compute_budget_sensitivity(
            scenario,
            budgets_rupees=(0,),
            max_time_per_solve_seconds=1,
        ),
    )
    repository.save_sensitivity(session_id, sensitivity)

    response = handle_api_event(
        event("GET", f"/sessions/{session_id}/sensitivity"),
        repository=repository,
    )

    assert response["statusCode"] == 200
    payload = body(response)["sensitivity"]
    assert payload["scenario_version"] == 1
    assert len(payload["delay"]["points"]) == 1
    assert len(payload["budget"]["points"]) == 1


def test_weather_endpoint_returns_forecast_provenance_and_explicit_failure() -> None:
    payload = {
        "latitude": 28.5,
        "longitude": 77.1,
        "utc_offset_seconds": 0,
        "current_units": {
            "visibility": "m",
            "weather_code": "wmo code",
            "temperature_2m": "°C",
            "relative_humidity_2m": "%",
        },
        "current": {
            "time": "2026-12-17T11:15",
            "visibility": 7_000,
            "weather_code": 2,
            "temperature_2m": 17,
            "relative_humidity_2m": 60,
        },
    }
    request = event(
        "GET",
        "/weather/current",
        query={
            "latitude": "28.5",
            "longitude": "77.1",
            "location_label": "fictional hub area",
        },
    )
    live = handle_api_event(
        request,
        weather_adapter=OpenMeteoAdapter(fetcher=lambda url, timeout: payload),
    )

    def offline(url: str, timeout: float) -> dict:
        raise TimeoutError("offline test")

    failed = handle_api_event(
        request,
        weather_adapter=OpenMeteoAdapter(fetcher=offline),
    )
    assert live["statusCode"] == 200
    assert body(live)["weather"]["provenance"]["kind"] == "forecast"
    assert failed["statusCode"] == 502
    assert body(failed)["error"]["code"] == "weather_unavailable"
