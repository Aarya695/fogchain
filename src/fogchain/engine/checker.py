from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from fogchain.domain.models import (
    DepartureAction,
    LogisticsScenario,
    RecommendationAction,
    RecoveryPlan,
    ServicePolicy,
    ShipmentState,
    TimeWindow,
    VehicleStatus,
)


@dataclass(frozen=True)
class FeasibilityReport:
    is_feasible: bool
    violations: tuple[str, ...]


class FeasibilityError(ValueError):
    def __init__(self, violations: tuple[str, ...]):
        self.violations = violations
        super().__init__("; ".join(violations))


def check_plan(scenario: LogisticsScenario, plan: RecoveryPlan) -> FeasibilityReport:
    """Independently verify assignments and resource use without solver helpers."""
    errors: list[str] = []
    if plan.scenario_id != scenario.scenario_id:
        errors.append("plan belongs to a different scenario")
    if plan.scenario_version != scenario.state_version:
        errors.append("plan was computed for a stale scenario version")
    if plan.policy != scenario.cost_policy.policy:
        errors.append("plan service policy differs from the scenario policy")

    shipment_by_id = {shipment.shipment_id: shipment for shipment in scenario.shipments}
    departure_by_id = {departure.departure_id: departure for departure in scenario.departures}
    vehicle_by_id = {vehicle.vehicle_id: vehicle for vehicle in scenario.vehicles}
    warehouse_by_id = {warehouse.warehouse_id: warehouse for warehouse in scenario.warehouses}

    listed = [assignment.shipment_id for assignment in plan.assignments]
    if len(listed) != len(set(listed)):
        errors.append("a shipment is assigned more than once")
    if set(listed) != set(shipment_by_id):
        errors.append("plan must account for every scenario shipment exactly once")

    selected_ids = set(plan.selected_departure_ids)
    if len(selected_ids) != len(plan.selected_departure_ids):
        errors.append("selected departure identifiers must be unique")
    assignments_by_departure: dict[str, list[str]] = {}
    for assignment in plan.assignments:
        shipment = shipment_by_id.get(assignment.shipment_id)
        if shipment is None:
            errors.append(f"unknown shipment {assignment.shipment_id}")
            continue
        if shipment.state == ShipmentState.DELIVERED:
            if assignment.departure_id is not None or assignment.unassigned_reason is not None:
                errors.append(f"delivered shipment {shipment.shipment_id} was scheduled again")
            continue
        if assignment.shipment_state != shipment.state:
            errors.append(f"shipment {shipment.shipment_id} state differs from the scenario")
        if shipment.locked_departure_id and assignment.departure_id != shipment.locked_departure_id:
            errors.append(f"locked shipment {shipment.shipment_id} changed departure")
        if assignment.departure_id is None:
            if assignment.unassigned_reason is None:
                errors.append(f"unassigned shipment {shipment.shipment_id} has no reason")
            continue
        departure = departure_by_id.get(assignment.departure_id)
        if departure is None:
            errors.append(f"shipment {shipment.shipment_id} uses unknown departure")
            continue
        if assignment.departure_id not in selected_ids:
            errors.append(f"shipment {shipment.shipment_id} uses a departure not selected by the plan")
        if shipment.origin_warehouse_id != departure.origin_warehouse_id:
            errors.append(f"shipment {shipment.shipment_id} is loaded at the wrong origin")
        if shipment.destination_warehouse_id != departure.destination_warehouse_id:
            errors.append(f"shipment {shipment.shipment_id} is sent to the wrong destination")
        if shipment.state != ShipmentState.IN_TRANSIT and shipment.estimated_ready_at > departure.load_start:
            errors.append(f"shipment {shipment.shipment_id} is not ready before loading")
        assignments_by_departure.setdefault(departure.departure_id, []).append(shipment.shipment_id)

    if selected_ids != set(assignments_by_departure):
        errors.append("each selected departure must carry at least one shipment and every assigned departure must be selected")

    used_load_intervals: dict[str, list[TimeWindow]] = {}
    used_receive_intervals: dict[str, list[TimeWindow]] = {}
    selected_departures = []
    for departure_id in sorted(selected_ids):
        departure = departure_by_id.get(departure_id)
        if departure is None:
            errors.append(f"unknown selected departure {departure_id}")
            continue
        selected_departures.append(departure)
        vehicle = vehicle_by_id.get(departure.vehicle_id)
        origin = warehouse_by_id.get(departure.origin_warehouse_id)
        destination = warehouse_by_id.get(departure.destination_warehouse_id)
        if not departure.permitted:
            errors.append(f"departure {departure_id} is not permitted")
        if vehicle is None or origin is None or destination is None:
            errors.append(f"departure {departure_id} references missing operating resources")
            continue
        if departure.origin_warehouse_id != vehicle.current_warehouse_id:
            errors.append(f"vehicle {vehicle.vehicle_id} is not at departure {departure_id} origin")
        if departure.load_start < vehicle.available_from or departure.vehicle_release_at > vehicle.available_until:
            errors.append(f"departure {departure_id} is outside vehicle availability")
        if departure.action == DepartureAction.SPARE:
            if vehicle.status != VehicleStatus.CONFIRMED_SPARE:
                errors.append(f"departure {departure_id} activates an unconfirmed spare")
        elif vehicle.status != VehicleStatus.AVAILABLE:
            errors.append(f"departure {departure_id} uses a vehicle not available for scheduled service")
        load_interval = TimeWindow(start=departure.load_start, end=departure.load_end)
        vehicle_interval = TimeWindow(start=departure.load_start, end=departure.vehicle_release_at)
        receive_end = departure.arrive_at + timedelta(minutes=departure.receiving_unload_minutes)
        receive_interval = TimeWindow(start=departure.arrive_at, end=receive_end) if receive_end > departure.arrive_at else None
        if not origin.allows_loading(load_interval.start, load_interval.end):
            errors.append(f"departure {departure_id} loads outside origin operating hours")
        if receive_interval and not destination.allows_receiving_interval(receive_interval.start, receive_interval.end):
            errors.append(f"departure {departure_id} arrives outside receiving hours")
        if (
            departure.action == DepartureAction.HOLD
            and scenario.disruption.latest_hold_until
            and departure.depart_at > scenario.disruption.latest_hold_until
        ):
            errors.append(f"departure {departure_id} exceeds the latest hold cutoff")
        if any(vehicle_interval.overlaps(commitment) for commitment in vehicle.fixed_commitments):
            errors.append(f"departure {departure_id} conflicts with a fixed vehicle commitment")
        used_load_intervals.setdefault(origin.warehouse_id, []).append(load_interval)
        if receive_interval:
            used_receive_intervals.setdefault(destination.warehouse_id, []).append(receive_interval)

        shipment_ids = assignments_by_departure.get(departure_id, [])
        load_kg = sum(shipment_by_id[item].weight_kg for item in shipment_ids if item in shipment_by_id)
        if load_kg > vehicle.capacity_kg:
            errors.append(f"departure {departure_id} exceeds vehicle weight capacity")
        if vehicle.volume_capacity_l is not None:
            if any(shipment_by_id[item].volume_l is None for item in shipment_ids if item in shipment_by_id):
                errors.append(f"departure {departure_id} has missing shipment volume for a volume-limited vehicle")
            else:
                volume = sum(
                    shipment_by_id[item].volume_l or 0
                    for item in shipment_ids
                    if item in shipment_by_id
                )
                if volume > vehicle.volume_capacity_l:
                    errors.append(f"departure {departure_id} exceeds vehicle volume capacity")

    patterns: dict[str, list[str]] = {}
    for departure in selected_departures:
        patterns.setdefault(departure.pattern_id, []).append(departure.departure_id)
    if any(len(departure_ids) > 1 for departure_ids in patterns.values()):
        errors.append("mutually exclusive variants of one trip were selected together")

    for index, first in enumerate(selected_departures):
        for second in selected_departures[index + 1 :]:
            if first.vehicle_id != second.vehicle_id:
                continue
            first_use = TimeWindow(start=first.load_start, end=first.vehicle_release_at)
            second_use = TimeWindow(start=second.load_start, end=second.vehicle_release_at)
            if first_use.overlaps(second_use):
                errors.append(f"vehicle {first.vehicle_id} has overlapping departure commitments")
                continue
            earlier, later = sorted((first, second), key=lambda item: item.load_start)
            if earlier.destination_warehouse_id != later.origin_warehouse_id:
                errors.append(
                    f"vehicle {first.vehicle_id} has no confirmed reposition from "
                    f"{earlier.destination_warehouse_id} to {later.origin_warehouse_id}"
                )

    for warehouse_id, intervals in used_load_intervals.items():
        warehouse = warehouse_by_id[warehouse_id]
        if _exceeds_concurrency(intervals, warehouse.loading_docks):
            errors.append(f"loading dock capacity exceeded at warehouse {warehouse_id}")
    for warehouse_id, intervals in used_receive_intervals.items():
        warehouse = warehouse_by_id[warehouse_id]
        if _exceeds_concurrency(intervals, warehouse.receiving_docks):
            errors.append(f"receiving dock capacity exceeded at warehouse {warehouse_id}")

    cash_cost = 0
    change_penalty = 0
    service_penalty = 0
    on_time_count = 0
    late_count = 0
    unassigned_count = 0
    delivered_count = 0
    tardiness_total = 0
    assignment_by_shipment = {assignment.shipment_id: assignment for assignment in plan.assignments}
    for shipment in scenario.shipments:
        assignment = assignment_by_shipment.get(shipment.shipment_id)
        if assignment is None:
            continue
        if shipment.state == ShipmentState.DELIVERED:
            delivered_count += 1
            continue
        if assignment.departure_id is None:
            unassigned_count += 1
            service_penalty += scenario.cost_policy.unassigned_penalty(shipment.priority)
            continue
        departure = departure_by_id.get(assignment.departure_id)
        if departure is None:
            continue
        tardiness = max(0, int((departure.arrive_at - shipment.deadline_at).total_seconds() // 60))
        if tardiness:
            late_count += 1
            tardiness_total += tardiness
            service_penalty += scenario.cost_policy.late_penalty(shipment.priority)
            service_penalty += (
                tardiness * scenario.cost_policy.tardiness_rupees_per_minute
            )
        else:
            on_time_count += 1
        if (
            shipment.original_departure_id
            and shipment.original_departure_id != assignment.departure_id
        ):
            change_penalty += scenario.cost_policy.change_penalty_rupees

    for departure in selected_departures:
        if departure.action == DepartureAction.HOLD:
            cash_cost += (
                departure.hold_duration_minutes
                * scenario.cost_policy.hold_cost_rupees_per_minute
            )
        if departure.action == DepartureAction.SPARE:
            cash_cost += departure.activation_cost_rupees
    if cash_cost > scenario.operating_budget_rupees:
        errors.append("plan exceeds the operating budget")
    if cash_cost != plan.metrics.cash_cost_rupees:
        errors.append("reported cash cost does not match selected departures")
    expected_metrics = {
        "shipment_count": len(scenario.shipments),
        "on_time_count": on_time_count,
        "late_count": late_count,
        "unassigned_count": unassigned_count,
        "delivered_count": delivered_count,
        "total_tardiness_minutes": tardiness_total,
        "cash_cost_rupees": cash_cost,
        "service_penalty_rupees": service_penalty,
        "change_penalty_rupees": change_penalty,
        "budget_rupees": scenario.operating_budget_rupees,
    }
    for field, expected in expected_metrics.items():
        if getattr(plan.metrics, field) != expected:
            errors.append(f"reported metric {field} does not match the assignments")

    action_kinds = {departure.action for departure in selected_departures}
    if not action_kinds:
        expected_action = RecommendationAction.UNASSIGNED
    elif len(action_kinds) > 1:
        expected_action = RecommendationAction.COMBINED
    elif DepartureAction.SPARE in action_kinds:
        expected_action = RecommendationAction.SPARE
    elif DepartureAction.HOLD in action_kinds:
        expected_action = RecommendationAction.HOLD
    elif DepartureAction.ROLLOVER in action_kinds:
        expected_action = RecommendationAction.ROLLOVER
    else:
        expected_action = RecommendationAction.LEAVE
    if plan.recommended_action != expected_action:
        errors.append("recommended action does not match selected departures")
    if plan.objective_value != _objective_value(scenario, plan):
        errors.append("reported objective does not match the stated cost policy")

    reported_ids = [item.departure_id for item in selected_departures]
    if set(reported_ids) != selected_ids:
        errors.append("one or more selected departures could not be verified")

    return FeasibilityReport(is_feasible=not errors, violations=tuple(dict.fromkeys(errors)))


def assert_plan_feasible(scenario: LogisticsScenario, plan: RecoveryPlan) -> None:
    report = check_plan(scenario, plan)
    if not report.is_feasible:
        raise FeasibilityError(report.violations)


def _exceeds_concurrency(intervals: list[TimeWindow], capacity: int) -> bool:
    events: list[tuple[datetime, int]] = []
    for interval in intervals:
        events.append((interval.start, 1))
        events.append((interval.end, -1))
    count = 0
    for _, delta in sorted(events, key=lambda event: (event[0], event[1])):
        count += delta
        if count > capacity:
            return True
    return False


def _objective_value(scenario: LogisticsScenario, plan: RecoveryPlan) -> int:
    metrics = plan.metrics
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
