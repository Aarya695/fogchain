from fogchain.evaluation.benchmark import (
    generate_benchmark_cohort,
    run_paired_benchmark,
)
from fogchain.scenarios.canonical import canonical_scenario


def test_benchmark_cohort_varies_operational_inputs_reproducibly() -> None:
    first = generate_benchmark_cohort(count=30, base_seed=7_000)
    repeated = generate_benchmark_cohort(count=30, base_seed=7_000)

    assert len(first) == 30
    assert [scenario.model_dump_json() for scenario, _ in first] == [
        scenario.model_dump_json() for scenario, _ in repeated
    ]
    assert len({scenario.scenario_id for scenario, _ in first}) == 30
    assert len({scenario.disruption.estimated_delay_minutes for scenario, _ in first}) > 1
    assert {profile.budget_rupees for _, profile in first} >= {0, 900, 1_800, 3_000}
    assert {profile.confirmed_spares_available for _, profile in first} == {True, False}
    assert {profile.loading_docks_at_origin for _, profile in first} == {1, 2}
    assert {profile.deadline_shift_minutes for _, profile in first} == {-60, 0, 60}
    assert any(profile.available_regular_vehicles == 3 for _, profile in first)


def test_paired_benchmark_counts_only_independently_feasible_comparisons() -> None:
    report = run_paired_benchmark(
        (canonical_scenario(),),
        max_time_seconds=1,
        baseline_names=("smart_heuristic",),
    )

    assert report.scenarios == 1
    assert report.cp_sat_feasible_count == 1
    assert report.cp_sat_failure_count == 0
    assert report.feasibility_violations_by_strategy == {
        "cp_sat": 0,
        "smart_heuristic": 0,
    }
    comparison = report.strategy_comparisons[0]
    assert comparison.compared_cases == 1
    assert comparison.both_feasible_objective_comparisons == 1
    assert len(report.strategy_runtimes) == 2
