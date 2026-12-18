from __future__ import annotations

from datetime import datetime, timedelta
from enum import StrEnum
from typing import Annotated

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

Identifier = Annotated[str, Field(min_length=1, max_length=100, pattern=r"^[A-Za-z0-9][A-Za-z0-9_.:-]*$")]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, validate_assignment=True)


class ProvenanceKind(StrEnum):
    SYNTHETIC = "synthetic"
    OBSERVED = "observed"
    FORECAST = "forecast"
    OPERATOR = "operator"
    DERIVED = "derived"


class DataProvenance(StrictModel):
    kind: ProvenanceKind
    source: str = Field(min_length=1, max_length=300)
    source_url: str | None = None
    observed_at: AwareDatetime | None = None
    fetched_at: AwareDatetime | None = None
    valid_for: AwareDatetime | None = None
    seed: int | None = Field(default=None, ge=0)
    generator_version: str | None = None
    quality_notes: tuple[str, ...] = ()

    @model_validator(mode="after")
    def validate_provenance(self) -> DataProvenance:
        if self.kind == ProvenanceKind.SYNTHETIC and self.seed is None:
            raise ValueError("synthetic provenance requires its deterministic seed")
        if self.kind in (ProvenanceKind.OBSERVED, ProvenanceKind.FORECAST):
            if not self.source_url or not self.fetched_at:
                raise ValueError("weather provenance requires source_url and fetched_at")
        if self.kind == ProvenanceKind.OBSERVED and self.observed_at is None:
            raise ValueError("observed weather provenance requires observed_at")
        if self.kind == ProvenanceKind.FORECAST and self.valid_for is None:
            raise ValueError("forecast weather provenance requires valid_for")
        return self


class TimeWindow(StrictModel):
    start: AwareDatetime
    end: AwareDatetime

    @model_validator(mode="after")
    def validate_order(self) -> TimeWindow:
        if self.start >= self.end:
            raise ValueError("time window end must be after start")
        return self

    def contains(self, instant: datetime) -> bool:
        return self.start <= instant < self.end

    def overlaps(self, other: TimeWindow) -> bool:
        return self.start < other.end and other.start < self.end


class Warehouse(StrictModel):
    warehouse_id: Identifier
    name: str = Field(min_length=1, max_length=120)
    timezone: str = "Asia/Kolkata"
    loading_docks: int = Field(ge=1, le=100)
    receiving_docks: int = Field(default=1, ge=1, le=100)
    dock_slot_minutes: int = Field(default=15, ge=1, le=120)
    loading_windows: tuple[TimeWindow, ...] = Field(min_length=1)
    receiving_windows: tuple[TimeWindow, ...] = Field(min_length=1)
    provenance: DataProvenance

    def allows_loading(self, start: datetime, end: datetime) -> bool:
        return any(window.start <= start and end <= window.end for window in self.loading_windows)

    def allows_receiving(self, instant: datetime) -> bool:
        return any(window.contains(instant) for window in self.receiving_windows)

    def allows_receiving_interval(self, start: datetime, end: datetime) -> bool:
        return any(window.start <= start and end <= window.end for window in self.receiving_windows)


class VehicleStatus(StrEnum):
    AVAILABLE = "available"
    CONFIRMED_SPARE = "confirmed_spare"
    UNAVAILABLE = "unavailable"


class Vehicle(StrictModel):
    vehicle_id: Identifier
    current_warehouse_id: Identifier
    capacity_kg: int = Field(gt=0, le=1_000_000)
    volume_capacity_l: int | None = Field(default=None, gt=0, le=10_000_000)
    available_from: AwareDatetime
    available_until: AwareDatetime
    status: VehicleStatus = VehicleStatus.AVAILABLE
    fixed_commitments: tuple[TimeWindow, ...] = ()
    provenance: DataProvenance

    @model_validator(mode="after")
    def validate_availability(self) -> Vehicle:
        if self.available_from >= self.available_until:
            raise ValueError("vehicle availability must be a non-empty time range")
        return self


class ShipmentState(StrEnum):
    READY = "ready"
    INBOUND = "inbound"
    IN_TRANSIT = "in_transit"
    DELIVERED = "delivered"


class Shipment(StrictModel):
    shipment_id: Identifier
    origin_warehouse_id: Identifier
    destination_warehouse_id: Identifier
    weight_kg: int = Field(gt=0, le=100_000)
    volume_l: int | None = Field(default=None, gt=0, le=1_000_000)
    estimated_ready_at: AwareDatetime
    deadline_at: AwareDatetime
    priority: int = Field(default=1, ge=1, le=5)
    state: ShipmentState = ShipmentState.READY
    locked_departure_id: Identifier | None = None
    original_departure_id: Identifier | None = None
    inbound_trip_id: Identifier | None = None
    provenance: DataProvenance

    @model_validator(mode="after")
    def validate_state_relationships(self) -> Shipment:
        if self.state == ShipmentState.IN_TRANSIT and self.locked_departure_id is None:
            raise ValueError("in-transit shipment must retain its locked departure")
        if self.state == ShipmentState.INBOUND and self.inbound_trip_id is None:
            raise ValueError("inbound shipment must identify its inbound trip")
        return self


class DepartureAction(StrEnum):
    LEAVE = "leave"
    HOLD = "hold"
    SPARE = "spare"
    ROLLOVER = "rollover"


class ScheduledDeparture(StrictModel):
    departure_id: Identifier
    pattern_id: Identifier
    vehicle_id: Identifier
    origin_warehouse_id: Identifier
    destination_warehouse_id: Identifier
    action: DepartureAction
    load_start: AwareDatetime
    load_end: AwareDatetime
    depart_at: AwareDatetime
    arrive_at: AwareDatetime
    vehicle_release_at: AwareDatetime
    original_departure_at: AwareDatetime | None = None
    receiving_unload_minutes: int = Field(default=15, ge=0, le=1_440)
    activation_cost_rupees: int = Field(default=0, ge=0, le=10_000_000)
    hold_cost_rupees_per_minute: int = Field(default=0, ge=0, le=100_000)
    hold_duration_minutes: int = Field(default=0, ge=0, le=1_440)
    permitted: bool = True
    provenance: DataProvenance

    @model_validator(mode="after")
    def validate_timeline(self) -> ScheduledDeparture:
        if not (self.load_start < self.load_end <= self.depart_at < self.arrive_at <= self.vehicle_release_at):
            raise ValueError("departure load, travel and vehicle-release times are inconsistent")
        if self.action == DepartureAction.SPARE and self.activation_cost_rupees <= 0:
            raise ValueError("confirmed spare departures require an explicit positive activation cost")
        if self.action == DepartureAction.HOLD:
            if self.original_departure_at is None or self.depart_at <= self.original_departure_at:
                raise ValueError("hold variants require their original earlier departure time")
            actual_hold_minutes = int(
                (self.depart_at - self.original_departure_at).total_seconds() // 60
            )
            if actual_hold_minutes != self.hold_duration_minutes:
                raise ValueError("hold duration must equal the delay from the original departure")
        elif self.hold_duration_minutes:
            raise ValueError("only a hold variant may carry hold duration")
        return self

    @property
    def incremental_hold_cost_rupees(self) -> int:
        return self.hold_duration_minutes * self.hold_cost_rupees_per_minute


class DisruptionEvent(StrictModel):
    event_id: Identifier
    affected_trip_id: Identifier
    scheduled_arrival_at: AwareDatetime
    estimated_delay_minutes: int = Field(ge=0, le=1_440)
    transfer_minutes: int = Field(default=15, ge=0, le=1_440)
    recorded_at: AwareDatetime
    latest_hold_until: AwareDatetime | None = None
    source: str = Field(min_length=1, max_length=200)
    provenance: DataProvenance

    @property
    def estimated_arrival_at(self) -> datetime:
        return self.scheduled_arrival_at + timedelta(minutes=self.estimated_delay_minutes)

    @model_validator(mode="after")
    def validate_cutoff(self) -> DisruptionEvent:
        if self.latest_hold_until and self.latest_hold_until < self.scheduled_arrival_at:
            raise ValueError("hold cutoff cannot precede the scheduled inbound arrival")
        return self


class ServicePolicy(StrEnum):
    ECONOMY = "economy"
    BALANCED = "balanced"
    SERVICE_FIRST = "service_first"


class CostPolicy(StrictModel):
    policy: ServicePolicy = ServicePolicy.BALANCED
    hold_cost_rupees_per_minute: int = Field(default=8, ge=0, le=100_000)
    spare_activation_cost_rupees: int = Field(default=1_800, ge=0, le=10_000_000)
    late_penalty_rupees_by_priority: tuple[int, int, int, int, int] = (300, 500, 800, 1_200, 2_000)
    unassigned_penalty_rupees_by_priority: tuple[int, int, int, int, int] = (
        600,
        900,
        1_500,
        2_500,
        4_000,
    )
    tardiness_rupees_per_minute: int = Field(default=0, ge=0, le=100_000)
    change_penalty_rupees: int = Field(default=0, ge=0, le=10_000_000)
    economy_service_weight_percent: int = Field(default=50, ge=0, le=100)

    @field_validator(
        "late_penalty_rupees_by_priority",
        "unassigned_penalty_rupees_by_priority",
    )
    @classmethod
    def validate_penalties(cls, values: tuple[int, int, int, int, int]) -> tuple[int, int, int, int, int]:
        if any(value < 0 for value in values):
            raise ValueError("service penalties must be non-negative")
        return values

    def late_penalty(self, priority: int) -> int:
        return self.late_penalty_rupees_by_priority[priority - 1]

    def unassigned_penalty(self, priority: int) -> int:
        return self.unassigned_penalty_rupees_by_priority[priority - 1]


class LogisticsScenario(StrictModel):
    scenario_id: Identifier
    seed: int = Field(ge=0)
    state_version: int = Field(default=1, ge=1)
    created_at: AwareDatetime
    warehouses: tuple[Warehouse, ...] = Field(min_length=1)
    vehicles: tuple[Vehicle, ...] = Field(min_length=1)
    shipments: tuple[Shipment, ...] = Field(min_length=1)
    departures: tuple[ScheduledDeparture, ...] = ()
    disruption: DisruptionEvent
    operating_budget_rupees: int = Field(default=0, ge=0, le=100_000_000)
    cost_policy: CostPolicy = CostPolicy()
    provenance: DataProvenance

    @model_validator(mode="after")
    def validate_references_and_unique_ids(self) -> LogisticsScenario:
        for label, identifiers in (
            ("warehouse", [item.warehouse_id for item in self.warehouses]),
            ("vehicle", [item.vehicle_id for item in self.vehicles]),
            ("shipment", [item.shipment_id for item in self.shipments]),
            ("departure", [item.departure_id for item in self.departures]),
        ):
            if len(identifiers) != len(set(identifiers)):
                raise ValueError(f"{label} identifiers must be unique")

        warehouse_ids = {item.warehouse_id for item in self.warehouses}
        vehicle_by_id = {item.vehicle_id: item for item in self.vehicles}
        departure_ids = {item.departure_id for item in self.departures}
        for vehicle in self.vehicles:
            if vehicle.current_warehouse_id not in warehouse_ids:
                raise ValueError(f"vehicle {vehicle.vehicle_id} references an unknown warehouse")
        for shipment in self.shipments:
            if shipment.origin_warehouse_id not in warehouse_ids:
                raise ValueError(f"shipment {shipment.shipment_id} has an unknown origin")
            if shipment.destination_warehouse_id not in warehouse_ids:
                raise ValueError(f"shipment {shipment.shipment_id} has an unknown destination")
            if shipment.locked_departure_id and shipment.locked_departure_id not in departure_ids:
                raise ValueError(f"shipment {shipment.shipment_id} references an unknown locked departure")
        for departure in self.departures:
            if departure.vehicle_id not in vehicle_by_id:
                raise ValueError(f"departure {departure.departure_id} references an unknown vehicle")
            if departure.origin_warehouse_id not in warehouse_ids:
                raise ValueError(f"departure {departure.departure_id} has an unknown origin")
            if departure.destination_warehouse_id not in warehouse_ids:
                raise ValueError(f"departure {departure.departure_id} has an unknown destination")
            vehicle = vehicle_by_id[departure.vehicle_id]
            if departure.action == DepartureAction.SPARE and vehicle.status != VehicleStatus.CONFIRMED_SPARE:
                raise ValueError("spare departures must reference a confirmed spare vehicle")
            if departure.action != DepartureAction.SPARE and vehicle.status != VehicleStatus.AVAILABLE:
                raise ValueError("non-spare departures must reference an available vehicle")
        return self


class UnassignedReason(StrEnum):
    CARGO_NOT_READY = "cargo_not_ready"
    MISSING_VOLUME = "missing_volume_data"
    FULL_VEHICLE = "full_vehicle"
    DOCK_CONFLICT = "dock_conflict"
    UNAVAILABLE_SPARE = "unavailable_spare"
    DEADLINE_MISSED = "deadline_missed"
    BUDGET_LIMIT = "budget_limit"
    NEXT_TRIP_CONFLICT = "next_trip_conflict"
    NO_ELIGIBLE_SLOT = "no_eligible_slot"
    SERVICE_COST_TRADEOFF = "service_cost_tradeoff"
    SOLVER_LIMIT = "solver_limit"


class RecommendationAction(StrEnum):
    LEAVE = "leave"
    HOLD = "hold"
    SPARE = "spare"
    ROLLOVER = "rollover"
    COMBINED = "combined"
    UNASSIGNED = "unassigned"


class ShipmentAssignment(StrictModel):
    shipment_id: Identifier
    departure_id: Identifier | None = None
    unassigned_reason: UnassignedReason | None = None
    shipment_state: ShipmentState = ShipmentState.READY

    @model_validator(mode="after")
    def validate_assignment_state(self) -> ShipmentAssignment:
        if self.shipment_state == ShipmentState.DELIVERED:
            if self.departure_id is not None or self.unassigned_reason is not None:
                raise ValueError("delivered shipment must not be assigned or marked unassigned")
            return self
        if (self.departure_id is None) == (self.unassigned_reason is None):
            raise ValueError("assignment requires either a departure or an unassigned reason")
        return self


class PlanMetrics(StrictModel):
    shipment_count: int = Field(ge=0)
    on_time_count: int = Field(ge=0)
    late_count: int = Field(ge=0)
    unassigned_count: int = Field(ge=0)
    delivered_count: int = Field(default=0, ge=0)
    total_tardiness_minutes: int = Field(ge=0)
    cash_cost_rupees: int = Field(ge=0)
    service_penalty_rupees: int = Field(ge=0)
    change_penalty_rupees: int = Field(default=0, ge=0)
    budget_rupees: int = Field(ge=0)

    @model_validator(mode="after")
    def validate_counts(self) -> PlanMetrics:
        if (
            self.on_time_count
            + self.late_count
            + self.unassigned_count
            + self.delivered_count
            != self.shipment_count
        ):
            raise ValueError("on-time, late, and unassigned counts must cover all shipments")
        if self.cash_cost_rupees > self.budget_rupees:
            raise ValueError("plan cash cost may not exceed its operating budget")
        return self


class RecoveryPlan(StrictModel):
    plan_id: Identifier
    scenario_id: Identifier
    scenario_version: int = Field(ge=1)
    base_approval_revision: int = Field(default=0, ge=0)
    policy: ServicePolicy
    recommended_action: RecommendationAction
    solver_status: str = Field(min_length=1, max_length=40)
    selected_departure_ids: tuple[Identifier, ...]
    assignments: tuple[ShipmentAssignment, ...]
    metrics: PlanMetrics
    objective_value: int = Field(ge=0)
    checked: bool = False
    explanation_codes: tuple[str, ...] = ()
    created_at: AwareDatetime


class AlternativeKind(StrEnum):
    LEAVE = "leave"
    HOLD = "hold"
    SPARE = "spare"
    SMART_HEURISTIC = "smart_heuristic"
    CP_SAT = "cp_sat"


class AlternativeStatus(StrEnum):
    AVAILABLE = "available"
    UNAVAILABLE = "unavailable"
    TIMEOUT = "timeout"


class RecoveryAlternative(StrictModel):
    kind: AlternativeKind
    status: AlternativeStatus
    available: bool | None
    permitted_actions: tuple[DepartureAction, ...]
    executed_actions: tuple[DepartureAction, ...] = ()
    solver_status: str | None = None
    timed_out: bool = False
    is_fresh: bool = False
    approval_eligible: bool = False
    unavailable_reason: str | None = None
    plan: RecoveryPlan | None = None

    @model_validator(mode="after")
    def validate_alternative(self) -> RecoveryAlternative:
        if self.status == AlternativeStatus.AVAILABLE:
            if self.available is not True or self.plan is None:
                raise ValueError("available alternative must include its feasible plan")
            if self.solver_status != self.plan.solver_status:
                raise ValueError("alternative solver status must match its plan")
            if self.approval_eligible:
                raise ValueError("comparison alternatives are not persisted for approval")
            required_action = {
                AlternativeKind.LEAVE: DepartureAction.LEAVE,
                AlternativeKind.HOLD: DepartureAction.HOLD,
                AlternativeKind.SPARE: DepartureAction.SPARE,
            }.get(self.kind)
            if required_action and required_action not in self.executed_actions:
                raise ValueError("available action alternative must execute its named action")
            if not set(self.executed_actions).issubset(self.permitted_actions):
                raise ValueError("executed alternative actions must be permitted")
        elif self.status == AlternativeStatus.UNAVAILABLE:
            if self.available is not False or self.plan is not None or not self.unavailable_reason:
                raise ValueError("unavailable alternative must explain its infeasibility")
        elif self.status == AlternativeStatus.TIMEOUT:
            if self.available is not None or self.plan is not None or not self.unavailable_reason:
                raise ValueError("timed-out alternative must report unknown availability")
            if self.solver_status != "TIMEOUT":
                raise ValueError("timed-out alternative must report TIMEOUT status")
            if not self.timed_out:
                raise ValueError("timed-out alternative must be marked timed_out")
        return self


class DecisionComparison(StrictModel):
    scenario_id: Identifier
    scenario_version: int = Field(ge=1)
    estimated_delay_minutes: int = Field(ge=0)
    budget_rupees: int = Field(ge=0)
    recommended_plan_id: Identifier | None
    recommended_alternative_kind: AlternativeKind | None
    alternatives: tuple[RecoveryAlternative, ...] = Field(min_length=1)
    provenance: DataProvenance
    is_fresh: bool = True
    is_complete: bool = True


class DelaySensitivityPoint(StrictModel):
    estimated_delay_minutes: int = Field(ge=0, le=1_440)
    recommended_action: RecommendationAction
    solver_status: str
    plan: RecoveryPlan


class DecisionFlipPoint(StrictModel):
    from_action: RecommendationAction
    to_action: RecommendationAction
    lower_delay_minutes: int = Field(ge=0)
    upper_delay_minutes: int = Field(ge=0)

    @model_validator(mode="after")
    def validate_bracket(self) -> DecisionFlipPoint:
        if self.upper_delay_minutes <= self.lower_delay_minutes:
            raise ValueError("flip point must bracket two distinct delay samples")
        return self


class DelaySensitivity(StrictModel):
    scenario_id: Identifier
    scenario_version: int = Field(ge=1)
    policy: ServicePolicy
    budget_rupees: int = Field(ge=0)
    points: tuple[DelaySensitivityPoint, ...] = Field(min_length=1, max_length=17)
    flip_points: tuple[DecisionFlipPoint, ...]
    method: str = "sampled_solver_sensitivity"


class BudgetSensitivityPoint(StrictModel):
    budget_rupees: int = Field(ge=0)
    recommended_action: RecommendationAction
    solver_status: str = Field(min_length=1, max_length=40)
    dominated: bool = False
    plan: RecoveryPlan


class BudgetFlipPoint(StrictModel):
    from_action: RecommendationAction
    to_action: RecommendationAction
    lower_budget_rupees: int = Field(ge=0)
    upper_budget_rupees: int = Field(ge=0)

    @model_validator(mode="after")
    def validate_bracket(self) -> BudgetFlipPoint:
        if self.upper_budget_rupees <= self.lower_budget_rupees:
            raise ValueError("budget flip point must bracket two distinct budget samples")
        return self


class BudgetSensitivity(StrictModel):
    scenario_id: Identifier
    scenario_version: int = Field(ge=1)
    policy: ServicePolicy
    points: tuple[BudgetSensitivityPoint, ...] = Field(min_length=1, max_length=10)
    flip_points: tuple[BudgetFlipPoint, ...] = ()


class DecisionSensitivity(StrictModel):
    scenario_id: Identifier
    scenario_version: int = Field(ge=1)
    delay: DelaySensitivity
    budget: BudgetSensitivity

    @model_validator(mode="after")
    def validate_shared_snapshot(self) -> DecisionSensitivity:
        for result in (self.delay, self.budget):
            if (
                result.scenario_id != self.scenario_id
                or result.scenario_version != self.scenario_version
            ):
                raise ValueError("sensitivity results must refer to the same scenario version")
        return self
class EvaluationTruth(StrictModel):
    """Post-decision outcome only; this object must never be passed to a planner."""

    realized_delay_minutes: int = Field(ge=0, le=1_440)
    provenance: DataProvenance


class ScenarioFixture(StrictModel):
    planning: LogisticsScenario
    evaluation_truth: EvaluationTruth
