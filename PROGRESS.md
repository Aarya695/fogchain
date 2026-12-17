# FogChain progress

## Current status

The local backend milestone is implemented and verified through the real Lambda handler, SQLite persistence, SAM local HTTP API, and a synthetic solve/compare/approve flow. No AWS resources were deployed, and no frontend or GitHub operations were performed.

## Stage status

1. **Logistics foundation — complete.** Pydantic domain models, provenance, canonical 30-shipment scenario, and reproducible seeded 100-shipment scenario.
2. **Optimization intelligence — complete for the implemented model.** Candidate generation, leave/hold/confirmed-spare baselines, smart heuristic, bounded CP-SAT, independent checker, and tiny exhaustive optimum test.
3. **Decision intelligence — complete.** Versioned comparisons, estimated-versus-realized replay, sampled delay/budget sensitivity outside the HTTP request, timeout fallback, and stale approval rejection.
4. **Weather — implemented.** Open-Meteo forecast adapter with attribution, units, timestamps, quality/cache status, and explicit errors. IEM METAR adapter is not implemented; its probe did not establish source coverage.
5. **API — implemented locally.** Scenario catalogue, isolated sessions, solve/compare, plan details, approval, sensitivity retrieval, weather and health. Pydantic validates requests and responses; request deduplication and state/version checks are covered by tests.
6. **AWS-ready infrastructure — prepared, not deployed.** SAM HTTP API/Lambda container, one-table DynamoDB adapter with transactional writes, limited IAM permissions, and CloudWatch-compatible Lambda logs/metrics. SAM lint, build and local invocation passed. DynamoDB was not tested against a live service or DynamoDB Local.
7. **Testing/evaluation — locally verified.** 37 tests pass in Python 3.12. Paired benchmark results cover three canonical synthetic delay cases; do not generalize them to real operations.
8. **Local backend end-to-end — verified.** SAM local HTTP flow created a session, solved and checked a plan, returned five alternatives, replayed an idempotent solve request, retrieved plan details, and approved the current plan. Cloud deployment and the production frontend remain out of scope.

## Actual verification evidence

Run on 2026-12-17:

- Full tests in the Python 3.12 Lambda image: **37 passed in 10.73s**.
- SAM template: `sam validate --lint --template-file template.yaml` passed.
- Container build: `sam build` succeeded for x86_64 `public.ecr.aws/lambda/python:3.12`.
- Lambda smoke invocation: `sam local invoke FogChainApi --event events/http-health.json --env-vars events/local-env.json` returned HTTP 200.
- SAM local HTTP workflow returned `OPTIMAL`, `checked=true`, 25 on-time, 5 late, 0 unassigned; comparison returned 5 alternatives; approval revision advanced to 1.
- Paired benchmark: CP-SAT `OPTIMAL` in 3/3 cases; 0 feasibility violations across solver and baselines. CP-SAT win/loss/tie counts: leave 2/0/1, hold 1/0/2, confirmed spare 1/0/2, smart heuristic 0/0/3. Detailed outcomes and runtimes: [docs/evaluation-results.md](docs/evaluation-results.md).
- One live Open-Meteo forecast integration was verified and documented in [docs/weather-sources.md](docs/weather-sources.md). It was forecast/model context, not a road or airport observation.
- Container runtime used: Docker Engine 29.1.3 in WSL Ubuntu 24.04; SAM CLI 1.175.0. Finch was not used. The Docker service was stopped after local verification.

## Known limitations and remaining decisions

- The API has **no authentication/authorization**. It is local/demo-only and must not be exposed to untrusted clients or used with real operational data.
- DynamoDB transactional behavior is implemented and serialization-tested with a stub, but has no live AWS integration evidence. Do not deploy until the human team approves AWS provisioning and identity/access controls.
- Benchmark scenarios are small, canonical, synthetic cases only. The 100-shipment generator exists, but broad performance/quality claims or real-fleet conclusions have not been tested.
- Sensitivity runs are bounded but can be expensive; use the documented precompute command outside normal synchronous API calls.
- IEM source coverage remains unverified. Only the Open-Meteo adapter is currently wired.
- The weather API accepts caller-provided coordinates; no synthetic warehouse is assigned fabricated real-world coordinates.
- No production frontend, external identity provider, or dispatch integration has been started.

## Reproducible commands

See [README.md](README.md) for Python 3.12 setup, full tests, SAM build, local API startup, local persistence configuration, and the offline sensitivity command. See [docs/api-contract.md](docs/api-contract.md) for routes and request/version semantics.
