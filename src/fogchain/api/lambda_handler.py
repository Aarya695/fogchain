from __future__ import annotations

import base64
import hashlib
import json
import logging
import os
import re
import sqlite3
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, TypeVar

from botocore.exceptions import ClientError
from pydantic import BaseModel, ValidationError

from fogchain.api.errors import ApiError, RepositoryConflict, RepositoryNotFound
from fogchain.api.repository import SessionRepository
from fogchain.api.schemas import (
    ApprovalResponse,
    ApproveRequest,
    ComparisonResponse,
    CompareRequest,
    CreateSessionResponse,
    CreateSessionRequest,
    PlanDetailResponse,
    ScenarioCatalogResponse,
    SensitivityResponse,
    SessionDetailResponse,
    SolveResponse,
    SolveRequest,
    WeatherResponse,
    WeatherQuery,
)
from fogchain.api.sqlite_repository import SQLiteSessionRepository
from fogchain.api.repository import SessionRecord
from fogchain.domain.models import AlternativeKind, RecoveryPlan
from fogchain.engine.baselines import StrategyTimeoutError
from fogchain.engine.checker import FeasibilityError, assert_plan_feasible
from fogchain.engine.decision import (
    compare_alternatives,
    scenario_with_inputs,
    solve_selected_alternative,
)
from fogchain.engine.optimizer import NoFeasiblePlanError, SolverTimeoutError
from fogchain.scenarios.canonical import canonical_scenario
from fogchain.scenarios.generator import generate_seeded_scenario
from fogchain.weather.open_meteo import (
    FileJsonCache,
    OpenMeteoAdapter,
    WeatherProviderError,
)

LOGGER = logging.getLogger(__name__)
MAX_BODY_BYTES = 64 * 1024
ResponseModel = TypeVar("ResponseModel", bound=BaseModel)


def handle_api_event(
    event: dict[str, Any],
    context: Any = None,
    repository: SessionRepository | None = None,
    weather_adapter: OpenMeteoAdapter | None = None,
) -> dict[str, Any]:
    del context
    try:
        store = repository or _default_repository()
        method, path, query, payload = _parse_event(event)
        LOGGER.info(
            "api_request method=%s request_id=%s",
            method,
            event.get("requestContext", {}).get("requestId", "local"),
        )
        if os.environ.get("FOGCHAIN_OPERATOR_SCOPE"):
            _principal_sub(event)
            claims = event["requestContext"]["authorizer"]["jwt"]["claims"]
            if claims.get("token_use") != "access" or os.environ["FOGCHAIN_OPERATOR_SCOPE"] not in str(
                claims.get("scope", "")
            ).split():
                raise ApiError(403, "forbidden", "operator access token required")
        if method == "GET" and path == "/health":
            return _json_response(
                200,
                {"status": "ok", "service": "fogchain-api", "api_version": "1"},
            )
        if method == "GET" and path == "/scenarios":
            response = _validated_output(
                ScenarioCatalogResponse,
                {"scenarios": _scenario_catalog()},
            )
            return _json_response(200, response.model_dump(mode="json"))
        if method == "POST" and path == "/sessions":
            return _create_session(payload, store, _principal_sub(event))
        if method == "GET" and path == "/weather/current":
            return _get_weather(query, weather_adapter)

        match = re.fullmatch(r"/sessions/([A-Za-z0-9][A-Za-z0-9_.:-]*)", path)
        if match and method == "GET":
            return _get_session(match.group(1), store, _principal_sub(event))
        match = re.fullmatch(
            r"/sessions/([A-Za-z0-9][A-Za-z0-9_.:-]*)/solve", path
        )
        if match and method == "POST":
            return _solve(match.group(1), payload, store, _principal_sub(event))
        match = re.fullmatch(
            r"/sessions/([A-Za-z0-9][A-Za-z0-9_.:-]*)/compare", path
        )
        if match and method == "POST":
            return _compare(match.group(1), payload, store, _principal_sub(event))
        match = re.fullmatch(
            r"/sessions/([A-Za-z0-9][A-Za-z0-9_.:-]*)/approve", path
        )
        if match and method == "POST":
            return _approve(match.group(1), payload, store, _principal_sub(event))
        match = re.fullmatch(
            r"/sessions/([A-Za-z0-9][A-Za-z0-9_.:-]*)/plans/([A-Za-z0-9][A-Za-z0-9_.:-]*)",
            path,
        )
        if match and method == "GET":
            return _get_plan(match.group(1), match.group(2), store, _principal_sub(event))
        match = re.fullmatch(
            r"/sessions/([A-Za-z0-9][A-Za-z0-9_.:-]*)/sensitivity", path
        )
        if match and method == "GET":
            return _get_sensitivity(match.group(1), store, _principal_sub(event))
        raise ApiError(404, "route_not_found", "API route was not found")
    except ApiError as error:
        return _json_response(
            error.status_code,
            {"error": {"code": error.code, "message": error.message}},
        )
    except ValidationError as error:
        return _json_response(
            400,
            {
                "error": {
                    "code": "validation_error",
                    "message": "request validation failed",
                    "details": error.errors(include_url=False),
                }
            },
        )
    except WeatherProviderError as error:
        return _json_response(
            502,
            {"error": {"code": "weather_unavailable", "message": str(error)}},
        )
    except (ClientError, sqlite3.Error) as error:
        LOGGER.exception("persistence request failed")
        return _json_response(
            503,
            {
                "error": {
                    "code": "storage_unavailable",
                    "message": "session persistence is temporarily unavailable",
                }
            },
        )
    except (ValueError, json.JSONDecodeError) as error:
        return _json_response(
            400,
            {"error": {"code": "invalid_request", "message": str(error)}},
        )


def handler(event: dict[str, Any], context: Any) -> dict[str, Any]:
    """AWS Lambda entry point for API Gateway HTTP API payload format 2.0."""
    return handle_api_event(event, context)


def _create_session(
    payload: dict[str, Any],
    repository: SessionRepository,
    owner_sub: str,
) -> dict[str, Any]:
    request = CreateSessionRequest.model_validate(payload)
    if request.scenario_id == "CANONICAL-30":
        scenario = canonical_scenario(seed=request.seed)
    else:
        scenario = generate_seeded_scenario(seed=request.seed, shipment_count=100)
    session_id = f"SESSION-{uuid.uuid4().hex}"
    record = repository.create_session(
        session_id,
        owner_sub,
        scenario,
        expires_at=datetime.now(timezone.utc)
        + timedelta(hours=int(os.environ.get("FOGCHAIN_SESSION_TTL_HOURS", "8"))),
    )
    response = _validated_output(
        CreateSessionResponse,
        {
            "session_id": record.session_id,
            "scenario_id": record.scenario.scenario_id,
            "state_version": record.state_version,
            "approved_revision": record.approved_revision,
            "shipment_count": len(record.scenario.shipments),
            "provenance": record.scenario.provenance.model_dump(mode="json"),
            "expires_at": record.expires_at.isoformat(),
        },
    )
    return _json_response(201, response.model_dump(mode="json"))


def _get_session(
    session_id: str,
    repository: SessionRepository,
    owner_sub: str,
) -> dict[str, Any]:
    record = _get_owned_session(session_id, repository, owner_sub)
    response = _validated_output(
        SessionDetailResponse,
        {
            "session_id": record.session_id,
            "state_version": record.state_version,
            "approved_plan_id": record.approved_plan_id,
            "draft_plan_id": record.draft_plan_id,
            "approved_revision": record.approved_revision,
            "expires_at": record.expires_at.isoformat(),
            "scenario": record.scenario,
        },
    )
    return _json_response(200, response.model_dump(mode="json"))


def _solve(
    session_id: str,
    payload: dict[str, Any],
    repository: SessionRepository,
    owner_sub: str,
) -> dict[str, Any]:
    request = SolveRequest.model_validate(payload)
    payload_hash = _payload_hash(request.model_dump(mode="json"))
    record = _get_owned_session(session_id, repository, owner_sub)
    prior = repository.get_solve_request(session_id, request.request_id, payload_hash)
    if prior is not None:
        return _json_response(
            200,
            _validated_output(
                SolveResponse,
                _solve_response(
                    prior,
                    record,
                    True,
                    request.selected_alternative_kind,
                ),
            ).model_dump(mode="json"),
        )
    _check_expected_versions(
        record.state_version,
        record.approved_revision,
        request.expected_state_version,
        request.expected_approval_revision,
    )
    scenario = scenario_with_inputs(
        record.scenario,
        estimated_delay_minutes=request.estimated_delay_minutes,
        budget_rupees=request.budget_rupees,
        policy=request.policy,
    )
    try:
        calculated = solve_selected_alternative(
            scenario,
            request.selected_alternative_kind,
            max_time_seconds=request.max_solve_time_seconds,
        )
    except (StrategyTimeoutError, SolverTimeoutError) as error:
        raise ApiError(
            504,
            "solver_timeout",
            "selected strategy exceeded its bounded solve time",
        ) from error
    except NoFeasiblePlanError as error:
        raise RepositoryConflict(
            "no feasible recovery plan exists for the selected alternative",
            code="no_feasible_plan",
        ) from error
    try:
        assert_plan_feasible(scenario, calculated)
    except FeasibilityError as error:
        raise RepositoryConflict(
            "generated plan failed independent feasibility verification"
        ) from error
    plan = _with_request_identity(
        calculated,
        session_id,
        request.request_id,
        record.approved_revision,
    )
    committed = repository.commit_plan(
        session_id=session_id,
        expected_state_version=record.state_version,
        expected_approval_revision=record.approved_revision,
        scenario=scenario,
        plan=plan,
        request_id=request.request_id,
        payload_hash=payload_hash,
    )
    LOGGER.info(
        "plan_solved session_id=%s plan_id=%s scenario_version=%s action=%s "
        "solver_status=%s checked=%s on_time=%s late=%s unassigned=%s cash_cost_rupees=%s",
        session_id,
        committed.plan.plan_id,
        committed.plan.scenario_version,
        committed.plan.recommended_action.value,
        committed.plan.solver_status,
        committed.plan.checked,
        committed.plan.metrics.on_time_count,
        committed.plan.metrics.late_count,
        committed.plan.metrics.unassigned_count,
        committed.plan.metrics.cash_cost_rupees,
    )
    response = _validated_output(
        SolveResponse,
        _solve_response(
            committed.plan,
            committed.session,
            committed.deduplicated,
            request.selected_alternative_kind,
        ),
    )
    return _json_response(200, response.model_dump(mode="json"))


def _compare(
    session_id: str,
    payload: dict[str, Any],
    repository: SessionRepository,
    owner_sub: str,
) -> dict[str, Any]:
    request = CompareRequest.model_validate(payload)
    record = _get_owned_session(session_id, repository, owner_sub)
    if request.expected_state_version != record.state_version:
        raise RepositoryConflict("session state version is stale")
    scenario = scenario_with_inputs(
        record.scenario,
        estimated_delay_minutes=request.estimated_delay_minutes,
        budget_rupees=request.budget_rupees,
        policy=request.policy,
    )
    try:
        comparison = compare_alternatives(
            scenario,
            max_time_seconds=request.max_solve_time_seconds,
        )
    except NoFeasiblePlanError as error:
        raise RepositoryConflict(
            "no feasible recovery comparison exists for this scenario",
            code="no_feasible_plan",
        ) from error
    latest = _get_owned_session(session_id, repository, owner_sub)
    if (
        latest.state_version != record.state_version
        or latest.approved_revision != record.approved_revision
    ):
        raise RepositoryConflict("session changed while alternatives were being compared")
    alternatives = tuple(
        alternative.model_copy(
            update={
                "plan": (
                    alternative.plan.model_copy(
                        update={"base_approval_revision": record.approved_revision}
                    )
                    if alternative.plan
                    else None
                )
            }
        )
        for alternative in comparison.alternatives
    )
    comparison = comparison.model_copy(update={"alternatives": alternatives})
    response = _validated_output(
        ComparisonResponse,
        {
            "comparison": comparison,
            "base_state_version": record.state_version,
            "base_approval_revision": record.approved_revision,
        },
    )
    return _json_response(
        200 if comparison.is_complete else 206,
        response.model_dump(mode="json"),
    )


def _approve(
    session_id: str,
    payload: dict[str, Any],
    repository: SessionRepository,
    owner_sub: str,
) -> dict[str, Any]:
    request = ApproveRequest.model_validate(payload)
    payload_hash = _payload_hash(request.model_dump(mode="json"))
    _get_owned_session(session_id, repository, owner_sub)
    result = repository.approve_plan(
        session_id=session_id,
        plan_id=request.plan_id,
        expected_state_version=request.expected_state_version,
        expected_approval_revision=request.expected_approval_revision,
        request_id=request.request_id,
        payload_hash=payload_hash,
    )
    LOGGER.info(
        "plan_approved session_id=%s plan_id=%s approval_revision=%s deduplicated=%s",
        session_id,
        result.plan_id,
        result.approval_revision,
        result.deduplicated,
    )
    response = _validated_output(
        ApprovalResponse,
        {
            "session_id": session_id,
            "plan_id": result.plan_id,
            "approved": True,
            "human_approval_only": True,
            # The payload hash binds the original approved state, even on replay.
            "state_version": request.expected_state_version,
            "approval_revision": result.approval_revision,
            "current_state_version": result.session.state_version,
            "current_approval_revision": result.session.approved_revision,
            "current_approved_plan_id": result.session.approved_plan_id,
            "deduplicated": result.deduplicated,
        },
    )
    return _json_response(200, response.model_dump(mode="json"))


def _get_plan(
    session_id: str,
    plan_id: str,
    repository: SessionRepository,
    owner_sub: str,
) -> dict[str, Any]:
    record = _get_owned_session(session_id, repository, owner_sub)
    plan = repository.get_plan(session_id, plan_id)
    response = _validated_output(
        PlanDetailResponse,
        {"plan": plan, **_plan_status(plan, record)},
    )
    return _json_response(
        200,
        response.model_dump(mode="json"),
    )


def _get_sensitivity(
    session_id: str,
    repository: SessionRepository,
    owner_sub: str,
) -> dict[str, Any]:
    record = _get_owned_session(session_id, repository, owner_sub)
    sensitivity = repository.get_sensitivity(session_id)
    response = _validated_output(
        SensitivityResponse,
        {
            "available": sensitivity is not None,
            "is_current": (
                sensitivity is not None
                and sensitivity.scenario_version == record.state_version
            ),
            "sensitivity": sensitivity,
        },
    )
    return _json_response(200, response.model_dump(mode="json"))


def _get_owned_session(
    session_id: str,
    repository: SessionRepository,
    owner_sub: str,
) -> SessionRecord:
    record = repository.get_session(session_id)
    if record.owner_sub != owner_sub:
        raise RepositoryNotFound("session")
    return record


def _principal_sub(event: dict[str, Any]) -> str:
    auth_mode = os.environ.get("FOGCHAIN_AUTH_MODE", "jwt").strip().lower()
    if auth_mode == "local":
        return "local"
    if auth_mode != "jwt":
        raise ApiError(500, "auth_configuration_error", "unsupported API auth mode")
    claims = (
        event.get("requestContext", {})
        .get("authorizer", {})
        .get("jwt", {})
        .get("claims", {})
    )
    subject = claims.get("sub") if isinstance(claims, dict) else None
    if not isinstance(subject, str) or not subject.strip():
        raise ApiError(401, "unauthorized", "authenticated JWT subject is required")
    return subject


def _get_weather(
    query: dict[str, Any],
    adapter: OpenMeteoAdapter | None,
) -> dict[str, Any]:
    request = WeatherQuery.model_validate(query)
    weather = adapter or _default_weather_adapter()
    snapshot = weather.get_current(
        latitude=request.latitude,
        longitude=request.longitude,
        location_label=request.location_label,
    )
    response = _validated_output(WeatherResponse, {"weather": snapshot})
    return _json_response(200, response.model_dump(mode="json"))


def _check_expected_versions(
    current_version: int,
    current_revision: int,
    expected_version: int,
    expected_revision: int,
) -> None:
    if current_version != expected_version or current_revision != expected_revision:
        raise RepositoryConflict("session state or approval revision is stale")


def _with_request_identity(
    plan: RecoveryPlan,
    session_id: str,
    request_id: str,
    approval_revision: int,
) -> RecoveryPlan:
    unique_id = hashlib.sha256(
        f"{session_id}:{request_id}:{plan.plan_id}".encode("utf-8")
    ).hexdigest()[:20]
    return plan.model_copy(
        update={
            "plan_id": f"PLAN-{unique_id}",
            "base_approval_revision": approval_revision,
        }
    )


def _solve_response(
    plan: RecoveryPlan,
    record,
    deduplicated: bool,
    selected_alternative_kind: AlternativeKind,
) -> dict[str, Any]:
    status = _plan_status(plan, record)
    return {
        "plan": plan.model_dump(mode="json"),
        "selected_alternative_kind": selected_alternative_kind.value,
        "state_version": record.state_version,
        "approved_revision": record.approved_revision,
        "deduplicated": deduplicated,
        **status,
    }


def _plan_status(plan: RecoveryPlan, record) -> dict[str, bool]:
    is_current = plan.scenario_version == record.state_version
    is_approved = record.approved_plan_id == plan.plan_id
    approval_eligible = (
        plan.checked
        and is_current
        and not is_approved
        and plan.base_approval_revision == record.approved_revision
    )
    return {
        "is_current": is_current,
        "is_approved": is_approved,
        "stale": not is_current
        or (not is_approved and plan.base_approval_revision != record.approved_revision),
        "approval_eligible": approval_eligible,
    }


def _parse_event(
    event: dict[str, Any],
) -> tuple[str, str, dict[str, Any], dict[str, Any]]:
    try:
        request_context = event["requestContext"]["http"]
        method = str(request_context["method"]).upper()
        path = str(event.get("rawPath") or request_context["path"])
    except (KeyError, TypeError) as error:
        raise ApiError(400, "invalid_event", "expected API Gateway HTTP API event") from error
    query = event.get("queryStringParameters") or {}
    if not isinstance(query, dict):
        raise ApiError(400, "invalid_request", "query parameters must be an object")
    body = event.get("body")
    if body is None or body == "":
        return method, path, query, {}
    if not isinstance(body, str):
        raise ApiError(400, "invalid_request", "request body must be JSON text")
    if event.get("isBase64Encoded", False):
        try:
            body_bytes = base64.b64decode(body, validate=True)
        except ValueError as error:
            raise ApiError(400, "invalid_request", "request body is invalid base64") from error
    else:
        body_bytes = body.encode("utf-8")
    if len(body_bytes) > MAX_BODY_BYTES:
        raise ApiError(413, "request_too_large", "request body exceeds 64 KiB")
    try:
        payload = json.loads(body_bytes)
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise ApiError(400, "invalid_json", "request body must be valid JSON") from error
    if not isinstance(payload, dict):
        raise ApiError(400, "invalid_request", "request body must be a JSON object")
    return method, path, query, payload


def _scenario_catalog() -> list[dict[str, Any]]:
    canonical = canonical_scenario()
    seeded = generate_seeded_scenario()
    return [
        _catalog_entry("CANONICAL-30", canonical),
        _catalog_entry("SEEDED-100", seeded),
    ]


def _catalog_entry(catalog_id: str, scenario: Any) -> dict[str, Any]:
    return {
        "catalog_id": catalog_id,
        "scenario_id": scenario.scenario_id,
        "shipment_count": len(scenario.shipments),
        "provenance": scenario.provenance.model_dump(mode="json"),
    }


def _default_repository() -> SessionRepository:
    store = os.environ.get("FOGCHAIN_STORE", "sqlite").lower()
    if store == "dynamodb":
        from fogchain.api.dynamodb_repository import DynamoDBSessionRepository

        return DynamoDBSessionRepository.from_environment()
    if store != "sqlite":
        raise ValueError("FOGCHAIN_STORE must be either 'sqlite' or 'dynamodb'")
    configured = os.environ.get("FOGCHAIN_DB_PATH")
    if configured:
        database_path = configured
    elif os.environ.get("AWS_LAMBDA_FUNCTION_NAME"):
        database_path = "/tmp/fogchain.sqlite3"
    else:
        database_path = str(Path(".local") / "fogchain.sqlite3")
    ttl = int(os.environ.get("FOGCHAIN_SESSION_TTL_HOURS", "8"))
    return SQLiteSessionRepository(database_path, default_ttl_hours=ttl)


def _default_weather_adapter() -> OpenMeteoAdapter:
    cache_dir = os.environ.get("FOGCHAIN_WEATHER_CACHE_DIR", "/tmp/fogchain-weather-cache")
    return OpenMeteoAdapter(cache=FileJsonCache(cache_dir))


def _payload_hash(payload: dict[str, Any]) -> str:
    normalized = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    return hashlib.sha256(normalized.encode("utf-8")).hexdigest()


def _validated_output(
    model: type[ResponseModel],
    payload: dict[str, Any],
) -> ResponseModel:
    try:
        return model.model_validate(payload)
    except ValidationError as error:
        LOGGER.exception("API response failed contract validation")
        raise ApiError(
            500,
            "response_validation_error",
            "server response did not satisfy the API contract",
        ) from error


def _json_response(status_code: int, payload: dict[str, Any]) -> dict[str, Any]:
    return {
        "statusCode": status_code,
        "headers": {
            "content-type": "application/json; charset=utf-8",
            "cache-control": "no-store",
        },
        "body": json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=True),
        "isBase64Encoded": False,
    }
