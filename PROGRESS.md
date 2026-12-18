# FogChain progress

## Current status

### Hindi Santa audio on 19 December 2026

The [Hindi demonstration](docs/world/hindi-reactions.webm) uses all five newly supplied recordings. The five English source hashes are unchanged. [Audio notes](frontend/src/world/reactions/README.md) document the captions, processing and mapping. Language changes cancel the active reaction and the rest of its queue. Failed media uses localized captions. All 20 frontend unit tests, 22 browser tests against local SAM, TypeScript and the production build passed. See the [verification report](docs/world/README.md) for timing and device limitations.

### Local Santa reactions on 18 December 2026

The visual foundation was accepted. Five [edited recordings](frontend/src/world/reactions/README.md) now play with Santa’s gestures in the [mission capture with sound](docs/world/reactions.webm). The default remains muted until the user enables sound or replay. “Aha” and “Oh dear” remain caption-only. Santa is smaller during missions. The opening, scenes, backend and Operations workflow remain intact. TypeScript, production build, 18 frontend tests and all 20 Chrome tests against warm SAM passed. The browser checked actual audio samples, changing joints, mute, replay, fallback and approval gating. Final listening on the owner’s speakers remains open.

### Interactive Christmas yard on 18 December 2026

The [new world report](docs/world/README.md), [13 screenshots](docs/world/index.html) and [silent recording](docs/world/walkthrough.webm) cover the canonical mission from arrival through checked approval, scheduled departures and return to Operations. The local backend remained unchanged. All 65 Python tests, 17 frontend tests and 19 live Chrome tests passed, as did TypeScript and the production build. The retry test caught a missing comparison and passed after restoring both result rows. Rendered motion measurements verified joint movement, the approach, stationary previews and staggered approved departures. Browser speech was removed. Seven licensed or original male reaction clips, physical phone checks and owner acceptance remain open. See the report for a cold rendering stall observed in headless Chrome.

### Bilingual operations, driver instructions and winter rescue on 18 December 2026

The [implementation report](docs/product/README.md), [23 screenshots](docs/product/index.html) and [recording](docs/product/walkthrough.webm) cover the shared approval journey. SAM reused the verified image. The final run passed 65 Python tests, 14 frontend tests, TypeScript compilation, the production build and 17 Chrome tests against SAM. Prepared two independent 27-point grids. The canonical default still gives 25 on time, 5 late, none unassigned and ₹1,800 modeled cost against ₹3,000. Device voice playback was unavailable in the test environment. Human usability, language quality and physical phone testing remain open.

### Local runtime repair on 18 December 2026

The previous warm container matched image `a4812724e2a9`, with 10 of 27 Python files different from the workspace. Chrome reproduced a 200 response with missing `draft_plan_id`. Comparison also lacked `base_state_version`, `base_approval_revision` and `comparison.recommended_alternative_kind`. No validator changes were needed.

The original Windows-mounted context scan through WSL took 119 seconds for 8,806 files totaling approximately 229 MB, including frontend dependencies and the local virtual environment. The [launcher](scripts/local_sam.py) stages 31 files totaling 229,274 bytes in Linux temporary storage. It builds from `template.yaml` and starts the generated image with warm containers. A dependency-cached build took 34 seconds. Runtime source checks matched all 27 files. The original container was removed during the rebuild, so its ephemeral SQLite sessions could not be migrated.

The running Vite development server at `http://127.0.0.1:5173/` and SAM at `http://127.0.0.1:3000` passed 10 browser tests without prepared sensitivity grids. An additional Chrome check created, compared, saved, approved, switched modes and restored the checked canonical optimum after reload. See the [startup instructions](README.md#run-the-api-locally).

### Earlier visual redesign verification

The [premium visual redesign](docs/premium/README.md) is implemented. The existing controller drives both modes. The [30-image gallery](docs/premium/index.html) documents the end-to-end journey in Chrome at two viewport sizes. The local backend image was reused.

## Earlier corrective pass

On 18 December 2026 the [corrective review](docs/corrective-review.md) covered all ten findings, delivery of Operations Mode and a shared application controller. Christmas Mode remains functional. The [earlier screenshots](docs/corrective-review.md#visual-review) show the pre-redesign interface.

The current local run passed 65 Python tests, 7 Vitest tests, TypeScript compilation, the Vite production build, SAM lint and container build, and 8 Playwright tests against SAM with SQLite. Canonical CP-SAT was optimal with 25 on time, 5 late, 0 unassigned and ₹1,800 modeled cash cost. The seeded comparison was partial with an optimal CP-SAT result. All 54 precomputed plans passed independent feasibility checks. No cloud deployment or Git operations were performed.

## Stage status

1. **Logistics foundation — complete.** Validated domain models, synthetic provenance, canonical 30-shipment case, and reproducible seeded scenarios.
2. **Optimization intelligence — complete for the implemented model.** Departure candidates, leave/hold/confirmed-spare alternatives, smart heuristic, bounded CP-SAT, independent feasibility checker, and small exhaustive-optimum test.
3. **Decision intelligence — complete.** Versioned comparisons, estimated-versus-realized evaluation, delay/budget sensitivity precompute, deterministic timeout fallback, and stale approval rejection.
4. **Weather — implemented with a limitation.** Open-Meteo forecast adapter has attribution, units, timestamps, cache labeling, and explicit errors. IEM METAR coverage remains unverified and is not wired.
5. **API — implemented; corrective regression suite passes.** Scenario catalogue, JWT-subject-owned sessions, solve/compare, plan retrieval, approval, sensitivity retrieval, weather, and health. Pydantic validates requests/responses; owner checks, deduplication, state versions, stale approval eligibility, and concurrency rules have focused tests.
6. **AWS infrastructure — prepared, not deployed.** SAM HTTP API/Lambda container, DynamoDB adapter and limited IAM policy, JWT authorizer configuration, exact-origin CORS, and request throttling. SAM lint and container build pass. Live DynamoDB and deployed identity-provider behavior remain unverified.
7. **Testing/evaluation — verified locally.** The Python 3.12 suite passed 65 tests. In the earlier benchmark CP-SAT and smart heuristic were paired on 100 varied synthetic 30-shipment scenarios; there were 0 wins, 100 ties, 0 losses, and no feasibility violations. This cohort does not demonstrate a quality improvement or represent real fleet operations.
8. **Local end-to-end — verified.** SAM local HTTP workflow covered session creation, comparison, canonical solve, selection and approval of a spare alternative, independent plan checks, sensitivity retrieval, stale-plan status, and representative failure responses.
9. **Frontend integration — verified with local SAM.** Operations and Christmas share state and support comparison, review, recovery from failed requests, draft restoration and human approval. [Browser regression tests](frontend/browser/dispatch.spec.mjs) include desktop and mobile Chrome layouts.

## Historical verification on 17 December 2026

- Python 3.12.3: `PYTHONPATH=src python -m pytest -q` — **57 passed in 15.03s**.
- `sam validate --lint --template-file template.yaml` — passed.
- `sam build --template-file template.yaml` — passed; x86_64 Python 3.12 Lambda image built with Docker Engine 29.1.3. Finch was not validated.
- Local SAM HTTP workflow at `http://127.0.0.1:3000`: health `200`; session creation `201`; full comparison `200`; invalid scenario `400`; stale version `409`; unaffordable hold `409 no_feasible_plan`.
- CORS preflight: allowed origin `http://localhost:5173` received `200` with the configured allow-origin header; `https://untrusted.example` received `200` without an allow-origin header.
- Canonical CP-SAT result: `OPTIMAL`, 25 on-time / 5 late / 0 unassigned, ₹1,800 cash cost against a ₹3,000 budget.
- All five comparison alternatives were available and checked: leave, hold, spare, smart heuristic, and CP-SAT. Leave/hold/spare and CP-SAT reported `OPTIMAL`; heuristic reported `HEURISTIC`.
- The operator-selected spare plan was persisted and approved. Its selected departures were `PRIMARY-000` and `SPARE-1100`; the plan was independently feasible with no violations. Approval revision advanced to 1, and a competing plan based on revision 0 became stale and approval-ineligible. A repeated solve request was deduplicated.
- An independent `check_plan` invocation against the Lambda container independently verified both the canonical CP-SAT and approved selected-spare plans: feasible, zero violations.
- Precomputed sensitivity returned 17 delay and 10 budget points, all current and `OPTIMAL`, with four delay and two budget transition brackets. One immediate post-precompute GET returned `404`; repeated session and sensitivity reads succeeded. The cause of this one-off response is unresolved.
- The standalone paired benchmark run produced 100 unique scenario hashes and zero solver failures. CP-SAT was `OPTIMAL` in 100/100 cases; both strategies had zero feasibility violations; results tied on objective in all 100 comparisons. Mean runtimes were 48.33 ms (CP-SAT) and 4,723.68 ms (smart heuristic). The full seeded case evidence is in [docs/paired-benchmark-results.json](docs/paired-benchmark-results.json).
- The SAM local authorizer is bypassed in local development; this workflow does not validate JWT enforcement.
- Final frontend browser workflow against local SAM: the canonical scenario catalogue loaded; a session was created and later resumed; all five comparison strategies returned; the operator selected and saved a checked hold plan (15 on-time / 15 late / 0 unassigned / ₹960); and approval returned with revision 1. The warm Lambda precompute command stored 17 delay and 10 budget points. On resume, the UI displayed those version-1 samples, all `OPTIMAL`, with four delay and two budget brackets. An unsupported scenario ID returned `400 validation_error`.
- Frontend tests: `npm test` — **5 passed, 0 failed**. `npm run build` — strict TypeScript check and Vite production build passed. Standalone runtime plan: **3 passed, 0 failed** (production build, tests, and dev-server home HTTP `200`); Node `v22.13.0`, npm `11.2.0`.
- Interactive browser viewports: desktop `1440×1100` and mobile `390×844`; welcome, API connection, scenario creation/resume, comparison, hold selection, checked plan, approval dialog/celebration, and populated sensitivity were exercised. Opening and approved-plan/sensitivity screenshots were captured in the conversation. The eval plan used the HTTP-probe fallback rather than a reusable Playwright spec.

## Known limitations and deployment prerequisites

- **Do not expose SAM local.** SAM local does not enforce the configured JWT authorizer. In deployed infrastructure, configure a restricted Cognito-compatible user pool, disable public self-registration, set the intended frontend origin and app-client audience, and verify authorization with real tokens before launch.
- No AWS resources were deployed. Live DynamoDB transactions, API Gateway JWT behavior, IAM behavior, deployed throttling, and CloudWatch telemetry have no live-cloud verification evidence. Obtain explicit approval before provisioning.
- The paired cohort is reproducible synthetic input, not a real fleet or independent statistical sample. CP-SAT tied the smart heuristic on objective in every case; no quality advantage is claimed. Runtime results are machine- and workload-dependent.
- Sensitivity is bounded and intentionally precomputed outside the synchronous API request. It returns sampled brackets, not continuous or exact thresholds.
- Only Open-Meteo is wired; IEM coverage remains unverified. Weather is contextual evidence and does not determine highway speed.
- The prior sensitivity `404` has not been conclusively traced: truncating the last character of a known session ID reproduces `404`, while the complete ID returns `200`, but the original request URL was not retained. The frontend sends the complete encoded session ID.
- The frontend is a local integration prototype. It has not been validated against a deployed authenticated API, live DynamoDB, or browsers beyond local Chrome. No external identity provider or dispatch integration has been configured.
- The current automated UI tests use local Chrome with emulated viewport sizes. Other browsers, physical devices and audible speech still need manual review.

## Frontend integration

See [docs/frontend-integration.md](docs/frontend-integration.md) for response shapes, endpoint paths, supported scenarios, request/version rules, error codes, local CORS/auth caveats, and startup commands. See [docs/api-contract.md](docs/api-contract.md) for the canonical API contract and precompute workflow. The API was verified through SAM local; deployed API behavior remains unverified.
