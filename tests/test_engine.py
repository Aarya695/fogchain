from itertools import product

import pytest

from fogchain.domain.models import (
    PlanMetrics,
    ServicePolicy,
    ShipmentAssignment,
    UnassignedReason,
    VehicleStatus,
)
from fogchain.engine.candidates import generate_candidates
from fogchain.engine.checker import check_plan
from fogchain.engine.baselines import hold_departure, leave_on_time, smart_heuristic, spare_recovery
from fogchain.engine.metrics import build_recovery_plan
from fogchain.engine.metrics import modeled_objective
from fogchain.engine.optimizer import solve_scenario
from fogchain.scenarios.canonical import canonical_scenario
from fogchain.scenarios.generator import generate_seeded_scenario


def test_candidate_generation_respects_estimated_cargo_readiness() -> None:
    scenario = canonical_scenario(estimated_delay_minutes=120)
    candidates = generate_candidates(scenario)

    assert "READY-01" in candidates.eligible_shipment_ids_by_departure["PRIMARY-000"]
    assert "URGENT-01" not in candidates.eligible_shipment_ids_by_departure["PRIMARY-000"]
    assert "URGENT-01" in candidates.eligible_shipment_ids_by_departure["PRIMARY-120"]
    assert "URGENT-01" in candidates.eligible_shipment_ids_by_departure["SPARE-1100"]


def test_missing_volume_for_volume_limited_vehicle_has_explicit_reason() -> None:
    scenario = generate_seeded_scenario(seed=1, shipment_count=1)
    shipment = scenario.shipments[0].model_copy(update={"volume_l": None})
    altered = scenario.model_copy(update={"shipments": (shipment,)})
    candidates = generate_candidates(altered)

    assert candidates.ineligibility_reason_by_shipment[shipment.shipment_id][0].value == (
        "missing_volume_data"
    )


def test_cpsat_canonical_plan_is_checked_and_matches_documented_tradeoff() -> None:
    plan = solve_scenario(canonical_scenario(), max_time_seconds=5)

    assert plan.solver_status == "OPTIMAL"
    assert plan.checked is True
    assert plan.metrics.on_time_count == 25
    assert plan.metrics.late_count == 5
    assert plan.metrics.unassigned_count == 0
    assert plan.metrics.cash_cost_rupees == 1_800
    assert plan.metrics.service_penalty_rupees == 1_500
    assert set(plan.selected_departure_ids) == {"PRIMARY-000", "SPARE-1100"}
    assert check_plan(canonical_scenario(), plan).is_feasible


def test_independent_checker_rejects_vehicle_over_capacity() -> None:
    scenario = canonical_scenario()
    plan = solve_scenario(scenario)
    primary = next(vehicle for vehicle in scenario.vehicles if vehicle.vehicle_id == "TRUCK-PRIMARY")
    reduced = primary.model_copy(update={"capacity_kg": 100})
    altered_scenario = scenario.model_copy(
        update={
            "vehicles": tuple(
                reduced if vehicle.vehicle_id == reduced.vehicle_id else vehicle
                for vehicle in scenario.vehicles
            )
        }
    )

    report = check_plan(altered_scenario, plan)

    assert not report.is_feasible
    assert any("capacity" in violation.lower() for violation in report.violations)


def test_independent_checker_rejects_mismatched_service_policy() -> None:
    scenario = canonical_scenario()
    plan = solve_scenario(scenario)
    mismatched = plan.model_copy(update={"policy": ServicePolicy.ECONOMY})

    report = check_plan(scenario, mismatched)

    assert not report.is_feasible
    assert "plan service policy differs from the scenario policy" in report.violations


def test_solver_handles_scenario_with_no_confirmed_spare() -> None:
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

    plan = solve_scenario(scenario_without_spare)

    assert plan.checked
    assert "SPARE-1100" not in plan.selected_departure_ids
    assert plan.metrics.late_count > 0


def test_leave_hold_spare_and_smart_baselines_return_checked_plans() -> None:
    scenario = canonical_scenario()
    plans = (
        leave_on_time(scenario),
        hold_departure(scenario),
        spare_recovery(scenario),
        smart_heuristic(scenario),
    )

    assert all(plan.checked for plan in plans)
    assert all(check_plan(scenario, plan).is_feasible for plan in plans)
    assert plans[0].recommended_action.value == "leave"
    assert plans[1].recommended_action.value == "hold"
    assert plans[2].recommended_action.value == "combined"


def test_late_minutes_cost_is_included_once_in_verified_objective() -> None:
    scenario = canonical_scenario()
    policy = scenario.cost_policy.model_copy(update={"tardiness_rupees_per_minute": 2})
    costly_scenario = scenario.model_copy(update={"cost_policy": policy})
    plan = solve_scenario(costly_scenario, max_time_seconds=2)

    assert plan.checked
    assert plan.metrics.total_tardiness_minutes > 0
    assert plan.objective_value == (
        plan.metrics.cash_cost_rupees
        + plan.metrics.service_penalty_rupees
        + plan.metrics.change_penalty_rupees
    )


def test_service_first_prioritizes_missed_commitments_before_tardiness() -> None:
    scenario = canonical_scenario()
    policy = scenario.cost_policy.model_copy(
        update={
            "policy": ServicePolicy.SERVICE_FIRST,
            "tardiness_rupees_per_minute": 100_000,
        }
    )
    scenario = scenario.model_copy(update={"cost_policy": policy})
    plan = solve_scenario(scenario, max_time_seconds=5)

    assert plan.solver_status == "OPTIMAL"
    assert plan.checked
    assert check_plan(scenario, plan).is_feasible
    assert plan.metrics.unassigned_count == 0


def test_service_first_scalar_preserves_missed_commitment_priority() -> None:
    scenario = canonical_scenario()
    scenario = scenario.model_copy(
        update={
            "cost_policy": scenario.cost_policy.model_copy(
                update={
                    "policy": ServicePolicy.SERVICE_FIRST,
                    "tardiness_rupees_per_minute": 100_000,
                }
            )
        }
    )
    long_late = PlanMetrics(
        shipment_count=30,
        on_time_count=29,
        late_count=1,
        unassigned_count=0,
        total_tardiness_minutes=1_440,
        cash_cost_rupees=0,
        service_penalty_rupees=300 + 144_000_000,
        budget_rupees=scenario.operating_budget_rupees,
    )
    more_missed = PlanMetrics(
        shipment_count=30,
        on_time_count=29,
        late_count=0,
        unassigned_count=1,
        total_tardiness_minutes=0,
        cash_cost_rupees=0,
        service_penalty_rupees=600,
        budget_rupees=scenario.operating_budget_rupees,
    )

    assert modeled_objective(scenario, long_late) < modeled_objective(
        scenario,
        more_missed,
    )


def test_tiny_solver_budget_returns_checked_fallback() -> None:
    from fogchain.engine.decision import solve_with_fallback

    plan = solve_with_fallback(canonical_scenario(), max_time_seconds=0.000001)

    assert plan.solver_status == "FALLBACK_HEURISTIC"
    assert plan.checked
    assert check_plan(canonical_scenario(), plan).is_feasible


def test_small_cp_sat_result_matches_exhaustive_enumeration() -> None:
    original = canonical_scenario()
    scenario = original.model_copy(
        update={
            "shipments": original.shipments[:2],
            "departures": tuple(
                departure
                for departure in original.departures
                if departure.departure_id in {"PRIMARY-000", "PRIMARY-015", "SPARE-1100"}
            ),
        }
    )
    departures = {item.departure_id: item for item in scenario.departures}
    choices = (None, *departures)
    feasible_objectives = []

    for selected in product(choices, repeat=len(scenario.shipments)):
        assignments = tuple(
            ShipmentAssignment(
                shipment_id=shipment.shipment_id,
                departure_id=departure_id,
                unassigned_reason=(
                    UnassignedReason.NO_ELIGIBLE_SLOT if departure_id is None else None
                ),
                shipment_state=shipment.state,
            )
            for shipment, departure_id in zip(scenario.shipments, selected)
        )
        selected_departures = {item for item in selected if item is not None}
        candidate = build_recovery_plan(
            scenario,
            assignments,
            selected_departures,
            solver_status="EXHAUSTIVE",
        )
        if check_plan(scenario, candidate).is_feasible:
            feasible_objectives.append(candidate.objective_value)

    plan = solve_scenario(scenario, max_time_seconds=2)

    assert feasible_objectives
    assert plan.solver_status == "OPTIMAL"
    assert plan.objective_value == min(feasible_objectives)


@pytest.mark.parametrize("strategy", [solve_scenario, smart_heuristic])
def test_unassigned_explanations_for_budget_capacity_and_choice(strategy):
    case = canonical_scenario()
    budget = strategy(case.model_copy(update={"operating_budget_rupees": 0}))
    assert [a.unassigned_reason for a in budget.assignments if not a.departure_id] == [
        UnassignedReason.BUDGET_LIMIT
    ] * 20
    for limit in ("capacity_kg", "volume_capacity_l"):
        tiny = case.model_copy(update={
            "vehicles": (case.vehicles[0].model_copy(update={limit: 100}),),
            "shipments": tuple(s.model_copy(update={"volume_l": 80}) for s in case.shipments[:2]),
            "departures": case.departures[:1],
        })
        plan = strategy(tiny)
        assert [a.unassigned_reason for a in plan.assignments if not a.departure_id] == [
            UnassignedReason.FULL_VEHICLE
        ]
    expensive = case.model_copy(update={
        "shipments": case.shipments[-1:], "departures": case.departures[-1:],
    })
    assert strategy(expensive).assignments[0].unassigned_reason == UnassignedReason.SERVICE_COST_TRADEOFF


def test_unassigned_dock_conflict_is_not_a_cost_choice():
    case = canonical_scenario()
    departure = case.departures[0]
    spare = case.departures[-1].model_copy(update={
        "load_start": departure.load_start, "load_end": departure.load_end,
        "depart_at": departure.depart_at, "arrive_at": departure.arrive_at,
    })
    vehicles = tuple(v.model_copy(update={
        "capacity_kg": 100, "available_from": case.vehicles[0].available_from,
    }) for v in case.vehicles)
    scenario = case.model_copy(update={
        "vehicles": vehicles, "departures": (departure, spare), "shipments": case.shipments[:2],
    })
    plan = solve_scenario(scenario)
    assert plan.metrics.unassigned_count == 1
    assert next(a.unassigned_reason for a in plan.assignments if not a.departure_id) == (
        UnassignedReason.DOCK_CONFLICT
    )
