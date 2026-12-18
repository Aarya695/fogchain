# FogChain development instructions

- Treat the supplied FogChain Master Project Specification v1.0 and [PROJECT_SPEC.md](PROJECT_SPEC.md) as the product source of truth.
- This is a human-operated decision-support prototype, not an autonomous dispatch system. Never invent fleet, shipment, weather, or performance facts.
- Keep domain models, scenario generation, baselines, CP-SAT, independent verification, replay, and evaluation independently testable without AWS.
- Preserve provenance for every data source. Keep estimated planning inputs separate from realized evaluation outcomes; never leak future information into a decision.
- Every surfaced or approved plan must pass the independent feasibility checker. Never infer spare availability, capacity, or repositioning.
- Keep operational assumptions explicit, version dependencies, and report only tests, integrations, and benchmarks actually performed.
- Preserve local SQLite use for development and isolate AWS SDK calls in adapters. Require conditional version checks for state mutation and human approval.
- Never expose deployed mutable API routes anonymously. Require the configured JWT authorizer, exact-origin CORS and throttling; local SAM without cloud identity is development-only.
- Do not deploy, provision billable AWS resources, perform destructive actions, or conduct GitHub operations unless the user explicitly authorizes them.
- Do not build the production frontend until the backend proof and end-to-end gates documented in [PROGRESS.md](PROGRESS.md) are complete.
- Keep changes surgical, add focused regression tests, and update the related project documentation.
