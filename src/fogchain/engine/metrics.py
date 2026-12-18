from __future__ import annotations

import hashlib
import json
from datetime import datetime

from fogchain.domain.models import (
    DepartureAction,
    LogisticsScenario,
    PlanMetrics,
    RecommendationAction,
    RecoveryPlan,
    ServicePolicy,
    ShipmentAssignment,
    ShipmentState,
    UnassignedReason,
)


def compute_cash_cost(scenario: LogisticsScenario, selected_departure_ids: set[str]) -> int:
    departures = {departure.departure_id: departure for departure in scenario.departures}
    total = 0
    for departure_id in selected_departure_ids:
        departure = departures[departure_id]
        if departure.action == DepartureAction.HOLD:
            total += (
                departure.hold_duration_minutes
                * scenario.cost_policy.hold_cost_rupees_per_minute
            )
        elif departure.action == DepartureAction.SPARE:
            total += departure.activation_cost_rupees
    return total


def modeled_objective(
    scenario: LogisticsScenario,
    metrics: PlanMetrics,
) -> int:
    policy = scenario.cost_policy
    if policy.policy == ServicePolicy.ECONOMY:
        return (
            metrics.cash_cost_rupees * 100
            + metrics.service_penalty_rupees * policy.economy_service_weight_percent
            + metrics.total_tardiness_minutes
        )
    if policy.policy == ServicePolicy.BALANCED:
        return (
            metrics.cash_cost_rupees
            + metrics.service_penalty_rupees
            + metrics.change_penalty_rupees
        )

    max_tardiness_per_shipment = max(
        (
            max(0, int((departure.arrive_at - shipment.deadline_at).total_seconds() // 60))
            for departure in scenario.departures
            for shipment in scenario.shipments
        ),
        default=0,
    )
    max_tardiness = max_tardiness_per_shipment * len(scenario.shipments)
    max_spend_and_change = (
        scenario.operating_budget_rupees
        + len(scenario.shipments) * scenario.cost_policy.change_penalty_rupees
    )
    weight_tardiness = max_spend_and_change + 1
    weight_unassigned = max_tardiness * weight_tardiness + max_spend_and_change + 1
    weight_missed_commitment = (
        len(scenario.shipments) * weight_unassigned
        + max_tardiness * weight_tardiness
        + max_spend_and_change
        + 1
    )
    tardiness_penalty = (
        metrics.total_tardiness_minutes
        * scenario.cost_policy.tardiness_rupees_per_minute
    )
    missed_commitment_penalty = metrics.service_penalty_rupees - tardiness_penalty
    return (
        missed_commitment_penalty * weight_missed_commitment
        + metrics.unassigned_count * weight_unassigned
        + metrics.total_tardiness_minutes * weight_tardiness
        + metrics.cash_cost_rupees
        + metrics.change_penalty_rupees
    )


def build_recovery_plan(
    scenario: LogisticsScenario,
    assignments: tuple[ShipmentAssignment, ...],
    selected_departure_ids: set[str],
    solver_status: str,
    created_at: datetime | None = None,
) -> RecoveryPlan:
    shipment_by_id = {shipment.shipment_id: shipment for shipment in scenario.shipments}
    departure_by_id = {departure.departure_id: departure for departure in scenario.departures}
    on_time = late = unassigned = delivered = tardiness = service_penalty = changes = 0
    assignment_by_shipment = {assignment.shipment_id: assignment for assignment in assignments}
    for shipment in scenario.shipments:
        assignment = assignment_by_shipment[shipment.shipment_id]
        if shipment.state == ShipmentState.DELIVERED:
            delivered += 1
        elif assignment.departure_id is None:
            unassigned += 1
            service_penalty += scenario.cost_policy.unassigned_penalty(shipment.priority)
        else:
            departure = departure_by_id[assignment.departure_id]
            delay_minutes = max(
                0,
                int((departure.arrive_at - shipment.deadline_at).total_seconds() // 60),
            )
            if delay_minutes:
                late += 1
                tardiness += delay_minutes
                service_penalty += scenario.cost_policy.late_penalty(shipment.priority)
                service_penalty += delay_minutes * scenario.cost_policy.tardiness_rupees_per_minute
            else:
                on_time += 1
            if (
                shipment.original_departure_id
                and shipment.original_departure_id != assignment.departure_id
            ):
                changes += scenario.cost_policy.change_penalty_rupees

    cash_cost = compute_cash_cost(scenario, selected_departure_ids)
    metrics = PlanMetrics(
        shipment_count=len(scenario.shipments),
        on_time_count=on_time,
        late_count=late,
        unassigned_count=unassigned,
        delivered_count=delivered,
        total_tardiness_minutes=tardiness,
        cash_cost_rupees=cash_cost,
        service_penalty_rupees=service_penalty,
        change_penalty_rupees=changes,
        budget_rupees=scenario.operating_budget_rupees,
    )
    selected = [departure_by_id[item] for item in sorted(selected_departure_ids)]
    action_kinds = {departure.action for departure in selected}
    if not action_kinds:
        action = RecommendationAction.UNASSIGNED
    elif len(action_kinds) > 1:
        action = RecommendationAction.COMBINED
    elif DepartureAction.SPARE in action_kinds:
        action = RecommendationAction.SPARE
    elif DepartureAction.HOLD in action_kinds:
        action = RecommendationAction.HOLD
    elif DepartureAction.ROLLOVER in action_kinds:
        action = RecommendationAction.ROLLOVER
    else:
        action = RecommendationAction.LEAVE

    explanation_codes = []
    if action == RecommendationAction.COMBINED:
        explanation_codes.append("multiple_departure_actions_selected")
    elif action != RecommendationAction.UNASSIGNED:
        explanation_codes.append(f"recommended_{action.value}")
    if any(item.departure_id for item in assignments):
        explanation_codes.append("assignments_respect_estimated_readiness")
    if unassigned:
        explanation_codes.append("some_shipments_unassigned")

    canonical_input = json.dumps(
        {
            "scenario": scenario.model_dump(mode="json"),
            "assignments": [item.model_dump(mode="json") for item in assignments],
            "selected_departure_ids": sorted(selected_departure_ids),
            "solver_status": solver_status,
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    plan_id = "PLAN-" + hashlib.sha256(canonical_input.encode("utf-8")).hexdigest()[:20]
    return RecoveryPlan(
        plan_id=plan_id,
        scenario_id=scenario.scenario_id,
        scenario_version=scenario.state_version,
        policy=scenario.cost_policy.policy,
        recommended_action=action,
        solver_status=solver_status,
        selected_departure_ids=tuple(sorted(selected_departure_ids)),
        assignments=assignments,
        metrics=metrics,
        objective_value=modeled_objective(scenario, metrics),
        checked=False,
        explanation_codes=tuple(explanation_codes),
        created_at=created_at or scenario.created_at,
    )


def unassigned_assignment(
    shipment_id: str,
    reason: UnassignedReason,
    shipment_state: ShipmentState = ShipmentState.READY,
) -> ShipmentAssignment:
    return ShipmentAssignment(
        shipment_id=shipment_id,
        departure_id=None,
        unassigned_reason=reason,
        shipment_state=shipment_state,
    )
