# FogChain frontend integration handoff

This document describes the current Lambda API contract. The design review used isolated SAM on port 3002. The subsequent local runtime verification used port 3000 with the Vite development server at http://127.0.0.1:5173/. Commands below use the default port 3000. No API Gateway URL has been provisioned. Use the local base URL below for development and the `ApiUrl` CloudFormation output after an explicitly approved deployment.

See the [current presentation architecture and QA evidence](product/README.md). For tests against the running numeric development origin, set `FOGCHAIN_LIVE=1` as described in the [frontend guide](../frontend/README.md).

## Base URL and security

- Local development: `http://127.0.0.1:3000`
- Use `http://127.0.0.1:5173` with the WSL launcher. For the Playwright preview pass `--origin http://localhost:5173`. The server accepts one exact origin.
- Deployed requests must send `Authorization: Bearer <JWT>` from the configured Cognito-compatible user pool. The deployed API template requires an issuer and audience and uses an exact-origin CORS allowlist.
- **SAM local skips the configured JWT authorizer.** The local API is unauthenticated and is for local development only; do not expose it to untrusted clients or use real operational data.
- Requests and responses are JSON. Responses include `Cache-Control: no-store`.

For browser requests, send `Content-Type: application/json` for POSTs and add the bearer token only when a real identity provider has been configured. Never put a Cognito client secret in frontend code.

## Supported scenarios and policies

`GET /scenarios` returns the catalogue. The currently supported create-session request IDs are:

| Request `scenario_id` | Shipments | Notes |
|---|---:|---|
| `CANONICAL-30` | 30 | Canonical synthetic scenario; deterministic for a given seed. |
| `SEEDED-100` | 100 | Reproducible generated case; its returned scenario ID includes the seed, for example `SEEDED-20261217-100`. |

Both carry synthetic provenance; neither represents real fleet, carrier, or customer data. Policies are `economy`, `balanced`, and `service_first`. The delay supplied to solve/compare is an estimate available at planning time, not a realized future outcome. Deployed sessions are private to the authenticated JWT subject; attempts by another user return `404`. The local SAM environment explicitly uses the separate `local` owner.

## Current integration

Use the [frontend guide](../frontend/README.md) and [corrective review](corrective-review.md) for the current local workflow, evidence and screenshots. Operations and Christmas share a controller. Both need the updated API contract. The browser validates successful responses before rendering them.

## Earlier frontend verification on 17 December 2026

The React/Vite interface is available in [`frontend/`](../frontend/), with setup and local run instructions in [`frontend/README.md`](../frontend/README.md). The earlier test used `http://localhost:5173` with the template’s default CORS origin. The current launcher defaults to the numeric loopback address.

The browser was exercised against the running SAM API: health and catalogue connected; the UI created a synthetic canonical session; a complete comparison returned all five strategies; the operator selected and saved the available `hold` alternative; the persisted plan was independently checked and retrieved; sensitivity retrieval returned `200` with no precomputed samples; and the UI recorded approval after explicit confirmation, advancing the approval revision to 1. The displayed hold-plan outcome was 15 on-time, 15 late, 0 unassigned, and ₹960 cash cost. The UI showed the post-approval celebration and clearly stated that no vehicle was dispatched. A malformed scenario request returned `400 validation_error`.

The final frontend rerun repeated the create/compare/select/approve flow, then resumed the exact session ID and verified the approved hold plan was restored. The warm SAM Lambda container precomputed the matching sensitivity grid; the UI displayed 17 current delay samples and 10 current budget samples, all `OPTIMAL`, with four delay and two budget decision brackets. An unsupported scenario ID returned `400 validation_error`. Approval was recorded at revision 1; it did not dispatch a vehicle.

Frontend verification used Node `v22.13.0` and npm `11.2.0`: `npm test` passed **5/5** client tests; `npm run build` passed strict TypeScript checking and Vite production bundling. Standalone runtime validation passed **3/3** assertions (build, tests, and dev-server home `200`). The UI was exercised at desktop `1440×1100` and mobile `390×844`; opening, approved-plan, and populated-sensitivity screenshots were captured in the conversation. The runtime plan used its documented HTTP-probe fallback; the click-through was tested interactively against SAM rather than emitted as a reusable Playwright spec.

The historical sensitivity `404` cannot be attributed conclusively because its original request URL was not retained. The ID truncation hypothesis is reproducible: a known complete session ID returned `200`, while the same ID with its final character removed returned `404`. This supports truncation as a likely explanation but does not prove that the earlier request was truncated. The frontend client URL-encodes and sends the complete session ID; a newly created full-ID session returned `200` for sensitivity with `available: false`.

## Latest local SAM verification

On 2026-12-17, a fresh `CANONICAL-30` session was created (`201`), compared (`200`, complete), solved, and approved through the local HTTP API. The comparison returned all five alternatives as available and checked: leave, hold, spare, smart heuristic, and CP-SAT. Leave/hold/spare and CP-SAT reported `OPTIMAL`; the heuristic reported `HEURISTIC`. The selected spare alternative executed both leave and spare departures, was independently checked (`checked: true`), persisted, and approved. Approval advanced the revision to 1; the competing CP-SAT plan based on revision 0 became stale and approval-ineligible.

The canonical CP-SAT solve returned `OPTIMAL`, `checked: true`, 25 on-time, 5 late, 0 unassigned, and ₹1,800 cash cost against a ₹3,000 budget. Precomputation in the warm Lambda container stored 17 delay and 10 budget points; the sensitivity endpoint returned all points as current, every point `OPTIMAL`, with four delay and two budget flip brackets. Failure checks returned `400` for an invalid scenario, `409` for a stale version, and `409 no_feasible_plan` for an unaffordable hold. CORS preflight returned `200` with the allow-origin header for `http://localhost:5173`; `https://untrusted.example` received no allow-origin header. The reported one-off sensitivity `404` is not proven to have resulted from truncation; the reproducible full-versus-truncated ID behavior is documented above. The local SAM authorizer is bypassed; this verification does not test JWT enforcement.

## Endpoints

All paths below are relative to the base URL. Session and plan IDs are opaque response values; do not construct them in the client.

| Method and path | Request | Success |
|---|---|---|
| `GET /health` | None | `200`, service health |
| `GET /scenarios` | None | `200`, supported scenario catalogue and provenance |
| `POST /sessions` | `{"scenario_id":"CANONICAL-30","seed":4242}` | `201`, isolated session |
| `GET /sessions/{session_id}` | None | `200`, current version and scenario snapshot |
| `POST /sessions/{session_id}/compare` | Current `expected_state_version`, optional delay/budget/policy and `max_solve_time_seconds` (default/max 2) | `200` complete or `206` partial, five alternatives |
| `POST /sessions/{session_id}/solve` | Request ID, expected state and approval revisions, optional `selected_alternative_kind` and inputs | `200`, persisted, independently checked plan plus freshness/eligibility |
| `GET /sessions/{session_id}/plans/{plan_id}` | None | `200`, plan plus freshness/approval eligibility |
| `POST /sessions/{session_id}/approve` | Request ID, plan ID, expected state and approval revisions | `200`, human approval only |
| `GET /sessions/{session_id}/sensitivity` | None | `200`, explicit `available` and `is_current` flags, with `sensitivity: null` if not precomputed |
| `GET /weather/current?latitude=…&longitude=…&location_label=…` | Query parameters | `200`, attributed Open-Meteo weather context |

### Create a session

```http
POST http://127.0.0.1:3000/sessions
Content-Type: application/json
```

```json
{
  "scenario_id": "CANONICAL-30",
  "seed": 4242
}
```

Verified response shape (`201`; IDs and expiration are generated at runtime):

```json
{
  "session_id": "SESSION-<opaque-id>",
  "scenario_id": "CANONICAL-30",
  "state_version": 1,
  "approved_revision": 0,
  "shipment_count": 30,
  "provenance": {
    "kind": "synthetic",
    "source": "canonical-synthetic-generator",
    "seed": 4242,
    "generator_version": "fogchain-scenarios-1",
    "observed_at": null,
    "fetched_at": null,
    "valid_for": null,
    "source_url": null,
    "quality_notes": [
      "Illustrative synthetic logistics data; not company records."
    ]
  },
  "expires_at": "<ISO-8601 timestamp>"
}
```

### Compare alternatives

Comparison is read-only. Match the response base fields to the session snapshot and compare the exact inputs. A preview can model the next version without advancing the stored session. Identify the recommendation by `recommended_alternative_kind` because more than one strategy can produce the same plan ID. It returns alternatives of kinds `leave`, `hold`, `spare`, `smart_heuristic`, and `cp_sat`; an unavailable alternative explains why it has no plan. Spare choices come from scenario-confirmed resources only. Each alternative distinguishes its `status` (`available`, `unavailable`, or `timeout`), tri-state `available` (`true`, `false`, or `null`), permitted and executed actions, solver status, freshness, and whether it is approval-eligible. Timed-out strategies return `available: null`; any strategy timeout makes the overall response `206` with `comparison.is_complete: false`. The comparison has one shared two-second maximum budget.

```http
POST http://127.0.0.1:3000/sessions/{session_id}/compare
Content-Type: application/json
```

```json
{
  "expected_state_version": 1,
  "estimated_delay_minutes": 120,
  "budget_rupees": 3000,
  "policy": "balanced",
  "max_solve_time_seconds": 2
}
```

Verified response excerpt for the canonical scenario (the actual response contains all alternative plans):

```json
{
  "base_state_version": 1,
  "base_approval_revision": 0,
  "comparison": {
    "scenario_id": "CANONICAL-30",
    "scenario_version": 1,
    "estimated_delay_minutes": 120,
    "budget_rupees": 3000,
    "is_complete": true,
    "recommended_plan_id": "PLAN-<opaque-id>",
    "recommended_alternative_kind": "cp_sat",
    "alternatives": [
      {
        "kind": "leave",
        "status": "available",
        "available": true,
        "permitted_actions": ["leave"],
        "executed_actions": ["leave"],
        "solver_status": "OPTIMAL",
        "timed_out": false,
        "is_fresh": true,
        "approval_eligible": false,
        "plan": {
          "recommended_action": "leave",
          "solver_status": "OPTIMAL",
          "checked": true,
          "metrics": {
            "shipment_count": 30,
            "on_time_count": 10,
            "late_count": 0,
            "unassigned_count": 20,
            "cash_cost_rupees": 0,
            "budget_rupees": 3000
          }
        }
      },
      {
        "kind": "spare",
        "status": "available",
        "available": true,
        "permitted_actions": ["leave", "spare"],
        "executed_actions": ["leave", "spare"],
        "solver_status": "OPTIMAL",
        "timed_out": false,
        "is_fresh": true,
        "approval_eligible": false,
        "plan": {
          "recommended_action": "combined",
          "solver_status": "OPTIMAL",
          "checked": true,
          "metrics": {
            "shipment_count": 30,
            "on_time_count": 25,
            "late_count": 5,
            "unassigned_count": 0,
            "cash_cost_rupees": 1800,
            "budget_rupees": 3000
          }
        }
      }
    ]
  }
}
```

The excerpt omits plan fields and three alternatives for readability. Each full plan includes selected departures, shipment assignments, metrics, explanation codes, solver status, and the independent-check flag. `delivered_count` is separate from on-time and late shipment counts. If hold or spare cannot actually be executed within the budget or constraints, the alternative is unavailable with `plan: null` and an explanatory reason; a leave-only fallback is not labeled as a hold/spare plan.

### Solve, inspect, and approve

Create a stored plan with the inputs selected after comparison. Generate a unique `request_id` per logical operation and retain it across retries of that exact request.

```http
POST http://127.0.0.1:3000/sessions/{session_id}/solve
Content-Type: application/json
```

```json
{
  "request_id": "solve-demo-001",
  "expected_state_version": 1,
  "expected_approval_revision": 0,
  "selected_alternative_kind": "cp_sat",
  "estimated_delay_minutes": 120,
  "budget_rupees": 3000,
  "policy": "balanced",
  "max_solve_time_seconds": 1.5
}
```

Verified result for this canonical input: action `combined`, solver status `OPTIMAL`, `checked: true`, 25 on-time, 5 late, 0 unassigned, and ₹1,800 cash cost against a ₹3,000 budget. Full response shape:

```json
{
  "state_version": 1,
  "approved_revision": 0,
  "deduplicated": false,
  "selected_alternative_kind": "cp_sat",
  "is_current": true,
  "is_approved": false,
  "stale": false,
  "approval_eligible": true,
  "plan": {
    "plan_id": "PLAN-<opaque-id>",
    "scenario_id": "CANONICAL-30",
    "scenario_version": 1,
    "base_approval_revision": 0,
    "policy": "balanced",
    "recommended_action": "combined",
    "solver_status": "OPTIMAL",
    "selected_departure_ids": ["PRIMARY-000", "SPARE-1100"],
    "assignments": [
      {
        "shipment_id": "READY-01",
        "departure_id": "PRIMARY-000",
        "unassigned_reason": null,
        "shipment_state": "ready"
      }
    ],
    "metrics": {
      "shipment_count": 30,
      "on_time_count": 25,
      "late_count": 5,
      "unassigned_count": 0,
      "delivered_count": 0,
      "total_tardiness_minutes": 300,
      "cash_cost_rupees": 1800,
      "service_penalty_rupees": 1500,
      "change_penalty_rupees": 0,
      "budget_rupees": 3000
    },
    "checked": true,
    "explanation_codes": [
      "multiple_departure_actions_selected",
      "assignments_respect_estimated_readiness"
    ]
  }
}
```

The assignment array above shows one representative item; the actual response includes one typed assignment per shipment. Use the returned `plan_id` to retrieve `GET /sessions/{session_id}/plans/{plan_id}`. That endpoint returns the full plan plus `is_current`, `is_approved`, `stale`, and `approval_eligible`. A comparison result itself is not persisted or approvable: submit its chosen `selected_alternative_kind` and scenario inputs to `/solve`, which recomputes and stores the alternative. The solve response's `approval_eligible` reflects the current approval revision even on an idempotent retry.

Approve only after showing the plan to a human and confirming `approval_eligible: true`:

```http
POST http://127.0.0.1:3000/sessions/{session_id}/approve
Content-Type: application/json
```

```json
{
  "request_id": "approve-demo-001",
  "plan_id": "PLAN-<opaque-id>",
  "expected_state_version": 1,
  "expected_approval_revision": 0
}
```

The receipt preserves `approved: true`, `human_approval_only: true`, the approved `state_version` and the original `approval_revision`. Compare the receipt with `current_state_version`, `current_approval_revision` and `current_approved_plan_id`. Reconcile the latest session and plan detail before celebrating. Approval never dispatches a vehicle.

### Sensitivity

```http
GET http://127.0.0.1:3000/sessions/{session_id}/sensitivity
```

The endpoint only returns precomputed results for the current scenario version. When no result is available, the response is `200` with `{"available":false,"is_current":false,"sensitivity":null}`. A verified precompute returned 17 delay points (0–240 minutes in 15-minute steps) and 10 budget points; every sample had `OPTIMAL` status. The sampled delay brackets were 0–15, 60–75, 120–135, and 180–195 minutes. Budget brackets were ₹900–₹1,200 and ₹1,500–₹1,800. Brackets describe adjacent tested samples, not exact thresholds.

Precompute outside the synchronous HTTP request, using the same store as the session. For the standard SAM local process, run this inside its warm Lambda container:

```bash
docker exec -e FOGCHAIN_STORE=sqlite \
  -e FOGCHAIN_DB_PATH=/tmp/fogchain.sqlite3 \
  <SAM_CONTAINER_ID> \
  python -m fogchain.api.precompute_sensitivity --session-id <SESSION_ID>
```

The full result, with all points and flip brackets, is returned by the GET endpoint. Do not query DynamoDB directly from the browser.

## State, versions, and retries

- On resume, use the session’s nullable `draft_plan_id` first and then `approved_plan_id`. Load plan detail and verify its identity and eligibility.
- The client retains unresolved request IDs by operation, session and full request body in memory. A changed payload gets a new ID. After a reload, resume before attempting a new write.
- New sessions start at `state_version: 1` and `approved_revision: 0`.
- Send the latest state version on every compare and solve. Compare does not mutate the session. If solve inputs differ from the current planning inputs, the persisted scenario version advances; use the version returned by the API thereafter.
- Approval must target the current plan and match both the current state version and approval revision. A successful approval increments only the approval revision.
- After any plan is approved, competing plans based on the previous approval revision are returned as `stale: true` and `approval_eligible: false`, both from plan retrieval and deduplicated solve responses.
- Solve and approve request IDs are scoped to a session. Repeating the same ID with the same payload is idempotent; reusing it with a different payload returns `409 idempotency_conflict`.
- A stale version/revision, infeasible approval, or stale plan returns `409 version_conflict` or another documented conflict code. Refresh the session and ask the user to review before retrying; do not blindly retry approval with new versions.
- Sensitivity data is version-bound. Recompute it after any planning-input change.

## Errors

Error responses have this envelope (validation errors may additionally include `details`):

```json
{
  "error": {
    "code": "version_conflict",
    "message": "session state version is stale"
  }
}
```

Verified stale-version request: HTTP `409` with the envelope above. Other documented statuses: `400` malformed/invalid request, `401` missing JWT subject, `404` unknown route/resource or another user's session, `409` state/idempotency/approval conflict, `410` expired session, `413` body over 64 KiB or conservative DynamoDB item-size limit, `502` unavailable weather without a usable cache, `503` persistence unavailable, and `504` selected strategy timeout. Comparison timeouts return `206` and a structured partial response, not the error envelope. Authentication failures in deployment are normally returned by API Gateway before the Lambda handler.

## Exact local startup commands

Validated on WSL Ubuntu 24.04 with Python 3.12.3, SAM CLI 1.175.0, and Docker Engine 29.1.3. Finch was not validated. From WSL, in the repository:

```bash
cd "/mnt/c/Users/Arya Manve/Desktop/New folder"
python3.12 -m venv "$HOME/.venvs/fogchain"
source "$HOME/.venvs/fogchain/bin/activate"
python -m pip install -r requirements.txt -r requirements-dev.txt
PYTHONPATH=src python -m pytest -q
sam validate --lint --template-file template.yaml
python3 scripts/local_sam.py
```

In another terminal:

```bash
curl http://127.0.0.1:3000/health
curl http://127.0.0.1:3000/scenarios
```

Then create a session as shown above and use its returned ID for the remaining calls. `--warm-containers EAGER` is required for the local `/tmp` SQLite database to persist between requests to the same warm function container. Stopping SAM discards that local state. The API has not been deployed; the deployment URL, identity provider, and real allowed origin remain deployment-time configuration.
