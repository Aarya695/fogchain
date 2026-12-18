from __future__ import annotations

import time
from datetime import timedelta

from fogchain.domain.models import (
    AlternativeKind,
    AlternativeStatus,
    BudgetFlipPoint,
    BudgetSensitivity,
    BudgetSensitivityPoint,
    DecisionComparison,
    DecisionFlipPoint,
    DelaySensitivity,
    DelaySensitivityPoint,
    DepartureAction,
    LogisticsScenario,
    RecoveryAlternative,
    RecoveryPlan,
    ServicePolicy,
    ShipmentState,
)
from fogchain.engine.baselines import (
    StrategyTimeoutError,
    hold_departure,
    leave_on_time,
    smart_heuristic,
    spare_recovery,
)
from fogchain.engine.optimizer import (
    NoFeasiblePlanError,
    SolverTimeoutError,
    solve_scenario,
)


def solve_with_fallback(
    scenario: LogisticsScenario,
    max_time_seconds: float = 5.0,
    deadline_monotonic: float | None = None,
) -> RecoveryPlan:
    """Use a deterministic bounded heuristic only when CP-SAT times out."""
    solver_budget = max_time_seconds
    if deadline_monotonic is not None:
        remaining = deadline_monotonic - time.monotonic()
        if remaining <= 0:
            raise StrategyTimeoutError("no comparison time remains for CP-SAT")
        solver_budget = min(max_time_seconds, remaining * 0.75)
    try:
        return solve_scenario(
            scenario,
            max_time_seconds=solver_budget,
            deadline_monotonic=deadline_monotonic,
        )
    except SolverTimeoutError:
        if deadline_monotonic is not None and time.monotonic() >= deadline_monotonic:
            raise StrategyTimeoutError("CP-SAT exhausted the comparison deadline")
        fallback = smart_heuristic(
            scenario,
            max_schedule_patterns=500,
            deadline_monotonic=deadline_monotonic,
        )
        return fallback.model_copy(
            update={
                "solver_status": (
                    "FALLBACK_HEURISTIC_PARTIAL"
                    if fallback.solver_status == "HEURISTIC_TIMEOUT_PARTIAL"
                    else "FALLBACK_HEURISTIC"
                ),
                "explanation_codes": tuple(
                    dict.fromkeys((*fallback.explanation_codes, "solver_timeout_fallback"))
                ),
            }
        )


def compare_alternatives(
    scenario: LogisticsScenario,
    max_time_seconds: float = 2.0,
) -> DecisionComparison:
    """Compare alternatives within one wall-clock deadline, retaining honest partial results."""
    if not 0 < max_time_seconds <= 2:
        raise ValueError("comparison time budget must be greater than zero and at most 2 seconds")
    deadline = time.monotonic() + max_time_seconds
    options: list[RecoveryAlternative] = []
    strategies = (
        (AlternativeKind.LEAVE, leave_on_time),
        (AlternativeKind.HOLD, hold_departure),
        (AlternativeKind.SPARE, spare_recovery),
        (AlternativeKind.SMART_HEURISTIC, None),
        (AlternativeKind.CP_SAT, None),
    )
    # Give the unrestricted solver the first half, then share the remainder.
    # Keep display order independent of execution order.
    execution_order = (strategies[-1], *strategies[:-1])
    for index, (kind, strategy) in enumerate(execution_order):
        permitted_actions = _permitted_actions(kind, scenario)
        now = time.monotonic()
        share = 0.5 if index == 0 else 1 / (len(strategies) - index)
        strategy_deadline = min(deadline, now + (deadline - now) * share)
        remaining = strategy_deadline - now
        if remaining <= 0:
            options.append(_timed_out_alternative(kind, permitted_actions))
            continue
        try:
            if strategy is not None:
                plan = strategy(
                    scenario,
                    max_time_seconds=remaining,
                    deadline_monotonic=strategy_deadline,
                )
            elif kind == AlternativeKind.SMART_HEURISTIC:
                plan = smart_heuristic(scenario, deadline_monotonic=strategy_deadline)
            else:
                plan = solve_with_fallback(
                    scenario,
                    max_time_seconds=remaining,
                    deadline_monotonic=strategy_deadline,
                )
        except (SolverTimeoutError, StrategyTimeoutError):
            options.append(_timed_out_alternative(kind, permitted_actions))
            continue
        except NoFeasiblePlanError as error:
            options.append(
                RecoveryAlternative(
                    kind=kind,
                    status=AlternativeStatus.UNAVAILABLE,
                    available=False,
                    permitted_actions=permitted_actions,
                    solver_status="INFEASIBLE",
                    unavailable_reason=_infeasible_reason(kind, scenario, str(error)),
                )
            )
            continue
        options.append(_available_alternative(kind, permitted_actions, scenario, plan))

    order = [kind for kind, _ in strategies]
    options.sort(key=lambda option: order.index(option.kind))
    cp_alternative = next(
        option for option in options if option.kind == AlternativeKind.CP_SAT
    )
    # A timeout incumbent can be worse than a restricted solution.
    recommended = None
    if cp_alternative.plan is not None:
        recommended = min(
            (option for option in options if option.plan is not None),
            key=lambda option: (option.plan.objective_value, option.kind != AlternativeKind.CP_SAT),
        )
    return DecisionComparison(
        scenario_id=scenario.scenario_id,
        scenario_version=scenario.state_version,
        estimated_delay_minutes=scenario.disruption.estimated_delay_minutes,
        budget_rupees=scenario.operating_budget_rupees,
        recommended_plan_id=recommended.plan.plan_id if recommended else None,
        recommended_alternative_kind=recommended.kind if recommended else None,
        alternatives=tuple(options),
        provenance=scenario.provenance,
        is_complete=all(
            not option.timed_out for option in options
        ),
    )


def _permitted_actions(
    kind: AlternativeKind,
    scenario: LogisticsScenario,
) -> tuple[DepartureAction, ...]:
    if kind == AlternativeKind.LEAVE:
        actions = {DepartureAction.LEAVE}
    elif kind == AlternativeKind.HOLD:
        actions = {DepartureAction.LEAVE, DepartureAction.HOLD}
    elif kind == AlternativeKind.SPARE:
        actions = {DepartureAction.LEAVE, DepartureAction.SPARE}
    else:
        actions = {
            departure.action for departure in scenario.departures if departure.permitted
        }
    return tuple(sorted(actions, key=lambda action: action.value))


def _available_alternative(
    kind: AlternativeKind,
    permitted_actions: tuple[DepartureAction, ...],
    scenario: LogisticsScenario,
    plan: RecoveryPlan,
) -> RecoveryAlternative:
    departures = {item.departure_id: item for item in scenario.departures}
    executed_actions = tuple(
        sorted(
            {
                departures[departure_id].action
                for departure_id in plan.selected_departure_ids
            },
            key=lambda action: action.value,
        )
    )
    return RecoveryAlternative(
        kind=kind,
        status=AlternativeStatus.AVAILABLE,
        available=True,
        permitted_actions=permitted_actions,
        executed_actions=executed_actions,
        solver_status=plan.solver_status,
        timed_out=(
            plan.solver_status in {
                "FEASIBLE",
                "HEURISTIC_TIMEOUT_PARTIAL",
                "FALLBACK_HEURISTIC",
                "FALLBACK_HEURISTIC_PARTIAL",
            }
        ),
        is_fresh=plan.scenario_version == scenario.state_version,
        approval_eligible=False,
        plan=plan,
    )


def _timed_out_alternative(
    kind: AlternativeKind,
    permitted_actions: tuple[DepartureAction, ...],
) -> RecoveryAlternative:
    return RecoveryAlternative(
        kind=kind,
        status=AlternativeStatus.TIMEOUT,
        available=None,
        permitted_actions=permitted_actions,
        solver_status="TIMEOUT",
        timed_out=True,
        unavailable_reason="Strategy exceeded the shared comparison wall-clock budget.",
    )


def _infeasible_reason(
    kind: AlternativeKind,
    scenario: LogisticsScenario,
    solver_message: str,
) -> str:
    required_action = {
        AlternativeKind.LEAVE: DepartureAction.LEAVE,
        AlternativeKind.HOLD: DepartureAction.HOLD,
        AlternativeKind.SPARE: DepartureAction.SPARE,
    }.get(kind)
    if required_action is not None:
        candidates = [
            departure
            for departure in scenario.departures
            if departure.permitted and departure.action == required_action
        ]
        if not candidates:
            if required_action == DepartureAction.SPARE:
                return "No permitted departure exists for the confirmed spare in this scenario."
            return f"No permitted {required_action.value} departure exists in this scenario."
        costs = [
            (
                departure.hold_duration_minutes
                * scenario.cost_policy.hold_cost_rupees_per_minute
                if required_action == DepartureAction.HOLD
                else departure.activation_cost_rupees
                if required_action == DepartureAction.SPARE
                else 0
            )
            for departure in candidates
        ]
        minimum_cost = min(costs)
        if minimum_cost > scenario.operating_budget_rupees:
            return (
                f"The least expensive permitted {required_action.value} departure costs "
                f"{minimum_cost} rupees, exceeding the {scenario.operating_budget_rupees} "
                "rupee operating budget."
            )
    return f"No feasible plan could execute this alternative: {solver_message}"


def solve_selected_alternative(
    scenario: LogisticsScenario,
    kind: AlternativeKind,
    max_time_seconds: float,
) -> RecoveryPlan:
    deadline = time.monotonic() + max_time_seconds
    if kind == AlternativeKind.LEAVE:
        return leave_on_time(scenario, max_time_seconds, deadline)
    if kind == AlternativeKind.HOLD:
        return hold_departure(scenario, max_time_seconds, deadline)
    if kind == AlternativeKind.SPARE:
        return spare_recovery(scenario, max_time_seconds, deadline)
    if kind == AlternativeKind.SMART_HEURISTIC:
        return smart_heuristic(
            scenario,
            deadline_monotonic=deadline,
        )
    return solve_with_fallback(scenario, max_time_seconds, deadline)


def scenario_with_estimated_delay(
    scenario: LogisticsScenario,
    estimated_delay_minutes: int,
) -> LogisticsScenario:
    return scenario_with_inputs(scenario, estimated_delay_minutes=estimated_delay_minutes)


def scenario_with_budget(scenario: LogisticsScenario, budget_rupees: int) -> LogisticsScenario:
    return scenario_with_inputs(scenario, budget_rupees=budget_rupees)


def scenario_with_inputs(
    scenario: LogisticsScenario,
    estimated_delay_minutes: int | None = None,
    budget_rupees: int | None = None,
    policy: ServicePolicy | None = None,
) -> LogisticsScenario:
    delay = (
        scenario.disruption.estimated_delay_minutes
        if estimated_delay_minutes is None
        else estimated_delay_minutes
    )
    budget = scenario.operating_budget_rupees if budget_rupees is None else budget_rupees
    selected_policy = scenario.cost_policy.policy if policy is None else policy
    if not 0 <= delay <= 1_440:
        raise ValueError("estimated delay must be between 0 and 1440 minutes")
    if not 0 <= budget <= 100_000_000:
        raise ValueError("budget must be between 0 and 100000000 rupees")

    changed = (
        delay != scenario.disruption.estimated_delay_minutes
        or budget != scenario.operating_budget_rupees
        or selected_policy != scenario.cost_policy.policy
    )
    if not changed:
        return scenario

    shipments = scenario.shipments
    if delay != scenario.disruption.estimated_delay_minutes:
        ready_at = scenario.disruption.scheduled_arrival_at + timedelta(
            minutes=delay + scenario.disruption.transfer_minutes
        )
        shipments = tuple(
            shipment.model_copy(update={"estimated_ready_at": ready_at})
            if shipment.state == ShipmentState.INBOUND
            and shipment.inbound_trip_id == scenario.disruption.affected_trip_id
            else shipment
            for shipment in scenario.shipments
        )
    updated = scenario.model_copy(
        update={
            "disruption": scenario.disruption.model_copy(
                update={"estimated_delay_minutes": delay}
            ),
            "shipments": shipments,
            "operating_budget_rupees": budget,
            "cost_policy": scenario.cost_policy.model_copy(update={"policy": selected_policy}),
            "state_version": scenario.state_version + 1,
        }
    )
    return LogisticsScenario.model_validate(updated.model_dump())


def compute_delay_sensitivity(
    scenario: LogisticsScenario,
    estimated_delays_minutes: tuple[int, ...] = tuple(range(0, 241, 15)),
    max_time_per_solve_seconds: float = 1.0,
) -> DelaySensitivity:
    if not estimated_delays_minutes or len(estimated_delays_minutes) > 17:
        raise ValueError("delay sensitivity accepts between 1 and 17 sampled points")
    delays = tuple(sorted(set(estimated_delays_minutes)))
    if len(delays) != len(estimated_delays_minutes):
        raise ValueError("sampled delays must be unique")
    points = []
    previous_action = None
    previous_delay = None
    flips = []
    for delay in delays:
        sample = scenario_with_estimated_delay(scenario, delay)
        plan = solve_with_fallback(sample, max_time_seconds=max_time_per_solve_seconds)
        points.append(
            DelaySensitivityPoint(
                estimated_delay_minutes=delay,
                recommended_action=plan.recommended_action,
                solver_status=plan.solver_status,
                plan=plan,
            )
        )
        if previous_action is not None and previous_action != plan.recommended_action:
            flips.append(
                DecisionFlipPoint(
                    from_action=previous_action,
                    to_action=plan.recommended_action,
                    lower_delay_minutes=previous_delay,
                    upper_delay_minutes=delay,
                )
            )
        previous_action = plan.recommended_action
        previous_delay = delay
    return DelaySensitivity(
        scenario_id=scenario.scenario_id,
        scenario_version=scenario.state_version,
        policy=scenario.cost_policy.policy,
        budget_rupees=scenario.operating_budget_rupees,
        points=tuple(points),
        flip_points=tuple(flips),
    )


def compute_budget_sensitivity(
    scenario: LogisticsScenario,
    budgets_rupees: tuple[int, ...] = (0, 1_800, 3_600),
    max_time_per_solve_seconds: float = 1.0,
) -> BudgetSensitivity:
    if not budgets_rupees or len(budgets_rupees) > 10:
        raise ValueError("budget sensitivity accepts between 1 and 10 sampled values")
    budgets = tuple(sorted(set(budgets_rupees)))
    if len(budgets) != len(budgets_rupees):
        raise ValueError("sampled budgets must be unique")
    points = []
    for budget in budgets:
        sample = scenario_with_budget(scenario, budget)
        plan = solve_with_fallback(sample, max_time_seconds=max_time_per_solve_seconds)
        points.append(
            BudgetSensitivityPoint(
                budget_rupees=budget,
                recommended_action=plan.recommended_action,
                solver_status=plan.solver_status,
                plan=plan,
            )
        )
    nondominated = []
    for candidate in points:
        candidate_metrics = candidate.plan.metrics
        is_dominated = any(
            other.budget_rupees != candidate.budget_rupees
            and other.plan.metrics.cash_cost_rupees <= candidate_metrics.cash_cost_rupees
            and other.plan.metrics.service_penalty_rupees
            <= candidate_metrics.service_penalty_rupees
            and (
                other.plan.metrics.cash_cost_rupees < candidate_metrics.cash_cost_rupees
                or other.plan.metrics.service_penalty_rupees
                < candidate_metrics.service_penalty_rupees
            )
            for other in points
        )
        nondominated.append(candidate.model_copy(update={"dominated": is_dominated}))
    flips = tuple(
        BudgetFlipPoint(
            from_action=lower.recommended_action,
            to_action=upper.recommended_action,
            lower_budget_rupees=lower.budget_rupees,
            upper_budget_rupees=upper.budget_rupees,
        )
        for lower, upper in zip(nondominated, nondominated[1:])
        if lower.recommended_action != upper.recommended_action
    )
    return BudgetSensitivity(
        scenario_id=scenario.scenario_id,
        scenario_version=scenario.state_version,
        policy=scenario.cost_policy.policy,
        points=tuple(nondominated),
        flip_points=flips,
    )

