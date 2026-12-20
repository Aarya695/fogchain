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


def event(
    method: str,
    path: str,
    body: dict | None = None,
    query: dict | None = None,
    subject: str | None = "test-user",
) -> dict:
    request_context = {
        "http": {"method": method, "path": path},
        "requestId": "test-request",
    }
    if subject is not None:
        request_context["authorizer"] = {"jwt": {"claims": {"sub": subject}}}
    return {
        "version": "2.0",
        "rawPath": path,
        "requestContext": request_context,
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
    assert first["approval_eligible"] is True
    assert repeated["approval_eligible"] is True


def test_jwt_subject_is_required_and_session_routes_are_owner_isolated(
    tmp_path,
    monkeypatch,
) -> None:
    monkeypatch.setenv("FOGCHAIN_AUTH_MODE", "jwt")
    repository = SQLiteSessionRepository(tmp_path / "api.sqlite3")
    no_subject = handle_api_event(
        event("POST", "/sessions", {"scenario_id": "CANONICAL-30"}, subject=None),
        repository=repository,
    )
    assert no_subject["statusCode"] == 401

    created = handle_api_event(
        event("POST", "/sessions", {"scenario_id": "CANONICAL-30"}, subject="alice"),
        repository=repository,
    )
    session_id = body(created)["session_id"]
    missing_subject_read = handle_api_event(
        event("GET", f"/sessions/{session_id}", subject=None),
        repository=repository,
    )
    assert missing_subject_read["statusCode"] == 401
    solved = handle_api_event(
        event(
            "POST",
            f"/sessions/{session_id}/solve",
            {
                "request_id": "alice-solve",
                "expected_state_version": 1,
                "expected_approval_revision": 0,
                "max_solve_time_seconds": 1,
            },
            subject="alice",
        ),
        repository=repository,
    )
    plan_id = body(solved)["plan"]["plan_id"]

    def forbidden_sensitivity_read(unused_session_id: str):
        raise AssertionError("ownership must be checked before sensitivity is read")

    monkeypatch.setattr(repository, "get_sensitivity", forbidden_sensitivity_read)
    bob_requests = (
        event("GET", f"/sessions/{session_id}", subject="bob"),
        event(
            "POST",
            f"/sessions/{session_id}/solve",
            {
                "request_id": "bob-solve",
                "expected_state_version": 1,
                "expected_approval_revision": 0,
            },
            subject="bob",
        ),
        event(
            "POST",
            f"/sessions/{session_id}/compare",
            {"expected_state_version": 1},
            subject="bob",
        ),
        event(
            "GET",
            f"/sessions/{session_id}/plans/{plan_id}",
            subject="bob",
        ),
        event(
            "POST",
            f"/sessions/{session_id}/approve",
            {
                "request_id": "bob-approve",
                "plan_id": plan_id,
                "expected_state_version": 1,
                "expected_approval_revision": 0,
            },
            subject="bob",
        ),
        event("GET", f"/sessions/{session_id}/sensitivity", subject="bob"),
    )

    for request in bob_requests:
        response = handle_api_event(request, repository=repository)
        assert response["statusCode"] == 404
        assert body(response)["error"]["code"] == "not_found"

    record = repository.get_session(session_id)
    assert record.owner_sub == "alice"
    assert record.state_version == 1
    assert record.approved_revision == 0


def test_local_auth_mode_is_explicit_and_uses_local_owner(tmp_path, monkeypatch) -> None:
    monkeypatch.setenv("FOGCHAIN_AUTH_MODE", "local")
    repository = SQLiteSessionRepository(tmp_path / "api.sqlite3")
    created = handle_api_event(
        event("POST", "/sessions", {"scenario_id": "CANONICAL-30"}, subject=None),
        repository=repository,
    )
    session_id = body(created)["session_id"]

    assert created["statusCode"] == 201
    assert repository.get_session(session_id).owner_sub == "local"
    assert (
        handle_api_event(
            event("GET", f"/sessions/{session_id}", subject=None),
            repository=repository,
        )["statusCode"]
        == 200
    )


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
            {"expected_state_version": 1, "max_solve_time_seconds": 2},
        ),
        repository=repository,
    )
    assert response["statusCode"] in {200, 206}
    alternatives = body(response)["comparison"]["alternatives"]
    assert {item["kind"] for item in alternatives} >= {"leave", "hold", "spare"}
    assert all(
        item["plan"]["checked"]
        for item in alternatives
        if item["available"] is True
    )


def test_zero_budget_marks_hold_and_spare_unavailable_with_reasons() -> None:
    from fogchain.engine.decision import compare_alternatives, scenario_with_inputs

    scenario = scenario_with_inputs(canonical_scenario(), budget_rupees=0)
    comparison = compare_alternatives(scenario, max_time_seconds=2)
    alternatives = {item.kind.value: item for item in comparison.alternatives}

    assert alternatives["leave"].available is True
    assert "leave" in {action.value for action in alternatives["leave"].executed_actions}
    for kind in ("hold", "spare"):
        alternative = alternatives[kind]
        assert alternative.available is False
        assert alternative.plan is None
        assert "exceeding" in alternative.unavailable_reason


def test_selected_hold_alternative_is_recomputed_checked_and_persisted(tmp_path) -> None:
    repository = SQLiteSessionRepository(tmp_path / "api.sqlite3")
    session_id = create_session(repository)["session_id"]
    response = handle_api_event(
        event(
            "POST",
            f"/sessions/{session_id}/solve",
            {
                "request_id": "selected-hold",
                "selected_alternative_kind": "hold",
                "expected_state_version": 1,
                "expected_approval_revision": 0,
                "max_solve_time_seconds": 2,
            },
        ),
        repository=repository,
    )
    result = body(response)
    plan = result["plan"]
    actions = {
        departure.action.value
        for departure in repository.get_session(session_id).scenario.departures
        if departure.departure_id in plan["selected_departure_ids"]
    }

    assert response["statusCode"] == 200
    assert result["selected_alternative_kind"] == "hold"
    assert "hold" in actions
    assert plan["checked"] is True
    assert result["approval_eligible"] is True
    approved = handle_api_event(
        event(
            "POST",
            f"/sessions/{session_id}/approve",
            {
                "request_id": "approve-selected-hold",
                "plan_id": plan["plan_id"],
                "expected_state_version": 1,
                "expected_approval_revision": 0,
            },
        ),
        repository=repository,
    )
    assert approved["statusCode"] == 200
    assert body(approved)["approved"] is True


def test_selected_strategy_timeout_returns_gateway_timeout(tmp_path, monkeypatch) -> None:
    from fogchain.engine.baselines import StrategyTimeoutError

    def timeout(*args, **kwargs):
        raise StrategyTimeoutError("timeout in test")

    monkeypatch.setattr("fogchain.api.lambda_handler.solve_selected_alternative", timeout)
    repository = SQLiteSessionRepository(tmp_path / "api.sqlite3")
    session_id = create_session(repository)["session_id"]

    response = handle_api_event(
        event(
            "POST",
            f"/sessions/{session_id}/solve",
            {
                "request_id": "timed-out-solve",
                "expected_state_version": 1,
                "expected_approval_revision": 0,
            },
        ),
        repository=repository,
    )

    assert response["statusCode"] == 504
    assert body(response)["error"]["code"] == "solver_timeout"


def test_stale_competing_plan_and_deduplicated_solve_report_same_eligibility(tmp_path) -> None:
    repository = SQLiteSessionRepository(tmp_path / "api.sqlite3")
    session_id = create_session(repository)["session_id"]

    def solve(request_id: str) -> dict:
        return handle_api_event(
            event(
                "POST",
                f"/sessions/{session_id}/solve",
                {
                    "request_id": request_id,
                    "expected_state_version": 1,
                    "expected_approval_revision": 0,
                    "max_solve_time_seconds": 1,
                },
            ),
            repository=repository,
        )

    first = body(solve("first-plan"))
    competing = body(solve("competing-plan"))
    approved = handle_api_event(
        event(
            "POST",
            f"/sessions/{session_id}/approve",
            {
                "request_id": "approve-first",
                "plan_id": first["plan"]["plan_id"],
                "expected_state_version": 1,
                "expected_approval_revision": 0,
            },
        ),
        repository=repository,
    )
    detail = handle_api_event(
        event(
            "GET",
            f"/sessions/{session_id}/plans/{competing['plan']['plan_id']}",
        ),
        repository=repository,
    )
    retried = body(solve("competing-plan"))
    detail_payload = body(detail)

    assert approved["statusCode"] == 200
    assert detail_payload["is_current"] is True
    assert detail_payload["is_approved"] is False
    assert detail_payload["stale"] is True
    assert detail_payload["approval_eligible"] is False
    assert retried["deduplicated"] is True
    assert retried["is_current"] == detail_payload["is_current"]
    assert retried["is_approved"] == detail_payload["is_approved"]
    assert retried["stale"] == detail_payload["stale"]
    assert retried["approval_eligible"] == detail_payload["approval_eligible"]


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
        "local",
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
    assert payload["budget"]["points"][0]["solver_status"] == "OPTIMAL"
    assert body(
        handle_api_event(
            event("GET", f"/sessions/{session_id}/sensitivity"),
            repository=repository,
        )
    )["available"] is True


def test_missing_sensitivity_has_explicit_unavailable_shape(tmp_path) -> None:
    repository = SQLiteSessionRepository(tmp_path / "api.sqlite3")
    session_id = create_session(repository)["session_id"]

    response = handle_api_event(
        event("GET", f"/sessions/{session_id}/sensitivity"),
        repository=repository,
    )

    assert response["statusCode"] == 200
    assert body(response) == {
        "available": False,
        "is_current": False,
        "sensitivity": None,
    }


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


def test_preview_and_approval_receipts_across_versions(tmp_path):
    repository = SQLiteSessionRepository(tmp_path / "audit.sqlite3")
    session_id = create_session(repository)["session_id"]
    root = f"/sessions/{session_id}"

    def call(path="", **payload):
        response = handle_api_event(
            event("POST" if payload else "GET", root + path, payload or None),
            repository=repository,
        )
        assert response["statusCode"] in (200, 206)
        return body(response)

    preview = call("/compare", expected_state_version=1, estimated_delay_minutes=60)
    assert preview["base_state_version"] == call()["state_version"] == 1
    assert preview["base_approval_revision"] == 0
    assert preview["comparison"]["scenario_version"] == 2
    assert preview["comparison"]["recommended_alternative_kind"] == "cp_sat"
    receipts = []
    for index, delay in enumerate((60, 120)):
        saved = call("/solve", expected_state_version=index + 1,
                     expected_approval_revision=index, estimated_delay_minutes=delay,
                     request_id=f"solve-{index}")
        plan_id = saved["plan"]["plan_id"]
        assert call()["draft_plan_id"] == plan_id
        approval = dict(request_id=f"approve-{index}", plan_id=plan_id,
                        expected_state_version=index + 2, expected_approval_revision=index)
        receipts.append(approval)
        assert call("/approve", **approval)["approval_revision"] == index + 1
        assert call()["draft_plan_id"] is None
    replay = call("/approve", **receipts[0])
    assert replay["deduplicated"] and replay["approval_revision"] == 1
    assert replay["state_version"] == 2
    assert replay["current_state_version"] == 3
    assert replay["current_approval_revision"] == 2
    assert replay["current_approved_plan_id"] == call()["approved_plan_id"] == receipts[1]["plan_id"]


def test_restricted_solver_timeout_is_not_infeasibility(tmp_path):
    repository = SQLiteSessionRepository(tmp_path / "timeouts.sqlite3")
    sid = create_session(repository)["session_id"]
    for kind in ("hold", "leave", "spare"):
        response = handle_api_event(event("POST", f"/sessions/{sid}/solve", {
            "request_id": kind, "expected_state_version": 1,
            "expected_approval_revision": 0, "selected_alternative_kind": kind,
            "max_solve_time_seconds": 0.000001,
        }), repository=repository)
        assert response["statusCode"] == 504
        assert body(response)["error"]["code"] == "solver_timeout"


def test_weather_rejects_missing_coordinate_before_fetch():
    response = handle_api_event(
        event("GET", "/weather/current", query={
            "latitude": " ", "longitude": "0", "location_label": "Test",
        }),
        repository=object(),
    )
    assert response["statusCode"] == 400


def test_pilot_requires_operator_access_token_even_for_health(monkeypatch, tmp_path):
    monkeypatch.setenv("FOGCHAIN_AUTH_MODE", "jwt")
    monkeypatch.setenv("FOGCHAIN_OPERATOR_SCOPE", "fogchain/operator")
    repo = SQLiteSessionRepository(tmp_path / "pilot.db")
    req = event("GET", "/health")
    claims = req["requestContext"]["authorizer"]["jwt"]["claims"]
    for use, scope, status in [
        ("id", "fogchain/operator", 403),
        ("access", "fogchain/operator-extra", 403),
        ("access", "openid fogchain/operator", 200),
    ]:
        claims.update(token_use=use, scope=scope)
        assert handle_api_event(req, repository=repo)["statusCode"] == status
    del claims["sub"]
    assert handle_api_event(req, repository=repo)["statusCode"] == 401
