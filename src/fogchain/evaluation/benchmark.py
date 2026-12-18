from __future__ import annotations

import argparse
import hashlib
import json
import math
import time
from collections import defaultdict
from datetime import timedelta
from typing import Callable

from pydantic import BaseModel, ConfigDict, Field

from fogchain.domain.models import (
    DepartureAction,
    LogisticsScenario,
    RecoveryPlan,
    ServicePolicy,
    VehicleStatus,
)
from fogchain.engine.baselines import (
    hold_departure,
    leave_on_time,
    smart_heuristic,
    spare_recovery,
)
from fogchain.engine.checker import check_plan
from fogchain.engine.optimizer import NoFeasiblePlanError, solve_scenario
from fogchain.scenarios.generator import generate_seeded_scenario


class BenchmarkProfile(BaseModel):
    model_config = ConfigDict(frozen=True)

    seed: int = Field(ge=0)
    estimated_delay_minutes: int = Field(ge=0)
    budget_rupees: int = Field(ge=0)
    confirmed_spares_available: bool
    loading_docks_at_origin: int = Field(ge=1)
    receiving_docks_at_destination: int = Field(ge=1)
    vehicle_capacity_scale: float = Field(gt=0)
    deadline_shift_minutes: int
    available_regular_vehicles: int = Field(ge=0)
    receiving_close_hour: int = Field(ge=0, le=23)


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


class StrategyRuntime(BaseModel):
    model_config = ConfigDict(frozen=True)

    strategy: str
    runs: int = Field(ge=0)
    mean_ms: float = Field(ge=0)
    median_ms: float = Field(ge=0)
    p95_ms: float = Field(ge=0)


class BaselineComparison(BaseModel):
    model_config = ConfigDict(frozen=True)

    baseline: str
    cp_sat_wins: int = Field(ge=0)
    cp_sat_losses: int = Field(ge=0)
    ties: int = Field(ge=0)
    compared_cases: int = Field(ge=0)
    uncomparable_cases: int = Field(ge=0)
    both_feasible_objective_comparisons: int = Field(ge=0)


class BenchmarkCase(BaseModel):
    model_config = ConfigDict(frozen=True)

    scenario_id: str
    scenario_sha256: str
    profile: BenchmarkProfile
    cp_sat: PlanEvidence | None
    cp_sat_failure: str | None = None
    baselines: tuple[PlanEvidence, ...]
    baseline_failures: dict[str, str] = Field(default_factory=dict)


class PairedBenchmarkReport(BaseModel):
    model_config = ConfigDict(frozen=True)

    method: str = "paired_same_scenario_policy_objective"
    scenarios: int = Field(ge=0)
    cp_sat_optimal_count: int = Field(ge=0)
    cp_sat_feasible_count: int = Field(ge=0)
    cp_sat_failure_count: int = Field(ge=0)
    feasibility_violations_by_strategy: dict[str, int]
    strategy_runtimes: tuple[StrategyRuntime, ...]
    strategy_comparisons: tuple[BaselineComparison, ...]
    cases: tuple[BenchmarkCase, ...]


Baseline = Callable[[LogisticsScenario, float], RecoveryPlan]
_BASELINES: dict[str, Baseline] = {
    "leave_on_time": lambda scenario, seconds: leave_on_time(scenario, seconds),
    "hold_departure": lambda scenario, seconds: hold_departure(scenario, seconds),
    "spare_recovery": lambda scenario, seconds: spare_recovery(scenario, seconds),
    "smart_heuristic": lambda scenario, seconds: smart_heuristic(scenario),
}


def generate_benchmark_cohort(
    count: int = 30,
    base_seed: int = 20261217,
) -> tuple[tuple[LogisticsScenario, BenchmarkProfile], ...]:
    if not 30 <= count <= 100:
        raise ValueError("benchmark cohort size must be between 30 and 100")
    budget_levels = (0, 900, 1_800, 3_000, 3_600, 5_400)
    capacity_scales = (0.70, 0.85, 1.0)
    deadline_shifts = (-60, 0, 60)
    cohort = []

    for index in range(count):
        seed = base_seed + index
        scenario = generate_seeded_scenario(seed=seed, shipment_count=30)
        spares_available = index % 3 != 0
        disabled_regular_vehicle = "VEHICLE-04" if index % 7 == 6 else None
        capacity_scale = capacity_scales[index % len(capacity_scales)]
        deadline_shift = deadline_shifts[(index // 2) % len(deadline_shifts)]
        loading_docks = 1 + (index % 2)
        receiving_docks = 1 + ((index // 2) % 2)
        receiving_close_hour = 16 if index % 4 == 0 else 19

        updated_vehicles = []
        unavailable_ids = set()
        for vehicle in scenario.vehicles:
            is_spare = vehicle.status == VehicleStatus.CONFIRMED_SPARE
            unavailable = (is_spare and not spares_available) or (
                vehicle.vehicle_id == disabled_regular_vehicle
            )
            updated_vehicle = vehicle.model_copy(
                update={
                    "status": VehicleStatus.UNAVAILABLE if unavailable else vehicle.status,
                    "capacity_kg": max(1, int(vehicle.capacity_kg * capacity_scale)),
                    "volume_capacity_l": (
                        None
                        if vehicle.volume_capacity_l is None
                        else max(1, int(vehicle.volume_capacity_l * capacity_scale))
                    ),
                }
            )
            updated_vehicles.append(updated_vehicle)
            if unavailable:
                unavailable_ids.add(vehicle.vehicle_id)

        updated_warehouses = []
        for warehouse in scenario.warehouses:
            receiving_windows = tuple(
                window.model_copy(
                    update={"end": window.end.replace(hour=receiving_close_hour, minute=0)}
                )
                for window in warehouse.receiving_windows
            )
            updated_warehouses.append(
                warehouse.model_copy(
                    update={
                        "loading_docks": loading_docks,
                        "receiving_docks": receiving_docks,
                        "receiving_windows": receiving_windows,
                    }
                )
            )

        shipments = tuple(
            shipment.model_copy(
                update={
                    "deadline_at": shipment.deadline_at
                    + timedelta(minutes=deadline_shift)
                }
            )
            for shipment in scenario.shipments
        )
        departures = tuple(
            departure
            for departure in scenario.departures
            if departure.vehicle_id not in unavailable_ids
        )
        scenario = LogisticsScenario.model_validate(
            scenario.model_copy(
                update={
                    "scenario_id": f"BENCH-{seed}-30",
                    "operating_budget_rupees": budget_levels[index % len(budget_levels)],
                    "vehicles": tuple(updated_vehicles),
                    "warehouses": tuple(updated_warehouses),
                    "shipments": shipments,
                    "departures": departures,
                }
            ).model_dump()
        )
        profile = BenchmarkProfile(
            seed=seed,
            estimated_delay_minutes=scenario.disruption.estimated_delay_minutes,
            budget_rupees=scenario.operating_budget_rupees,
            confirmed_spares_available=spares_available,
            loading_docks_at_origin=loading_docks,
            receiving_docks_at_destination=receiving_docks,
            vehicle_capacity_scale=capacity_scale,
            deadline_shift_minutes=deadline_shift,
            available_regular_vehicles=4 - int(disabled_regular_vehicle is not None),
            receiving_close_hour=receiving_close_hour,
        )
        cohort.append((scenario, profile))

    return tuple(cohort)


def run_paired_benchmark(
    scenarios: tuple[LogisticsScenario, ...],
    max_time_seconds: float = 2.0,
    baseline_names: tuple[str, ...] | None = None,
    profiles: tuple[BenchmarkProfile, ...] | None = None,
) -> PairedBenchmarkReport:
    if not 0 < max_time_seconds <= 30:
        raise ValueError("benchmark solver limit must be greater than zero and at most 30 seconds")
    if not scenarios:
        raise ValueError("at least one benchmark scenario is required")
    if profiles is not None and len(profiles) != len(scenarios):
        raise ValueError("benchmark profiles must correspond one-to-one with scenarios")
    selected_names = baseline_names or tuple(_BASELINES)
    if not selected_names or any(name not in _BASELINES for name in selected_names):
        raise ValueError("at least one known baseline strategy is required")

    cases: list[BenchmarkCase] = []
    comparisons: dict[str, list[int]] = {
        name: [0, 0, 0, 0, 0]
        for name in selected_names
    }
    runtimes: dict[str, list[float]] = defaultdict(list)
    violation_totals: dict[str, int] = defaultdict(int)
    optimal_count = feasible_count = failure_count = 0

    for index, scenario in enumerate(scenarios):
        profile = (
            profiles[index]
            if profiles is not None
            else _profile_from_scenario(scenario)
        )
        cp_plan, cp_failure, cp_ms = _timed_solve(scenario, max_time_seconds)
        runtimes["cp_sat"].append(cp_ms)
        cp_evidence = _evidence("cp_sat", cp_plan, scenario, cp_ms) if cp_plan else None
        cp_is_feasible = bool(cp_evidence and cp_evidence.independently_feasible)
        if cp_plan is None:
            failure_count += 1
        elif cp_evidence:
            violation_totals["cp_sat"] += cp_evidence.violation_count
            if cp_is_feasible:
                feasible_count += 1
                if cp_plan.solver_status == "OPTIMAL":
                    optimal_count += 1

        baseline_evidence = []
        baseline_failures: dict[str, str] = {}
        for strategy_name in selected_names:
            strategy = _BASELINES[strategy_name]
            started = time.perf_counter()
            try:
                plan = strategy(scenario, max_time_seconds)
            except (NoFeasiblePlanError, RuntimeError) as error:
                runtime_ms = (time.perf_counter() - started) * 1_000
                runtimes[strategy_name].append(runtime_ms)
                baseline_failures[strategy_name] = f"{type(error).__name__}: {error}"
                _record_comparison(
                    comparisons[strategy_name],
                    cp_is_feasible,
                    None,
                    cp_evidence,
                    None,
                )
                continue
            runtime_ms = (time.perf_counter() - started) * 1_000
            runtimes[strategy_name].append(runtime_ms)
            evidence = _evidence(strategy_name, plan, scenario, runtime_ms)
            baseline_evidence.append(evidence)
            violation_totals[strategy_name] += evidence.violation_count
            _record_comparison(
                comparisons[strategy_name],
                cp_is_feasible,
                evidence.independently_feasible,
                cp_evidence,
                evidence,
            )

        canonical_scenario = json.dumps(
            scenario.model_dump(mode="json"),
            sort_keys=True,
            separators=(",", ":"),
        )
        scenario_hash = hashlib.sha256(canonical_scenario.encode("utf-8")).hexdigest()
        cases.append(
            BenchmarkCase(
                scenario_id=scenario.scenario_id,
                scenario_sha256=scenario_hash,
                profile=profile,
                cp_sat=cp_evidence,
                cp_sat_failure=cp_failure,
                baselines=tuple(baseline_evidence),
                baseline_failures=baseline_failures,
            )
        )

    summary = tuple(
        BaselineComparison(
            baseline=name,
            cp_sat_wins=values[0],
            cp_sat_losses=values[1],
            ties=values[2],
            compared_cases=values[0] + values[1] + values[2],
            uncomparable_cases=values[3],
            both_feasible_objective_comparisons=values[4],
        )
        for name, values in sorted(comparisons.items())
    )
    runtime_summaries = tuple(
        _runtime_summary(name, values)
        for name, values in sorted(runtimes.items())
    )
    for name in runtimes:
        violation_totals.setdefault(name, 0)
    return PairedBenchmarkReport(
        scenarios=len(scenarios),
        cp_sat_optimal_count=optimal_count,
        cp_sat_feasible_count=feasible_count,
        cp_sat_failure_count=failure_count,
        feasibility_violations_by_strategy=dict(sorted(violation_totals.items())),
        strategy_runtimes=runtime_summaries,
        strategy_comparisons=summary,
        cases=tuple(cases),
    )


def _record_comparison(
    counts: list[int],
    cp_feasible: bool,
    baseline_feasible: bool | None,
    cp_evidence: PlanEvidence | None,
    baseline_evidence: PlanEvidence | None,
) -> None:
    if not cp_feasible and not baseline_feasible:
        counts[3] += 1
        return
    if cp_feasible and not baseline_feasible:
        counts[0] += 1
        return
    if not cp_feasible and baseline_feasible:
        counts[1] += 1
        return
    if cp_evidence is None or baseline_evidence is None:
        counts[3] += 1
        return
    counts[4] += 1
    if cp_evidence.objective_value < baseline_evidence.objective_value:
        counts[0] += 1
    elif cp_evidence.objective_value > baseline_evidence.objective_value:
        counts[1] += 1
    else:
        counts[2] += 1


def _profile_from_scenario(scenario: LogisticsScenario) -> BenchmarkProfile:
    origin_id = scenario.shipments[0].origin_warehouse_id
    destination_id = scenario.shipments[0].destination_warehouse_id
    origin = next(item for item in scenario.warehouses if item.warehouse_id == origin_id)
    destination = next(
        item for item in scenario.warehouses if item.warehouse_id == destination_id
    )
    regular_count = sum(
        vehicle.status == VehicleStatus.AVAILABLE for vehicle in scenario.vehicles
    )
    return BenchmarkProfile(
        seed=scenario.seed,
        estimated_delay_minutes=scenario.disruption.estimated_delay_minutes,
        budget_rupees=scenario.operating_budget_rupees,
        confirmed_spares_available=any(
            vehicle.status == VehicleStatus.CONFIRMED_SPARE for vehicle in scenario.vehicles
        ),
        loading_docks_at_origin=origin.loading_docks,
        receiving_docks_at_destination=destination.receiving_docks,
        vehicle_capacity_scale=1.0,
        deadline_shift_minutes=0,
        available_regular_vehicles=regular_count,
        receiving_close_hour=max(window.end.hour for window in destination.receiving_windows),
    )


def _runtime_summary(strategy: str, values: list[float]) -> StrategyRuntime:
    ordered = sorted(values)
    p95_index = max(0, math.ceil(0.95 * len(ordered)) - 1)
    middle = len(ordered) // 2
    median = (
        ordered[middle]
        if len(ordered) % 2
        else (ordered[middle - 1] + ordered[middle]) / 2
    )
    return StrategyRuntime(
        strategy=strategy,
        runs=len(ordered),
        mean_ms=sum(ordered) / len(ordered),
        median_ms=median,
        p95_ms=ordered[p95_index],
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
        description="Run paired CP-SAT versus smart-heuristic tests on varied synthetic scenarios."
    )
    parser.add_argument("--cases", type=int, default=30)
    parser.add_argument("--seed", type=int, default=20261217)
    parser.add_argument("--seconds-per-solve", type=float, default=0.5)
    args = parser.parse_args()
    cohort = generate_benchmark_cohort(count=args.cases, base_seed=args.seed)
    scenarios, profiles = tuple(zip(*cohort))
    report = run_paired_benchmark(
        scenarios,
        max_time_seconds=args.seconds_per_solve,
        baseline_names=("smart_heuristic",),
        profiles=profiles,
    )
    print(json.dumps(report.model_dump(mode="json"), indent=2))


if __name__ == "__main__":
    main()
