# FogChain project specification

## Purpose and safety boundary

FogChain is a weather-aware logistics decision-support system for a human dispatcher deciding whether a scheduled truck should leave, hold for inbound cargo, or use a confirmed spare. It must not issue dispatch instructions or imply that weather point visibility determines road speed. It is not a source of actual company/fleet records.

## Source data and uncertainty

- Use reproducible seeded synthetic logistics scenarios with explicit assumptions and provenance.
- Integrate weather only as contextual observed/forecast evidence, with source, units, timestamps, attribution, quality and cache status.
- Keep estimated delay used in planning separate from realized delay used only for post-decision evaluation/replay.
- Never infer vehicle/spare availability, spare capacity, cargo, or repositioning.

## Optimization

- Use Python 3.12, OR-Tools CP-SAT and Pydantic.
- Compare leave, permitted hold, and confirmed-spare strategies over fixed departures.
- Enforce cargo readiness, vehicle weight/volume capacity, vehicle/dock conflicts, loading/receiving windows, deadlines, locked assignments, availability and budgets.
- Explicitly account for every shipment, including unassigned shipments with reasons.
- Support configurable service/cost policies, explainable recommendations, bounded solver execution and deterministic timeout fallback.
- Independently verify every proposed plan. Compare against fair baselines on identical inputs and report measured wins/losses/ties and outcomes without extrapolating beyond the test set.
- Compute sampled delay/budget sensitivity outside the synchronous API request and reject stale approvals.

## Architecture and API

Keep the domain/optimization core independent of AWS. Use a synchronous API Gateway HTTP API backed by Lambda, DynamoDB in the deployment template, and a working local SQLite repository. Version sessions/plans, deduplicate requests, and use conditional writes for concurrent state changes and approvals. Human approval is recorded only; it never dispatches a vehicle.

Target deployment tools: AWS SAM, Boto3, CloudWatch, and Finch if it is validated; Docker Engine in WSL has been used for current local validation. Do not deploy or provision AWS resources without explicit approval.

## Frontend boundary

The React/TypeScript/Vite/Tailwind control centre is future scope. Do not start it until the local backend and runtime verification gates in [PROGRESS.md](PROGRESS.md) are complete. All future operational metrics and recommendations must come from the API.

## Current evidence

Implemented scope and remaining blockers are tracked in [PROGRESS.md](PROGRESS.md). Current sample evaluation evidence is recorded in [docs/evaluation-results.md](docs/evaluation-results.md); it is a small synthetic demonstration and not a production performance claim.
