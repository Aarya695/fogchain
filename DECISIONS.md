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

## 2026-12-17 — Require JWT authorization before deployment

**Decision:** The SAM HTTP API requires an externally managed Cognito-compatible JWT issuer/audience, exact frontend CORS origin, and route throttling. No identity resources are provisioned by this project.

**Reason:** The API contains mutable sessions and human-approval routes; warning-only documentation is insufficient protection against accidental anonymous exposure.

**Effect:** Local SAM remains a synthetic-data development workflow. Cloud deployment is blocked until the team configures a restricted user pool, sets the production frontend origin, and explicitly approves provisioning.

## 2026-12-17 — Expand evaluation to a varied paired cohort

**Decision:** Run CP-SAT and the smart heuristic on identical reproducible 30-shipment scenarios while varying seeded delays, budgets, spare availability, deadlines, vehicle capacity/availability, and dock/receiving constraints.

**Reason:** Three delay points from one canonical case did not measure performance across meaningfully different operational inputs.

**Effect:** The benchmark records scenario hashes, independent feasibility violations, per-strategy latency distributions, and paired wins/ties/losses. Results remain limited to the generated cohort.

## 2026-12-18 — Shared session and human approval

Operations and Christmas use one React controller with shared planning and review components. A visual switch cannot start an HTTP mutation. A read-only comparison carries its original state and approval revisions alongside its projected scenario version. A save recomputes the chosen strategy using the original versions. The server records the draft pointer in the same write as the plan. Approving retires the draft. Historical receipts preserve the original revision, with current session metadata returned separately.

## 2026-12-18 — Bound comparison work and explain each outcome

Run unrestricted CP-SAT first within half the shared comparison budget, share unused time with the remaining strategies and run the heuristic last. Preserve display order and flag partial results. Distinguish strategies by kind even when their plans coincide. Explain a shipment against the selected schedule, remaining capacity and budget. An insertion failure alone cannot establish that every possible schedule fails.

## 2026-12-18 — Shared recovery visualization

Operations remains the default. Both views derive their chart from the chosen checked strategy or current saved plan. Compare against a matching Leave result only. Session restoration alone cannot recreate that comparison. Recalculate it on operator request.

Christmas uses layered WebP artwork and CSS animations with a reduced-motion alternative. Timing comes from selected departures and original schedule times, compressed into a short illustrative pass. Speech synthesis is opt-in. The app animates the mouth while speech events indicate playback. It never infers a real vehicle position or measured visibility from the illustration.

## 2026-12-18 — Guided planning and interactive mission

Keep the API and optimizer unchanged. Group only identical departures and shipment allocations. Preserve method identity for recommendations, saving and engineering review. Treat a search that returned a partial incumbent as limited even when the comparison HTTP response is complete.

The mission derives from the session, network operation, comparison, preview and checked plan. Driver instructions revalidate the approval revision on entry and stay read-only. Local language and presentation changes have no mutation path. The shared clock and results describe predicted movements in a practice scenario.

Use an original SVG rig over the existing depot and truck artwork. There is no licensed production voice or ready rigged 3D model. Keep a replaceable exact-text audio provider, optional device speech and bilingual captions. No external synthesis service was activated. See the [product report](docs/product/README.md).

## 2026-12-18 — Interactive winter yard

Keep one session and approval controller. Load a dedicated ChristmasWorld and its styling on demand. The world controller owns only spatial focus, waypoints, animation and replay. Split an illustrated terrain layer from interactive controls, articulated SVG joints and individually timed vehicles. Coordinates are relative to the terrain, including on small screens. The approved revision gates departure movement. The displayed schedule remains authoritative for times and exceptions.

Use only short local recordings with permission for redistribution. The older browser speech decision is superseded. In their absence use silent localized captions. See the [asset register](docs/world/art.md) and [validation report](docs/world/README.md).
