# FogChain project specification

## Purpose

FogChain is a human-operated logistics decision-support prototype. Given delayed inbound cargo and a versioned operating state, it compares whether to leave, hold, or use a confirmed spare, while respecting physical and service constraints. It is not an autonomous dispatch or road-safety system.

## Product and engineering principles

- Prefer feasible, explainable alternatives and explicit unassigned shipments over impossible schedules.
- Use realistic, reproducible seeded synthetic logistics inputs; never represent them as company records.
- Label real weather observations/forecasts separately from simulated stress scenarios. Airport visibility is context, not a highway-speed measurement.
- Keep actual arrival outcomes unavailable to the planner; use them only for evaluation/replay.
- Compare algorithms on identical inputs and policies, independently check every solution, and publish measured results honestly.
- Require human approval for versioned plans and reject stale approvals.

## Target stack

Python 3.12, OR-Tools CP-SAT, Pydantic, Boto3, AWS Lambda, API Gateway, DynamoDB, CloudWatch, AWS SAM, and a React/TypeScript/Vite/Tailwind frontend. Keep the optimization core independently runnable without AWS. No LLM dependency or unnecessary AWS services.

## First milestone: runtime proof of concept

Build a minimal Python 3.12 Lambda container with OR-Tools and a mathematically verifiable CP-SAT example. Test it locally, build with SAM, invoke with SAM locally, and verify the returned result. Do not deploy, provision cloud resources, build the full UI, or start the complete logistics optimizer in this milestone.

The proof-of-concept model is a 0/1 knapsack with capacity 7 and items A=(weight 4, value 9), B=(3, 6), and C=(2, 5). Its unique optimum is A+B, total weight 7 and total value 15.

## Later product scope (not part of this milestone)

Separate domain/scenario/weather/candidate generation, fair baselines, CP-SAT, independent feasibility checking, explanations, metrics/replay, API/state persistence, infrastructure, and frontend. Model fixed departures, readiness/capacity/docks/receiving/deadlines/vehicle conflicts/budget, explicit unassigned cargo, uncertainty and decision flip points. Use observed weather only with provenance and no look-ahead. Complete P0 work before optional cloud hosting or enterprise features.
