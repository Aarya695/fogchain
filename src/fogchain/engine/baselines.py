from __future__ import annotations

from itertools import islice, product
from datetime import timedelta
from math import prod

from fogchain.domain.models import (
    DepartureAction,
    LogisticsScenario,
    RecoveryPlan,
    Shipment,
    ShipmentAssignment,
    ShipmentState,
    UnassignedReason,
)
from fogchain.engine.candidates import CandidateSet, generate_candidates
from fogchain.engine.checker import FeasibilityError, assert_plan_feasible
from fogchain.engine.metrics import build_recovery_plan, modeled_objective, unassigned_assignment
from fogchain.engine.optimizer import solve_scenario


def leave_on_time(scenario: LogisticsScenario, max_time_seconds: float = 5.0) -> RecoveryPlan:
    return solve_scenario(
        scenario,
        max_time_seconds=max_time_seconds,
        allowed_actions={DepartureAction.LEAVE},
    )


def hold_departure(scenario: LogisticsScenario, max_time_seconds: float = 5.0) -> RecoveryPlan:
    return solve_scenario(
        scenario,
        max_time_seconds=max_time_seconds,
        allowed_actions={DepartureAction.LEAVE, DepartureAction.HOLD},
    )


def spare_recovery(scenario: LogisticsScenario, max_time_seconds: float = 5.0) -> RecoveryPlan:
    return solve_scenario(
        scenario,
        max_time_seconds=max_time_seconds,
        allowed_actions={DepartureAction.LEAVE, DepartureAction.SPARE},
    )


def smart_heuristic(
    scenario: LogisticsScenario,
    max_schedule_patterns: int = 5_000,
) -> RecoveryPlan:
    """Enumerate bounded schedule patterns, greedily assign, and score feasible plans."""
    if max_schedule_patterns < 1:
        raise ValueError("max_schedule_patterns must be positive")
    candidate_set = generate_candidates(scenario)
    pattern_options: dict[str, list[str | None]] = {}
    departure_by_id = {item.departure_id: item for item in candidate_set.departures}
    for departure in candidate_set.departures:
        pattern_options.setdefault(departure.pattern_id, [None]).append(departure.departure_id)
    option_lists = [tuple(options) for _, options in sorted(pattern_options.items())]
    total_combinations = prod(len(options) for options in option_lists)
    bounded = total_combinations > max_schedule_patterns
    best: RecoveryPlan | None = None
    best_score: tuple[int, str] | None = None

    for combination in islice(product(*option_lists), max_schedule_patterns):
        selected = {
            departure_id for departure_id in combination if departure_id is not None
        }
        selected_departures = [departure_by_id[item] for item in selected]
        if not _schedule_combination_is_compatible(selected_departures, scenario):
            continue
        assignments_by_shipment: dict[str, str] = {}
        load_kg: dict[str, int] = {}
        load_volume: dict[str, int] = {}
        selected_cost: dict[str, int] = {}
        ordered_shipments = sorted(
            (shipment for shipment in scenario.shipments if shipment.state != ShipmentState.DELIVERED),
            key=lambda item: (
                item.locked_departure_id is None,
                -item.priority,
                item.deadline_at,
                item.estimated_ready_at,
                item.shipment_id,
            ),
        )
        failed_locked = False
        for shipment in ordered_shipments:
            eligible = [
                departure_by_id[departure_id]
                for departure_id in selected
                if departure_id
                in candidate_set.eligible_departures_for(shipment.shipment_id)
            ]
            eligible.sort(
                key=lambda departure: (
                    departure.arrive_at,
                    departure.activation_cost_rupees
                    if departure.action == DepartureAction.SPARE
                    else departure.incremental_hold_cost_rupees,
                    departure.departure_id,
                )
            )
            assigned = False
            for departure in eligible:
                if shipment.locked_departure_id and departure.departure_id != shipment.locked_departure_id:
                    continue
                vehicle = next(
                    item for item in scenario.vehicles if item.vehicle_id == departure.vehicle_id
                )
                if load_kg.get(departure.departure_id, 0) + shipment.weight_kg > vehicle.capacity_kg:
                    continue
                if vehicle.volume_capacity_l is not None:
                    if shipment.volume_l is None:
                        continue
                    if (
                        load_volume.get(departure.departure_id, 0) + shipment.volume_l
                        > vehicle.volume_capacity_l
                    ):
                        continue
                activation_cost = _activation_cost(departure, scenario)
                added_cost = 0 if departure.departure_id in selected_cost else activation_cost
                if sum(selected_cost.values()) + added_cost > scenario.operating_budget_rupees:
                    continue
                assignments_by_shipment[shipment.shipment_id] = departure.departure_id
                load_kg[departure.departure_id] = (
                    load_kg.get(departure.departure_id, 0) + shipment.weight_kg
                )
                if shipment.volume_l is not None:
                    load_volume[departure.departure_id] = (
                        load_volume.get(departure.departure_id, 0) + shipment.volume_l
                    )
                selected_cost[departure.departure_id] = activation_cost
                assigned = True
                break
            if not assigned and shipment.locked_departure_id:
                failed_locked = True
                break
        if failed_locked:
            continue

        used_departures = set(assignments_by_shipment.values())
        spend = sum(selected_cost[item] for item in used_departures)
        assignments = []
        for shipment in scenario.shipments:
            if shipment.state == ShipmentState.DELIVERED:
                assignments.append(
                    ShipmentAssignment(
                        shipment_id=shipment.shipment_id,
                        departure_id=None,
                        unassigned_reason=None,
                        shipment_state=ShipmentState.DELIVERED,
                    )
                )
            elif shipment.shipment_id in assignments_by_shipment:
                assignments.append(
                    ShipmentAssignment(
                        shipment_id=shipment.shipment_id,
                        departure_id=assignments_by_shipment[shipment.shipment_id],
                        unassigned_reason=None,
                        shipment_state=shipment.state,
                    )
                )
            else:
                assignments.append(
                    unassigned_assignment(
                        shipment.shipment_id,
                        _reason_for_unassigned(
                            scenario,
                            candidate_set,
                            shipment,
                            used_departures,
                            assignments_by_shipment,
                            spend,
                        ),
                        shipment.state,
                    )
                )
        status = "HEURISTIC_BOUNDED" if bounded else "HEURISTIC"
        plan = build_recovery_plan(
            scenario,
            tuple(assignments),
            used_departures,
            status,
        )
        try:
            assert_plan_feasible(scenario, plan)
        except FeasibilityError:
            continue
        score = (modeled_objective(scenario, plan.metrics), plan.plan_id)
        if best_score is None or score < best_score:
            best, best_score = plan, score

    if best is None:
        raise RuntimeError("smart heuristic could not produce a plan accepted by the independent checker")
    return best.model_copy(update={"checked": True})


def _activation_cost(departure, scenario: LogisticsScenario) -> int:
    if departure.action == DepartureAction.SPARE:
        return departure.activation_cost_rupees
    if departure.action == DepartureAction.HOLD:
        return (
            departure.hold_duration_minutes
            * scenario.cost_policy.hold_cost_rupees_per_minute
        )
    return 0


def _reason_for_unassigned(
    scenario: LogisticsScenario,
    candidates: CandidateSet,
    shipment: Shipment,
    used_departures: set[str],
    assigned_departure_by_shipment: dict[str, str],
    spend: int,
) -> UnassignedReason:
    static_reasons = candidates.ineligibility_reason_by_shipment.get(shipment.shipment_id, ())
    if static_reasons:
        return static_reasons[0]
    compatible = candidates.eligible_departures_for(shipment.shipment_id)
    if not compatible:
        return UnassignedReason.NO_ELIGIBLE_SLOT
    vehicles = {item.vehicle_id: item for item in scenario.vehicles}
    selected_for_route = [
        departure
        for departure in candidates.departures
        if departure.departure_id in used_departures
        and departure.departure_id in compatible
    ]
    for departure in selected_for_route:
        vehicle = vehicles[departure.vehicle_id]
        assigned_weight = sum(
            item.weight_kg
            for item in scenario.shipments
            if assigned_departure_by_shipment.get(item.shipment_id) == departure.departure_id
        )
        if assigned_weight >= vehicle.capacity_kg:
            return UnassignedReason.FULL_VEHICLE
    if spend >= scenario.operating_budget_rupees:
        return UnassignedReason.BUDGET_LIMIT
    return UnassignedReason.SERVICE_COST_TRADEOFF


def _schedule_combination_is_compatible(selected_departures, scenario: LogisticsScenario) -> bool:
    for index, first in enumerate(selected_departures):
        for second in selected_departures[index + 1 :]:
            if first.vehicle_id != second.vehicle_id:
                continue
            first_overlaps = first.load_start < second.vehicle_release_at
            second_overlaps = second.load_start < first.vehicle_release_at
            if first_overlaps and second_overlaps:
                return False
            earlier, later = sorted((first, second), key=lambda item: item.load_start)
            if earlier.destination_warehouse_id != later.origin_warehouse_id:
                return False
    for attr, capacity_attr in (
        ("origin_warehouse_id", "loading_docks"),
        ("destination_warehouse_id", "receiving_docks"),
    ):
        groups: dict[str, list[tuple[object, object]]] = {}
        for departure in selected_departures:
            if attr == "origin_warehouse_id":
                interval = (departure.load_start, departure.load_end)
            else:
                interval = (
                    departure.arrive_at,
                    departure.arrive_at
                    + timedelta(minutes=departure.receiving_unload_minutes),
                )
            groups.setdefault(getattr(departure, attr), []).append(interval)
        warehouses = {item.warehouse_id: item for item in scenario.warehouses}
        for warehouse_id, intervals in groups.items():
            capacity = getattr(warehouses[warehouse_id], capacity_attr)
            points = sorted(
                [(start, 1) for start, end in intervals]
                + [(end, -1) for start, end in intervals]
            )
            active = 0
            for _, delta in points:
                active += delta
                if active > capacity:
                    return False
    return True
