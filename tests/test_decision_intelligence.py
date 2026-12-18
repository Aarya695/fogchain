import time

from fogchain.domain.models import VehicleStatus
from fogchain.engine.decision import (
    compare_alternatives,
    compute_budget_sensitivity,
    compute_delay_sensitivity,
    scenario_with_estimated_delay,
    solve_with_fallback,
)
from fogchain.engine.optimizer import SolverTimeoutError, solve_scenario
from fogchain.engine.replay import evaluate_realized_outcome
from fogchain.scenarios.canonical import canonical_fixture, canonical_scenario


def test_delay_input_updates_estimated_readiness_without_truth() -> None:
    scenario = canonical_scenario(estimated_delay_minutes=120)
    delayed = scenario_with_estimated_delay(scenario, 150)
    inbound = next(item for item in delayed.shipments if item.shipment_id == "URGENT-01")

    assert delayed.disruption.estimated_delay_minutes == 150
    assert inbound.estimated_ready_at.hour == 11
    assert inbound.estimated_ready_at.minute == 15
    assert not hasattr(delayed.disruption, "realized_delay_minutes")


def test_severe_estimate_keeps_late_ready_cargo_explicitly_unassigned() -> None:
    scenario = scenario_with_estimated_delay(canonical_scenario(), 1_440)
    plan = solve_with_fallback(scenario, max_time_seconds=1)

    assert plan.checked
    assert plan.metrics.unassigned_count == 20
    assert all(
        assignment.unassigned_reason.value == "cargo_not_ready"
        for assignment in plan.assignments
        if assignment.shipment_id.startswith(("URGENT-", "STANDARD-"))
    )


def test_delay_sensitivity_reports_sampled_flip_bracket() -> None:
    sensitivity = compute_delay_sensitivity(
        canonical_scenario(),
        estimated_delays_minutes=(0, 120),
        max_time_per_solve_seconds=1,
    )

    assert len(sensitivity.points) == 2
    assert sensitivity.points[0].recommended_action.value == "leave"
    assert sensitivity.points[1].recommended_action.value == "combined"
    assert len(sensitivity.flip_points) == 1
    assert (
        sensitivity.flip_points[0].lower_delay_minutes,
        sensitivity.flip_points[0].upper_delay_minutes,
    ) == (0, 120)


def test_budget_sensitivity_recomputes_actual_plans() -> None:
    sensitivity = compute_budget_sensitivity(
        canonical_scenario(),
        budgets_rupees=(0, 1_800),
        max_time_per_solve_seconds=1,
    )

    assert [point.budget_rupees for point in sensitivity.points] == [0, 1_800]
    assert all(point.solver_status == "OPTIMAL" for point in sensitivity.points)
    assert sensitivity.points[0].plan.metrics.cash_cost_rupees <= 0
    assert sensitivity.points[1].plan.metrics.cash_cost_rupees == 1_800
    assert any(not point.dominated for point in sensitivity.points)
    assert len(sensitivity.flip_points) == 1
    assert (
        sensitivity.flip_points[0].lower_budget_rupees,
        sensitivity.flip_points[0].upper_budget_rupees,
    ) == (0, 1_800)


def test_full_sensitivity_grids_report_every_adjacent_action_transition() -> None:
    scenario = canonical_scenario(estimated_delay_minutes=120)
    delays = tuple(range(0, 241, 15))
    budgets = (0, 300, 600, 900, 1_200, 1_500, 1_800, 2_100, 2_400, 3_000)

    delay_result = compute_delay_sensitivity(
        scenario,
        estimated_delays_minutes=delays,
        max_time_per_solve_seconds=1,
    )
    budget_result = compute_budget_sensitivity(
        scenario,
        budgets_rupees=budgets,
        max_time_per_solve_seconds=1,
    )

    assert tuple(point.estimated_delay_minutes for point in delay_result.points) == delays
    assert tuple(point.budget_rupees for point in budget_result.points) == budgets
    assert all(point.solver_status == "OPTIMAL" for point in delay_result.points)
    assert all(point.solver_status == "OPTIMAL" for point in budget_result.points)
    assert tuple(
        (
            flip.lower_delay_minutes,
            flip.upper_delay_minutes,
            flip.from_action,
            flip.to_action,
        )
        for flip in delay_result.flip_points
    ) == tuple(
        (
            lower.estimated_delay_minutes,
            upper.estimated_delay_minutes,
            lower.recommended_action,
            upper.recommended_action,
        )
        for lower, upper in zip(delay_result.points, delay_result.points[1:])
        if lower.recommended_action != upper.recommended_action
    )
    assert tuple(
        (
            flip.lower_budget_rupees,
            flip.upper_budget_rupees,
            flip.from_action,
            flip.to_action,
        )
        for flip in budget_result.flip_points
    ) == tuple(
        (
            lower.budget_rupees,
            upper.budget_rupees,
            lower.recommended_action,
            upper.recommended_action,
        )
        for lower, upper in zip(budget_result.points, budget_result.points[1:])
        if lower.recommended_action != upper.recommended_action
    )
    assert delay_result.flip_points
    assert budget_result.flip_points


def test_comparison_explains_unavailable_spare() -> None:
    scenario = canonical_scenario()
    scenario_without_spare = scenario.model_copy(
        update={
            "vehicles": tuple(
                vehicle.model_copy(update={"status": VehicleStatus.UNAVAILABLE})
                if vehicle.vehicle_id == "TRUCK-SPARE-CONFIRMED"
                else vehicle
                for vehicle in scenario.vehicles
            ),
            "departures": tuple(
                departure
                for departure in scenario.departures
                if departure.vehicle_id != "TRUCK-SPARE-CONFIRMED"
            ),
        }
    )

    comparison = compare_alternatives(scenario_without_spare, max_time_seconds=1)

    spare = next(option for option in comparison.alternatives if option.kind.value == "spare")
    assert not spare.available
    assert "confirmed spare" in spare.unavailable_reason
    assert comparison.recommended_plan_id


def test_comparison_marks_strategies_that_exceed_shared_deadline_as_partial() -> None:
    comparison = compare_alternatives(
        canonical_scenario(),
        max_time_seconds=0.000001,
    )

    assert comparison.is_complete is False
    assert any(option.timed_out for option in comparison.alternatives)
    assert all(
        option.plan is None or option.plan.checked
        for option in comparison.alternatives
    )


def test_realized_delay_is_applied_only_during_replay() -> None:
    fixture = canonical_fixture(
        estimated_delay_minutes=120,
        realized_delay_minutes=150,
    )
    plan = solve_scenario(fixture.planning)
    result = evaluate_realized_outcome(fixture.planning, plan, fixture.evaluation_truth)

    assert plan.metrics.on_time_count == 25
    assert result.metrics.on_time_count == 10
    assert result.metrics.unassigned_count == 20
    assert result.metrics.realized_delay_minutes == 150
    assert fixture.planning.disruption.estimated_delay_minutes == 120


def test_timeout_uses_deterministic_checked_fallback(monkeypatch) -> None:
    def timeout(*args, **kwargs):
        raise SolverTimeoutError("test-only solver timeout")

    monkeypatch.setattr("fogchain.engine.decision.solve_scenario", timeout)
    first = solve_with_fallback(canonical_scenario(), max_time_seconds=0.1)
    second = solve_with_fallback(canonical_scenario(), max_time_seconds=0.1)
    bounded = solve_with_fallback(
        canonical_scenario(),
        max_time_seconds=1,
        deadline_monotonic=time.monotonic() + 1,
    )

    assert first.checked
    assert first.solver_status == "FALLBACK_HEURISTIC"
    assert "solver_timeout_fallback" in first.explanation_codes
    assert first.plan_id == second.plan_id
    assert bounded.checked
    assert bounded.solver_status == "FALLBACK_HEURISTIC"


def test_expensive_heuristic_cannot_starve_optimizer(monkeypatch):
    from fogchain.engine import decision
    from fogchain.engine.baselines import StrategyTimeoutError

    observed = []
    solve = decision.solve_with_fallback

    def observe(*args, **kwargs):
        observed.append("optimizer")
        return solve(*args, **kwargs)

    def timeout(*args, **kwargs):
        observed.append("heuristic")
        raise StrategyTimeoutError()

    monkeypatch.setattr(decision, "solve_with_fallback", observe)
    monkeypatch.setattr(decision, "smart_heuristic", timeout)
    comparison = compare_alternatives(canonical_scenario())
    assert observed == ["optimizer", "heuristic"]
    assert not comparison.is_complete
    assert comparison.recommended_alternative_kind == "cp_sat"
    assert comparison.alternatives[-1].plan.checked
    assert comparison.alternatives[-2].available is None
