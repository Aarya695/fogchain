from __future__ import annotations

from datetime import timedelta

from fogchain.domain.models import (
    AwareDatetime,
    DataProvenance,
    EvaluationTruth,
    LogisticsScenario,
    RecoveryPlan,
    ShipmentState,
    UnassignedReason,
)
from fogchain.engine.checker import assert_plan_feasible
from fogchain.domain.models import StrictModel
from pydantic import Field


class RealizedShipmentOutcome(StrictModel):
    shipment_id: str
    planned_departure_id: str | None
    realized_departure_id: str | None
    outcome: str
    unassigned_reason: UnassignedReason | None = None
    estimated_ready_at: AwareDatetime | None = None
    realized_ready_at: AwareDatetime | None = None


class RealizedMetrics(StrictModel):
    shipment_count: int = Field(ge=0)
    on_time_count: int = Field(ge=0)
    late_count: int = Field(ge=0)
    unassigned_count: int = Field(ge=0)
    delivered_count: int = Field(default=0, ge=0)
    total_tardiness_minutes: int = Field(ge=0)
    realized_delay_minutes: int = Field(ge=0)


class ReplayResult(StrictModel):
    scenario_id: str
    plan_id: str
    outcomes: tuple[RealizedShipmentOutcome, ...]
    metrics: RealizedMetrics
    actual_provenance: DataProvenance


def evaluate_realized_outcome(
    scenario: LogisticsScenario,
    plan: RecoveryPlan,
    truth: EvaluationTruth,
) -> ReplayResult:
    """Score realized readiness after the plan is fixed; truth is not used in planning."""
    assert_plan_feasible(scenario, plan)
    departure_by_id = {departure.departure_id: departure for departure in scenario.departures}
    shipment_by_id = {shipment.shipment_id: shipment for shipment in scenario.shipments}
    assignments = {item.shipment_id: item for item in plan.assignments}
    actual_inbound_ready = (
        scenario.disruption.scheduled_arrival_at
        + timedelta(
            minutes=truth.realized_delay_minutes + scenario.disruption.transfer_minutes
        )
    )
    outcomes = []
    on_time = late = unassigned = delivered = total_tardiness = 0
    for shipment in scenario.shipments:
        assignment = assignments[shipment.shipment_id]
        if shipment.state == ShipmentState.DELIVERED:
            delivered += 1
            outcomes.append(
                RealizedShipmentOutcome(
                    shipment_id=shipment.shipment_id,
                    planned_departure_id=None,
                    realized_departure_id=None,
                    outcome="already_delivered",
                    estimated_ready_at=shipment.estimated_ready_at,
                    realized_ready_at=shipment.estimated_ready_at,
                )
            )
            continue
        realized_ready = (
            actual_inbound_ready
            if shipment.inbound_trip_id == scenario.disruption.affected_trip_id
            else shipment.estimated_ready_at
        )
        if assignment.departure_id is None:
            unassigned += 1
            outcomes.append(
                RealizedShipmentOutcome(
                    shipment_id=shipment.shipment_id,
                    planned_departure_id=None,
                    realized_departure_id=None,
                    outcome="unassigned",
                    unassigned_reason=assignment.unassigned_reason,
                    estimated_ready_at=shipment.estimated_ready_at,
                    realized_ready_at=realized_ready,
                )
            )
            continue
        departure = departure_by_id[assignment.departure_id]
        if realized_ready > departure.load_start:
            unassigned += 1
            outcomes.append(
                RealizedShipmentOutcome(
                    shipment_id=shipment.shipment_id,
                    planned_departure_id=departure.departure_id,
                    realized_departure_id=None,
                    outcome="unassigned_after_readiness_recheck",
                    unassigned_reason=UnassignedReason.CARGO_NOT_READY,
                    estimated_ready_at=shipment.estimated_ready_at,
                    realized_ready_at=realized_ready,
                )
            )
            continue
        tardiness = max(
            0,
            int((departure.arrive_at - shipment.deadline_at).total_seconds() // 60),
        )
        if tardiness:
            late += 1
            total_tardiness += tardiness
            outcome = "late"
        else:
            on_time += 1
            outcome = "on_time"
        outcomes.append(
            RealizedShipmentOutcome(
                shipment_id=shipment.shipment_id,
                planned_departure_id=departure.departure_id,
                realized_departure_id=departure.departure_id,
                outcome=outcome,
                estimated_ready_at=shipment.estimated_ready_at,
                realized_ready_at=realized_ready,
            )
        )
    return ReplayResult(
        scenario_id=scenario.scenario_id,
        plan_id=plan.plan_id,
        outcomes=tuple(outcomes),
        metrics=RealizedMetrics(
            shipment_count=len(shipment_by_id),
            on_time_count=on_time,
            late_count=late,
            unassigned_count=unassigned,
            delivered_count=delivered,
            total_tardiness_minutes=total_tardiness,
            realized_delay_minutes=truth.realized_delay_minutes,
        ),
        actual_provenance=truth.provenance,
    )
