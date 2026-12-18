from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from fogchain.domain.models import (
    AlternativeKind,
    DataProvenance,
    DecisionSensitivity,
    DecisionComparison,
    LogisticsScenario,
    RecoveryPlan,
    ServicePolicy,
)
from fogchain.weather.open_meteo import WeatherSnapshot


class RequestModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class CreateSessionRequest(RequestModel):
    scenario_id: Literal["CANONICAL-30", "SEEDED-100"] = "CANONICAL-30"
    seed: int = Field(default=20261217, ge=0, le=2_147_483_647)


class SolveRequest(RequestModel):
    request_id: str = Field(min_length=1, max_length=100, pattern=r"^[A-Za-z0-9._:-]+$")
    expected_state_version: int = Field(ge=1)
    expected_approval_revision: int = Field(ge=0)
    selected_alternative_kind: AlternativeKind = AlternativeKind.CP_SAT
    estimated_delay_minutes: int | None = Field(default=None, ge=0, le=1_440)
    budget_rupees: int | None = Field(default=None, ge=0, le=100_000_000)
    policy: ServicePolicy | None = None
    max_solve_time_seconds: float = Field(default=1.5, gt=0, le=5)


class CompareRequest(RequestModel):
    expected_state_version: int = Field(ge=1)
    estimated_delay_minutes: int | None = Field(default=None, ge=0, le=1_440)
    budget_rupees: int | None = Field(default=None, ge=0, le=100_000_000)
    policy: ServicePolicy | None = None
    max_solve_time_seconds: float = Field(default=2, gt=0, le=2)


class ApproveRequest(RequestModel):
    request_id: str = Field(min_length=1, max_length=100, pattern=r"^[A-Za-z0-9._:-]+$")
    plan_id: str = Field(min_length=1, max_length=100)
    expected_state_version: int = Field(ge=1)
    expected_approval_revision: int = Field(ge=0)


class WeatherQuery(RequestModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    location_label: str = Field(min_length=1, max_length=160)


class CreateSessionResponse(BaseModel):
    session_id: str
    scenario_id: str
    state_version: int
    approved_revision: int
    shipment_count: int
    provenance: DataProvenance
    expires_at: str


class ScenarioCatalogItem(BaseModel):
    catalog_id: str
    scenario_id: str
    shipment_count: int
    provenance: DataProvenance


class ScenarioCatalogResponse(BaseModel):
    scenarios: tuple[ScenarioCatalogItem, ...]


class WeatherResponse(BaseModel):
    weather: WeatherSnapshot


class SessionDetailResponse(BaseModel):
    session_id: str
    state_version: int
    draft_plan_id: str | None
    approved_plan_id: str | None
    approved_revision: int
    expires_at: str
    scenario: LogisticsScenario


class SolveResponse(BaseModel):
    plan: RecoveryPlan
    selected_alternative_kind: AlternativeKind
    state_version: int
    approved_revision: int
    deduplicated: bool = False
    stale: bool = False
    is_current: bool
    is_approved: bool
    approval_eligible: bool


class ApprovalResponse(BaseModel):
    session_id: str
    plan_id: str
    approved: bool
    human_approval_only: Literal[True] = True
    state_version: int
    approval_revision: int
    current_state_version: int
    current_approval_revision: int
    current_approved_plan_id: str | None
    deduplicated: bool = False


class PlanDetailResponse(BaseModel):
    plan: RecoveryPlan
    is_current: bool
    is_approved: bool
    stale: bool
    approval_eligible: bool


class ComparisonResponse(BaseModel):
    base_state_version: int
    base_approval_revision: int
    comparison: DecisionComparison


class SensitivityResponse(BaseModel):
    available: bool
    is_current: bool
    sensitivity: DecisionSensitivity | None
