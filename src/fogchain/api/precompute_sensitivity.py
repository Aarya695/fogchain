from __future__ import annotations

import argparse

from fogchain.api.lambda_handler import _default_repository
from fogchain.domain.models import DecisionSensitivity
from fogchain.engine.decision import (
    compute_budget_sensitivity,
    compute_delay_sensitivity,
)


def precompute_sensitivity(
    session_id: str,
    delay_samples: tuple[int, ...] = tuple(range(0, 241, 30)),
    budget_samples: tuple[int, ...] | None = None,
    max_time_per_solve_seconds: float = 1.0,
) -> DecisionSensitivity:
    repository = _default_repository()
    session = repository.get_session(session_id)
    if budget_samples is None:
        budget_samples = tuple(
            sorted(
                {
                    0,
                    session.scenario.operating_budget_rupees // 2,
                    session.scenario.operating_budget_rupees,
                }
            )
        )
    delay_result = compute_delay_sensitivity(
        session.scenario,
        estimated_delays_minutes=delay_samples,
        max_time_per_solve_seconds=max_time_per_solve_seconds,
    )
    budget_result = compute_budget_sensitivity(
        session.scenario,
        budgets_rupees=budget_samples,
        max_time_per_solve_seconds=max_time_per_solve_seconds,
    )
    sensitivity = DecisionSensitivity(
        scenario_id=session.scenario.scenario_id,
        scenario_version=session.state_version,
        delay=delay_result,
        budget=budget_result,
    )
    repository.save_sensitivity(session_id, sensitivity)
    return sensitivity


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Compute bounded sampled sensitivity results outside the HTTP request path."
    )
    parser.add_argument("--session-id", required=True)
    parser.add_argument("--delays", default="0,30,60,90,120,150,180,210,240")
    parser.add_argument(
        "--budgets",
        help="Comma-separated rupee budgets; defaults to zero, half, and full scenario budget.",
    )
    parser.add_argument("--seconds-per-solve", type=float, default=1.0)
    args = parser.parse_args()
    delay_samples = _parse_samples(args.delays, "delays")
    budget_samples = (
        _parse_samples(args.budgets, "budgets") if args.budgets is not None else None
    )
    result = precompute_sensitivity(
        session_id=args.session_id,
        delay_samples=delay_samples,
        budget_samples=budget_samples,
        max_time_per_solve_seconds=args.seconds_per_solve,
    )
    print(
        f"Stored sampled sensitivity for {result.scenario_id} "
        f"version {result.scenario_version}: "
        f"{len(result.delay.points)} delay points, "
        f"{len(result.budget.points)} budget points."
    )


def _parse_samples(value: str, label: str) -> tuple[int, ...]:
    try:
        samples = tuple(int(item.strip()) for item in value.split(","))
    except ValueError as error:
        raise SystemExit(f"{label} must be a comma-separated list of integers") from error
    if not samples or len(samples) != len(set(samples)):
        raise SystemExit(f"{label} must contain unique sample values")
    return samples


if __name__ == "__main__":
    main()
