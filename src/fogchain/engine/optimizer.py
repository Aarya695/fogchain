from __future__ import annotations

import time
from collections import defaultdict
from datetime import datetime, timezone
from typing import Iterable

from ortools.sat.python import cp_model

from fogchain.domain.models import (
    DepartureAction,
    LogisticsScenario,
    RecoveryPlan,
    ServicePolicy,
    Shipment,
    ShipmentAssignment,
    ShipmentState,
    UnassignedReason,
)
from fogchain.engine.candidates import CandidateSet, generate_candidates
from fogchain.engine.checker import FeasibilityError, assert_plan_feasible
from fogchain.engine.metrics import build_recovery_plan, unassigned_assignment


class NoFeasiblePlanError(RuntimeError):
    pass


class SolverTimeoutError(NoFeasiblePlanError):
    pass


def _minute(timestamp: datetime) -> int:
    return int(timestamp.timestamp() // 60)


def _unassigned_reason(
    scenario: LogisticsScenario,
    candidates: CandidateSet,
    shipment: Shipment,
    chosen_ids: set[str],
    assigned_departure_by_shipment: dict[str, str],
    spent: int,
) -> UnassignedReason:
    reasons = candidates.ineligibility_reason_by_shipment.get(shipment.shipment_id, ())
    if reasons:
        return reasons[0]
    compatible = [
        departure
        for departure in candidates.departures
        if departure.departure_id
        in candidates.eligible_departures_for(shipment.shipment_id)
    ]
    if not compatible:
        return UnassignedReason.NO_ELIGIBLE_SLOT
    for departure in compatible:
        if departure.departure_id in chosen_ids:
            vehicle = next(
                item for item in scenario.vehicles if item.vehicle_id == departure.vehicle_id
            )
            assigned_load = sum(
                item.weight_kg
                for item in scenario.shipments
                if assigned_departure_by_shipment.get(item.shipment_id)
                == departure.departure_id
            )
            if assigned_load + shipment.weight_kg > vehicle.capacity_kg:
                return UnassignedReason.FULL_VEHICLE
    remaining = max(0, scenario.operating_budget_rupees - spent)
    if all(
        departure.activation_cost_rupees > remaining
        or (
            departure.action == DepartureAction.HOLD
            and departure.incremental_hold_cost_rupees > remaining
        )
        for departure in compatible
    ):
        return UnassignedReason.BUDGET_LIMIT
    return UnassignedReason.SERVICE_COST_TRADEOFF


def _cash_expression(
    model: cp_model.CpModel,
    departure_vars: dict[str, cp_model.IntVar],
    departures: dict[str, object],
    scenario: LogisticsScenario,
) -> cp_model.LinearExpr:
    terms = []
    for departure_id, variable in departure_vars.items():
        departure = departures[departure_id]
        if departure.action == DepartureAction.HOLD:
            amount = (
                departure.hold_duration_minutes
                * scenario.cost_policy.hold_cost_rupees_per_minute
            )
        elif departure.action == DepartureAction.SPARE:
            amount = departure.activation_cost_rupees
        else:
            amount = 0
        if amount:
            terms.append(amount * variable)
    return sum(terms, 0)


def solve_scenario(
    scenario: LogisticsScenario,
    max_time_seconds: float = 5.0,
    allowed_actions: set[DepartureAction] | None = None,
) -> RecoveryPlan:
    """Solve a fixed-departure assignment problem and independently verify the plan."""
    if not 0 < max_time_seconds <= 30:
        raise ValueError("solver time limit must be greater than zero and at most 30 seconds")
    candidate_set = generate_candidates(scenario, allowed_actions=allowed_actions)
    candidate_departures = candidate_set.departures
    departure_by_id = {item.departure_id: item for item in candidate_departures}
    shipment_by_id = {item.shipment_id: item for item in scenario.shipments}
    vehicle_by_id = {item.vehicle_id: item for item in scenario.vehicles}
    active_shipments = [
        shipment for shipment in scenario.shipments if shipment.state != ShipmentState.DELIVERED
    ]

    model = cp_model.CpModel()
    departure_vars = {
        departure.departure_id: model.new_bool_var(f"run_{departure.departure_id}")
        for departure in candidate_departures
    }
    assignment_vars: dict[tuple[str, str], cp_model.IntVar] = {}
    unassigned_vars: dict[str, cp_model.IntVar] = {}
    for shipment in active_shipments:
        eligible_departure_ids = candidate_set.eligible_departures_for(shipment.shipment_id)
        variables = []
        for departure_id in eligible_departure_ids:
            variable = model.new_bool_var(f"assign_{shipment.shipment_id}_{departure_id}")
            assignment_vars[(shipment.shipment_id, departure_id)] = variable
            variables.append(variable)
            model.add(variable <= departure_vars[departure_id])
        unassigned = model.new_bool_var(f"unassigned_{shipment.shipment_id}")
        unassigned_vars[shipment.shipment_id] = unassigned
        model.add(sum(variables, 0) + unassigned == 1)
        if shipment.locked_departure_id:
            fixed = assignment_vars.get(
                (shipment.shipment_id, shipment.locked_departure_id)
            )
            if fixed is None:
                raise NoFeasiblePlanError(
                    f"locked shipment {shipment.shipment_id} has no physically feasible "
                    f"departure {shipment.locked_departure_id}"
                )
            model.add(fixed == 1)
            model.add(unassigned == 0)

    for departure_id, run in departure_vars.items():
        assigned_to_departure = [
            variable
            for (shipment_id, assigned_departure_id), variable in assignment_vars.items()
            if assigned_departure_id == departure_id
        ]
        model.add(sum(assigned_to_departure, 0) >= run)

        departure = departure_by_id[departure_id]
        vehicle = vehicle_by_id[departure.vehicle_id]
        kg_terms = []
        volume_terms = []
        for (shipment_id, assigned_departure_id), variable in assignment_vars.items():
            if assigned_departure_id != departure_id:
                continue
            shipment = shipment_by_id[shipment_id]
            kg_terms.append(shipment.weight_kg * variable)
            if vehicle.volume_capacity_l is not None:
                if shipment.volume_l is None:
                    model.add(variable == 0)
                else:
                    volume_terms.append(shipment.volume_l * variable)
        model.add(sum(kg_terms, 0) <= vehicle.capacity_kg * run)
        if vehicle.volume_capacity_l is not None:
            model.add(sum(volume_terms, 0) <= vehicle.volume_capacity_l * run)

    patterns: dict[str, list[cp_model.IntVar]] = defaultdict(list)
    for departure in candidate_departures:
        patterns[departure.pattern_id].append(departure_vars[departure.departure_id])
    for variables in patterns.values():
        if len(variables) > 1:
            model.add(sum(variables) <= 1)

    for index, first in enumerate(candidate_departures):
        for second in candidate_departures[index + 1 :]:
            if first.vehicle_id != second.vehicle_id:
                continue
            if first.pattern_id == second.pattern_id:
                continue
            first_interval = (first.load_start, first.vehicle_release_at)
            second_interval = (second.load_start, second.vehicle_release_at)
            overlaps = first_interval[0] < second_interval[1] and second_interval[0] < first_interval[1]
            if overlaps:
                model.add(
                    departure_vars[first.departure_id] + departure_vars[second.departure_id]
                    <= 1
                )
                continue
            earlier, later = sorted((first, second), key=lambda item: item.load_start)
            if earlier.destination_warehouse_id != later.origin_warehouse_id:
                model.add(
                    departure_vars[first.departure_id] + departure_vars[second.departure_id]
                    <= 1
                )

    _add_dock_capacity_constraints(model, candidate_departures, departure_vars, scenario)

    cash_expr = _cash_expression(model, departure_vars, departure_by_id, scenario)
    model.add(cash_expr <= scenario.operating_budget_rupees)
    service_terms = []
    unassigned_terms = list(unassigned_vars.values())
    tardiness_terms = []
    change_terms = []
    for (shipment_id, departure_id), variable in assignment_vars.items():
        shipment = shipment_by_id[shipment_id]
        departure = departure_by_id[departure_id]
        tardiness = max(0, int((departure.arrive_at - shipment.deadline_at).total_seconds() // 60))
        if tardiness:
            service_terms.append(scenario.cost_policy.late_penalty(shipment.priority) * variable)
            if scenario.cost_policy.tardiness_rupees_per_minute:
                service_terms.append(
                    tardiness * scenario.cost_policy.tardiness_rupees_per_minute * variable
                )
            tardiness_terms.append(tardiness * variable)
        if (
            shipment.original_departure_id
            and shipment.original_departure_id != departure_id
            and scenario.cost_policy.change_penalty_rupees
        ):
            change_terms.append(scenario.cost_policy.change_penalty_rupees * variable)
    for shipment in active_shipments:
        unassigned = unassigned_vars[shipment.shipment_id]
        service_terms.append(
            scenario.cost_policy.unassigned_penalty(shipment.priority) * unassigned
        )
    service_expr = sum(service_terms, 0)
    tardiness_expr = sum(tardiness_terms, 0)
    unassigned_expr = sum(unassigned_terms, 0)
    change_expr = sum(change_terms, 0)

    if scenario.cost_policy.policy == ServicePolicy.SERVICE_FIRST:
        objectives: Iterable[cp_model.LinearExpr] = (
            service_expr,
            unassigned_expr,
            tardiness_expr,
            cash_expr + change_expr,
        )
    elif scenario.cost_policy.policy == ServicePolicy.ECONOMY:
        objectives = (
            cash_expr * 100
            + service_expr * scenario.cost_policy.economy_service_weight_percent
            + tardiness_expr,
        )
    else:
        objectives = (cash_expr + service_expr + change_expr,)

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = max_time_seconds
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = scenario.seed
    start = time.monotonic()
    final_status = cp_model.UNKNOWN
    for objective in objectives:
        remaining = max_time_seconds - (time.monotonic() - start)
        if remaining <= 0:
            break
        model.minimize(objective)
        solver.parameters.max_time_in_seconds = remaining
        status = solver.solve(model)
        if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            final_status = status
            break
        final_status = status
        if status != cp_model.OPTIMAL:
            break
        model.add(objective == int(round(solver.objective_value)))
    if final_status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        message = f"CP-SAT did not find a feasible plan: {solver.status_name(final_status)}"
        if final_status == cp_model.UNKNOWN:
            raise SolverTimeoutError(message)
        raise NoFeasiblePlanError(message)

    selected_ids = {
        departure_id
        for departure_id, variable in departure_vars.items()
        if solver.boolean_value(variable)
    }
    chosen_departures: dict[str, str] = {}
    for (shipment_id, departure_id), variable in assignment_vars.items():
        if solver.boolean_value(variable):
            chosen_departures[shipment_id] = departure_id

    current_spend = sum(
        (
            departure_by_id[departure_id].activation_cost_rupees
            if departure_by_id[departure_id].action == DepartureAction.SPARE
            else departure_by_id[departure_id].hold_duration_minutes
            * scenario.cost_policy.hold_cost_rupees_per_minute
            if departure_by_id[departure_id].action == DepartureAction.HOLD
            else 0
        )
        for departure_id in selected_ids
    )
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
        elif shipment.shipment_id in chosen_departures:
            assignments.append(
                ShipmentAssignment(
                    shipment_id=shipment.shipment_id,
                    departure_id=chosen_departures[shipment.shipment_id],
                    unassigned_reason=None,
                    shipment_state=shipment.state,
                )
            )
        else:
            reason = _unassigned_reason(
                scenario,
                candidate_set,
                shipment,
                selected_ids,
                chosen_departures,
                current_spend,
            )
            assignments.append(
                unassigned_assignment(shipment.shipment_id, reason, shipment.state)
            )

    status_name = solver.status_name(final_status)
    plan = build_recovery_plan(
        scenario,
        tuple(assignments),
        selected_ids,
        status_name,
    )
    try:
        assert_plan_feasible(scenario, plan)
    except FeasibilityError as error:
        raise NoFeasiblePlanError(
            "solver returned a plan rejected by the independent checker: "
            + "; ".join(error.violations)
        ) from error
    return plan.model_copy(update={"checked": True})


def _add_dock_capacity_constraints(
    model: cp_model.CpModel,
    departures: tuple,
    departure_vars: dict[str, cp_model.IntVar],
    scenario: LogisticsScenario,
) -> None:
    warehouses = {warehouse.warehouse_id: warehouse for warehouse in scenario.warehouses}
    loading_intervals: dict[str, list[cp_model.IntervalVar]] = defaultdict(list)
    receiving_intervals: dict[str, list[cp_model.IntervalVar]] = defaultdict(list)
    for departure in departures:
        run = departure_vars[departure.departure_id]
        load_start = _minute(departure.load_start)
        load_duration = int((departure.load_end - departure.load_start).total_seconds() // 60)
        load_end = _minute(departure.load_end)
        if load_duration > 0:
            loading_intervals[departure.origin_warehouse_id].append(
                model.new_optional_interval_var(
                    load_start,
                    load_duration,
                    load_end,
                    run,
                    f"load_dock_{departure.departure_id}",
                )
            )
        receive_duration = departure.receiving_unload_minutes
        if receive_duration > 0:
            receive_start = _minute(departure.arrive_at)
            receive_end = receive_start + receive_duration
            receiving_intervals[departure.destination_warehouse_id].append(
                model.new_optional_interval_var(
                    receive_start,
                    receive_duration,
                    receive_end,
                    run,
                    f"receive_dock_{departure.departure_id}",
                )
            )
    for warehouse_id, intervals in loading_intervals.items():
        model.add_cumulative(
            intervals,
            [1] * len(intervals),
            warehouses[warehouse_id].loading_docks,
        )
    for warehouse_id, intervals in receiving_intervals.items():
        model.add_cumulative(
            intervals,
            [1] * len(intervals),
            warehouses[warehouse_id].receiving_docks,
        )
