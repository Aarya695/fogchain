from __future__ import annotations

from itertools import islice, product
from math import prod
import time

from fogchain.domain.models import (
    DepartureAction,
    LogisticsScenario,
    RecoveryPlan,
    ShipmentAssignment,
    ShipmentState,
)
from fogchain.engine.candidates import explain_unassigned, generate_candidates, schedule_conflict
from fogchain.engine.checker import FeasibilityError, assert_plan_feasible
from fogchain.engine.metrics import build_recovery_plan, modeled_objective, unassigned_assignment
from fogchain.engine.optimizer import NoFeasiblePlanError, solve_scenario


class StrategyTimeoutError(TimeoutError):
    pass


def leave_on_time(
    scenario: LogisticsScenario,
    max_time_seconds: float = 5.0,
    deadline_monotonic: float | None = None,
) -> RecoveryPlan:
    return solve_scenario(
        scenario,
        max_time_seconds=max_time_seconds,
        allowed_actions={DepartureAction.LEAVE},
        required_actions={DepartureAction.LEAVE},
        deadline_monotonic=deadline_monotonic,
    )


def hold_departure(
    scenario: LogisticsScenario,
    max_time_seconds: float = 5.0,
    deadline_monotonic: float | None = None,
) -> RecoveryPlan:
    return solve_scenario(
        scenario,
        max_time_seconds=max_time_seconds,
        allowed_actions={DepartureAction.LEAVE, DepartureAction.HOLD},
        required_actions={DepartureAction.HOLD},
        deadline_monotonic=deadline_monotonic,
    )


def spare_recovery(
    scenario: LogisticsScenario,
    max_time_seconds: float = 5.0,
    deadline_monotonic: float | None = None,
) -> RecoveryPlan:
    return solve_scenario(
        scenario,
        max_time_seconds=max_time_seconds,
        allowed_actions={DepartureAction.LEAVE, DepartureAction.SPARE},
        required_actions={DepartureAction.SPARE},
        deadline_monotonic=deadline_monotonic,
    )


def smart_heuristic(
    scenario: LogisticsScenario,
    max_schedule_patterns: int = 5_000,
    required_actions: set[DepartureAction] | None = None,
    deadline_monotonic: float | None = None,
) -> RecoveryPlan:
    """Enumerate bounded schedule patterns, greedily assign, and score feasible plans."""
    if max_schedule_patterns < 1:
        raise ValueError("max_schedule_patterns must be positive")
    candidate_set = generate_candidates(scenario)
    eligible_by_shipment = {
        s.shipment_id: set(candidate_set.eligible_departures_for(s.shipment_id))
        for s in scenario.shipments
    }
    pattern_options: dict[str, list[str | None]] = {}
    departure_by_id = {item.departure_id: item for item in candidate_set.departures}
    for departure in candidate_set.departures:
        pattern_options.setdefault(departure.pattern_id, [None]).append(departure.departure_id)
    option_lists = [tuple(options) for _, options in sorted(pattern_options.items())]
    total_combinations = prod(len(options) for options in option_lists)
    bounded = total_combinations > max_schedule_patterns
    timed_out = False
    best: RecoveryPlan | None = None
    best_score: tuple[int, str] | None = None

    for combination in islice(product(*option_lists), max_schedule_patterns):
        if deadline_monotonic is not None and time.monotonic() >= deadline_monotonic:
            timed_out = True
            break
        selected = {
            departure_id for departure_id in combination if departure_id is not None
        }
        selected_departures = [departure_by_id[item] for item in selected]
        selected_actions = {item.action for item in selected_departures}
        if required_actions and not required_actions.issubset(selected_actions):
            continue
        if schedule_conflict(selected_departures, scenario) is not None:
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
            if deadline_monotonic is not None and time.monotonic() >= deadline_monotonic:
                timed_out = True
                break
            eligible = [
                departure_by_id[departure_id]
                for departure_id in selected
                if departure_id in eligible_by_shipment[shipment.shipment_id]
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
        if timed_out:
            break
        if failed_locked:
            continue

        used_departures = set(assignments_by_shipment.values())
        used_actions = {
            departure_by_id[item].action for item in used_departures
        }
        if required_actions and not required_actions.issubset(used_actions):
            continue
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
                        explain_unassigned(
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
        if timed_out:
            raise StrategyTimeoutError("smart heuristic exceeded the comparison deadline")
        raise NoFeasiblePlanError(
            "smart heuristic could not produce a plan accepted by the independent checker"
        )
    if timed_out:
        best = best.model_copy(update={"solver_status": "HEURISTIC_TIMEOUT_PARTIAL"})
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
