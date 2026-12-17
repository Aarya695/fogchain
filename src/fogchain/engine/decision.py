from __future__ import annotations

from datetime import timedelta

from fogchain.domain.models import (
    AlternativeKind,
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
    hold_departure,
    leave_on_time,
    smart_heuristic,
    spare_recovery,
)
from fogchain.engine.candidates import generate_candidates
from fogchain.engine.optimizer import (
    NoFeasiblePlanError,
    SolverTimeoutError,
    solve_scenario,
)


def solve_with_fallback(
    scenario: LogisticsScenario,
    max_time_seconds: float = 5.0,
) -> RecoveryPlan:
    """Use a deterministic bounded heuristic only when CP-SAT times out."""
    try:
        return solve_scenario(scenario, max_time_seconds=max_time_seconds)
    except SolverTimeoutError:
        fallback = smart_heuristic(scenario, max_schedule_patterns=500)
        return fallback.model_copy(
            update={
                "solver_status": "FALLBACK_HEURISTIC",
                "explanation_codes": tuple(
                    dict.fromkeys((*fallback.explanation_codes, "solver_timeout_fallback"))
                ),
            }
        )


def compare_alternatives(
    scenario: LogisticsScenario,
    max_time_seconds: float = 5.0,
) -> DecisionComparison:
    """Solve the operator alternatives and the common full candidate set."""
    options: list[RecoveryAlternative] = []
    strategies = (
        (AlternativeKind.LEAVE, {DepartureAction.LEAVE}, leave_on_time),
        (
            AlternativeKind.HOLD,
            {DepartureAction.LEAVE, DepartureAction.HOLD},
            hold_departure,
        ),
        (
            AlternativeKind.SPARE,
            {DepartureAction.LEAVE, DepartureAction.SPARE},
            spare_recovery,
        ),
    )
    for kind, allowed_actions, strategy in strategies:
        candidates = generate_candidates(scenario, allowed_actions)
        if kind == AlternativeKind.HOLD and not any(
            departure.action == DepartureAction.HOLD for departure in candidates.departures
        ):
            options.append(
                RecoveryAlternative(
                    kind=kind,
                    available=False,
                    unavailable_reason="No permitted hold departure is feasible for this scenario.",
                )
            )
            continue
        if kind == AlternativeKind.SPARE and not any(
            departure.action == DepartureAction.SPARE for departure in candidates.departures
        ):
            options.append(
                RecoveryAlternative(
                    kind=kind,
                    available=False,
                    unavailable_reason="No confirmed spare departure is available for this scenario.",
                )
            )
            continue
        options.append(
            RecoveryAlternative(
                kind=kind,
                available=True,
                plan=strategy(scenario, max_time_seconds=max_time_seconds),
            )
        )

    heuristic = smart_heuristic(scenario)
    options.append(
        RecoveryAlternative(
            kind=AlternativeKind.SMART_HEURISTIC,
            available=True,
            plan=heuristic,
        )
    )
    recommended = solve_with_fallback(scenario, max_time_seconds=max_time_seconds)
    options.append(
        RecoveryAlternative(
            kind=AlternativeKind.CP_SAT,
            available=True,
            plan=recommended,
        )
    )
    return DecisionComparison(
        scenario_id=scenario.scenario_id,
        scenario_version=scenario.state_version,
        estimated_delay_minutes=scenario.disruption.estimated_delay_minutes,
        budget_rupees=scenario.operating_budget_rupees,
        recommended_plan_id=recommended.plan_id,
        alternatives=tuple(options),
        provenance=scenario.provenance,
    )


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

