from __future__ import annotations

import argparse
import json
import time
from collections import defaultdict
from typing import Callable

from pydantic import BaseModel, ConfigDict, Field

from fogchain.domain.models import LogisticsScenario, RecoveryPlan
from fogchain.engine.baselines import (
    hold_departure,
    leave_on_time,
    smart_heuristic,
    spare_recovery,
)
from fogchain.engine.checker import check_plan
from fogchain.engine.optimizer import NoFeasiblePlanError, solve_scenario
from fogchain.scenarios.canonical import canonical_scenario


class PlanEvidence(BaseModel):
    model_config = ConfigDict(frozen=True)

    strategy: str
    solver_status: str
    runtime_ms: float = Field(ge=0)
    objective_value: int
    independently_feasible: bool
    violation_count: int = Field(ge=0)
    on_time_count: int = Field(ge=0)
    late_count: int = Field(ge=0)
    unassigned_count: int = Field(ge=0)
    cash_cost_rupees: int = Field(ge=0)


class BaselineComparison(BaseModel):
    model_config = ConfigDict(frozen=True)

    baseline: str
    cp_sat_wins: int = Field(ge=0)
    cp_sat_losses: int = Field(ge=0)
    ties: int = Field(ge=0)
    compared_cases: int = Field(ge=0)


class BenchmarkCase(BaseModel):
    model_config = ConfigDict(frozen=True)

    scenario_id: str
    estimated_delay_minutes: int = Field(ge=0)
    cp_sat: PlanEvidence | None
    cp_sat_failure: str | None = None
    baselines: tuple[PlanEvidence, ...]


class PairedBenchmarkReport(BaseModel):
    model_config = ConfigDict(frozen=True)

    method: str = "paired_same_scenario_policy_objective"
    scenarios: int = Field(ge=0)
    cp_sat_optimal_count: int = Field(ge=0)
    cp_sat_feasible_count: int = Field(ge=0)
    cp_sat_failure_count: int = Field(ge=0)
    strategy_comparisons: tuple[BaselineComparison, ...]
    cases: tuple[BenchmarkCase, ...]


Baseline = Callable[[LogisticsScenario, float], RecoveryPlan]
_BASELINES: tuple[tuple[str, Baseline], ...] = (
    ("leave_on_time", lambda scenario, seconds: leave_on_time(scenario, seconds)),
    ("hold_departure", lambda scenario, seconds: hold_departure(scenario, seconds)),
    ("spare_recovery", lambda scenario, seconds: spare_recovery(scenario, seconds)),
    ("smart_heuristic", lambda scenario, seconds: smart_heuristic(scenario)),
)


def run_paired_benchmark(
    scenarios: tuple[LogisticsScenario, ...],
    max_time_seconds: float = 2.0,
) -> PairedBenchmarkReport:
    if not 0 < max_time_seconds <= 30:
        raise ValueError("benchmark solver limit must be greater than zero and at most 30 seconds")
    cases: list[BenchmarkCase] = []
    comparisons: dict[str, list[int]] = defaultdict(lambda: [0, 0, 0, 0])
    optimal_count = feasible_count = failure_count = 0

    for scenario in scenarios:
        cp_plan, cp_failure, cp_ms = _timed_solve(scenario, max_time_seconds)
        cp_evidence = _evidence("cp_sat", cp_plan, scenario, cp_ms) if cp_plan else None
        if cp_plan is None:
            failure_count += 1
        elif cp_plan.solver_status == "OPTIMAL":
            optimal_count += 1
            feasible_count += 1
        else:
            feasible_count += 1

        baseline_evidence = []
        for strategy_name, strategy in _BASELINES:
            started = time.perf_counter()
            plan = strategy(scenario, max_time_seconds)
            runtime_ms = (time.perf_counter() - started) * 1_000
            evidence = _evidence(strategy_name, plan, scenario, runtime_ms)
            baseline_evidence.append(evidence)
            counts = comparisons[strategy_name]
            counts[3] += int(cp_plan is not None)
            if cp_plan is not None:
                if cp_plan.objective_value < plan.objective_value:
                    counts[0] += 1
                elif cp_plan.objective_value > plan.objective_value:
                    counts[1] += 1
                else:
                    counts[2] += 1

        cases.append(
            BenchmarkCase(
                scenario_id=scenario.scenario_id,
                estimated_delay_minutes=scenario.disruption.estimated_delay_minutes,
                cp_sat=cp_evidence,
                cp_sat_failure=cp_failure,
                baselines=tuple(baseline_evidence),
            )
        )

    summary = tuple(
        BaselineComparison(
            baseline=name,
            cp_sat_wins=values[0],
            cp_sat_losses=values[1],
            ties=values[2],
            compared_cases=values[3],
        )
        for name, values in sorted(comparisons.items())
    )
    return PairedBenchmarkReport(
        scenarios=len(scenarios),
        cp_sat_optimal_count=optimal_count,
        cp_sat_feasible_count=feasible_count,
        cp_sat_failure_count=failure_count,
        strategy_comparisons=summary,
        cases=tuple(cases),
    )


def _timed_solve(
    scenario: LogisticsScenario,
    max_time_seconds: float,
) -> tuple[RecoveryPlan | None, str | None, float]:
    started = time.perf_counter()
    try:
        plan = solve_scenario(scenario, max_time_seconds=max_time_seconds)
        return plan, None, (time.perf_counter() - started) * 1_000
    except NoFeasiblePlanError as error:
        return None, str(error), (time.perf_counter() - started) * 1_000


def _evidence(
    strategy: str,
    plan: RecoveryPlan,
    scenario: LogisticsScenario,
    runtime_ms: float,
) -> PlanEvidence:
    report = check_plan(scenario, plan)
    return PlanEvidence(
        strategy=strategy,
        solver_status=plan.solver_status,
        runtime_ms=runtime_ms,
        objective_value=plan.objective_value,
        independently_feasible=report.is_feasible,
        violation_count=len(report.violations),
        on_time_count=plan.metrics.on_time_count,
        late_count=plan.metrics.late_count,
        unassigned_count=plan.metrics.unassigned_count,
        cash_cost_rupees=plan.metrics.cash_cost_rupees,
    )


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Run paired CP-SAT versus baseline tests on identical synthetic scenarios."
    )
    parser.add_argument("--delays", default="0,30,60,90,120")
    parser.add_argument("--seed", type=int, default=20261217)
    parser.add_argument("--seconds-per-solve", type=float, default=2.0)
    args = parser.parse_args()
    delays = _parse_delays(args.delays)
    scenarios = tuple(
        canonical_scenario(seed=args.seed, estimated_delay_minutes=delay)
        for delay in delays
    )
    report = run_paired_benchmark(scenarios, max_time_seconds=args.seconds_per_solve)
    print(json.dumps(report.model_dump(mode="json"), indent=2))


def _parse_delays(value: str) -> tuple[int, ...]:
    try:
        delays = tuple(int(item.strip()) for item in value.split(","))
    except ValueError as error:
        raise SystemExit("delays must be a comma-separated list of integers") from error
    if not delays or len(delays) != len(set(delays)):
        raise SystemExit("delays must contain unique sample values")
    if any(not 0 <= delay <= 1_440 for delay in delays):
        raise SystemExit("delay samples must be between zero and 1440 minutes")
    return delays


if __name__ == "__main__":
    main()
