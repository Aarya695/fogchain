# Architecture decisions

## 2026-12-17 — Begin with a container runtime proof

**Decision:** Implement only a small Python 3.12 Lambda container and CP-SAT example before the logistics domain.

**Reason:** The master specification makes packaging/runtime validation the first task and warns against delaying the core project on cloud access. A small exact model gives an independently checkable result before the larger optimizer is started.

**Effect:** The first solver is a three-item 0/1 knapsack, not a logistics recommendation. The SAM function has no API, persistence, weather, or frontend dependencies.

**Validation:** Python 3.12.3 tests pass; SAM build and local invoke both pass.

## 2026-12-17 — Use WSL Python 3.12 for local development

**Decision:** Target the installed Ubuntu 24.04 WSL Python 3.12 runtime rather than the Windows host's Python 3.10/3.13.

**Reason:** Python version parity is required for the first milestone; the host does not currently have Python 3.12.

**Effect:** Local commands run in WSL. No AWS deployment is planned.

## 2026-12-17 — Use WSL Docker Engine for this proof

**Decision:** Use Docker Engine 29.1.3 with overlayfs inside WSL Ubuntu for the local SAM image build/invoke. Do not treat this as a permanent runtime choice; Finch remains preferred by the master specification if it is available and compatible later.

**Reason:** Neither Finch nor Docker was present on the Windows host. WSL Docker Engine was installable locally and successfully exercised by SAM.

**Effect:** SAM builds an x86_64 image from `public.ecr.aws/lambda/python:3.12`. The invocation is local emulation only; there are no AWS resources.

**Validation:** `sam build` succeeded; `sam local invoke` returned `OPTIMAL`, items A+B, weight 7, value 15, capacity 7.

## 2026-12-17 — Keep the planning core separate from AWS

**Decision:** Implement domain/scenario/optimization/checking/replay/evaluation as ordinary Python packages. Put persistence and Lambda event translation in API adapters.

**Reason:** The CP-SAT engine must be testable locally without AWS, and plans must be checked by an independent implementation before they are surfaced or approved.

**Effect:** Tests exercise the solver and HTTP handler directly; the Lambda package imports the API adapter. The deployment table adapter uses Boto3; local development defaults to SQLite.

## 2026-12-17 — Use transactional state changes and conditional approval

**Decision:** Give each session a scenario state version and an approval revision. Use SQLite `BEGIN IMMEDIATE` transactions locally and DynamoDB conditional/transactional writes in the deployment adapter.

**Reason:** Solves and approvals may race; stale inputs or repeated request ids must not silently overwrite a newer plan.

**Effect:** Plans are immutable versioned records; solve and approval requests are idempotent by scoped request id; a plan must match the current version/revision and pass the independent checker again before approval.

## 2026-12-17 — Keep sampled sensitivity outside synchronous HTTP

**Decision:** Persist delay and budget sensitivity as one versioned result, compute it using a CLI, and only retrieve it through the API.

**Reason:** Multiple bounded solver calls can exceed a synchronous request budget and should not delay normal solve/approval flows.

**Effect:** `GET /sessions/{id}/sensitivity` returns only results for the current state version. The CLI uses the same local SQLite store or configured DynamoDB adapter.

## 2026-12-17 — Restrict current API to local/synthetic use

**Decision:** Do not add authentication services or expose an unauthenticated public API in this prototype.

**Reason:** The required AWS stack does not specify an identity provider; adding one would expand scope and provision additional resources.

**Effect:** The API contract warns against untrusted clients and real logistics data. Approval is an operator-request record only; it cannot dispatch vehicles.

## 2026-12-17 — Use a warm SAM local container for SQLite integration

**Decision:** Run SAM local HTTP API with `--warm-containers EAGER` when exercising multi-request flows using the SQLite adapter.

**Reason:** SAM otherwise created a fresh Lambda container for each request, so its container-local `/tmp` database was not shared between requests.

**Effect:** Local HTTP sessions persist for the lifetime of the warm container/server only. Deployed Lambda uses DynamoDB, not container-local SQLite.

## 2026-12-17 — Benchmark the canonical synthetic case as a paired sample

**Decision:** Compare CP-SAT and leave/hold/spare/smart strategies on the same canonical synthetic case at 0, 60 and 120-minute estimated delays, with the same policy and budget.

**Reason:** Identical inputs make relative outcomes interpretable without claiming representativeness beyond the deliberately small sample.

**Effect:** Actual measured results and their narrow scope are recorded in [docs/evaluation-results.md](docs/evaluation-results.md).
