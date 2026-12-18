# FogChain HTTP API contract

The Lambda handler accepts API Gateway HTTP API payload format 2.0. All responses are JSON with `Cache-Control: no-store`; request and response models reject unknown fields or validate the typed response before serialization. Session ids are opaque and expire after the configured TTL (8 hours by default).

Deployed API routes require a Cognito-compatible JWT in `Authorization: Bearer <token>`. The Lambda handler binds each session to the JWT `sub` and checks ownership before every session, plan, approval, solve, compare, and sensitivity operation; an unknown or other user's session returns the same `404`. The SAM template requires the user-pool issuer and app-client audience as deployment parameters, applies the authorizer to every route, and restricts CORS to one exact frontend origin. Local SAM explicitly uses `FOGCHAIN_AUTH_MODE=local`; this is development-only and is not a production security boundary. Do not deploy until the team has configured a restricted user pool with self-registration disabled and the intended frontend origin. Approval records an operator decision only; it never dispatches a vehicle.

## Routes

| Method and path | Request | Success response |
|---|---|---|
| `GET /health` | — | `{status, service, api_version}` |
| `GET /scenarios` | — | Synthetic scenario catalogue with counts and provenance |
| `POST /sessions` | `{scenario_id: "CANONICAL-30" \| "SEEDED-100", seed?}` | `{session_id, scenario_id, state_version, approved_revision, shipment_count, provenance, expires_at}` |
| `GET /sessions/{session_id}` | — | Versioned session and scenario snapshot including nullable `draft_plan_id` and `approved_plan_id` |
| `POST /sessions/{session_id}/solve` | `{request_id, expected_state_version, expected_approval_revision, selected_alternative_kind?, estimated_delay_minutes?, budget_rupees?, policy?, max_solve_time_seconds?}` | Recomputed, independently checked and persisted plan, selected kind, solver status, freshness, approval eligibility and idempotency flags |
| `POST /sessions/{session_id}/compare` | `{expected_state_version, estimated_delay_minutes?, budget_rupees?, policy?, max_solve_time_seconds?}` | Leave, hold, confirmed-spare, heuristic, and CP-SAT alternatives; no state mutation; `206` if one or more strategies time out |
| `GET /sessions/{session_id}/plans/{plan_id}` | — | Plan details plus `is_current`, `is_approved`, `stale`, and `approval_eligible` |
| `POST /sessions/{session_id}/approve` | `{request_id, plan_id, expected_state_version, expected_approval_revision}` | Human approval receipt and current session metadata |
| `GET /sessions/{session_id}/sensitivity` | — | `200` with `available` and `is_current`; version-matched samples when precomputed, otherwise `sensitivity: null` |
| `GET /weather/current?latitude=…&longitude=…&location_label=…` | — | Open-Meteo forecast context with units, valid/retrieved time, attribution, and provenance |

`ServicePolicy` values are `economy`, `balanced`, and `service_first`. Delay values in solve/compare are estimates available at decision time; realized outcomes are never accepted as planning inputs.

The deployed HTTP API accepts browser requests only from the configured exact origin, allows `Authorization` and `Content-Type`, and throttles default routes to 10 requests/second with a burst of 20. API Gateway handles CORS preflight `OPTIONS` requests without requiring a JWT; the application routes remain authenticated. Do not use wildcard origins or put Cognito client secrets in the browser.

### Version and idempotency rules

- Every solve and comparison supplies the state version it read. The compare envelope includes `base_state_version` and `base_approval_revision`. The nested `comparison.scenario_version` can be one higher for edited inputs. Only saving persists that change. Use the original base versions and exact preview inputs to solve. A conflicting write returns `409 version_conflict`.
- Use `comparison.recommended_alternative_kind` to identify the recommended strategy. Several strategies can share `recommended_plan_id`. Both fields are null when the unrestricted strategy returns no plan. Otherwise the lowest returned checked objective wins, with ties favoring CP-SAT.
- A successful new solve records the latest draft. Approval clears that pointer. Resume the draft first, falling back to the last approved plan. Recheck plan detail and session versions before displaying approval. Old stores without a recorded draft cannot reconstruct its identity automatically.
- An approval receipt identifies the original `session_id`, `plan_id`, `state_version`, and `approval_revision`, even on replay. The response also contains `approved`, `human_approval_only`, `deduplicated`, `current_state_version`, `current_approval_revision` and `current_approved_plan_id`. A successful historical receipt alone does not establish current approval.
- Solve and approval `request_id` values are scoped to a session. Replaying the same id and payload returns the prior result; reusing the id with a changed payload yields `409 idempotency_conflict`.
- Each approved plan must match the current scenario version and approval revision, carry the independent-check flag, and pass the independent feasibility checker again. Concurrent or stale approvals are rejected.
- `selected_alternative_kind` accepts `leave`, `hold`, `spare`, `smart_heuristic`, or `cp_sat` (default). The server recomputes that alternative; clients do not submit plan payloads. A hold or spare selection must actually execute its required action and be feasible within the current budget.
- Comparison results are not persisted. Call `/solve` with the chosen `selected_alternative_kind` and the same scenario inputs to create a versioned stored plan before submitting its plan id to `/approve`.
- A prior plan remains retrievable after a new solve. It exposes `is_current`, `is_approved`, `stale`, and `approval_eligible`; after another plan is approved, competing plans based on the old approval revision are stale and ineligible.
- The comparison has one shared wall-clock budget (default and maximum two seconds) across all five strategies. The unrestricted solver runs first with half the remaining time reserved for its strategy. The other strategies share the remaining time, with the smart heuristic last. Strategies without an incumbent at timeout are marked with `status: "timeout"`, `available: null`, and `solver_status: "TIMEOUT"`; checked incumbents from interrupted searches expose `timed_out: true`. Any timeout makes the response `206` and `comparison.is_complete: false`.
- Sensitivity is precomputed outside the synchronous HTTP request and is returned only for the current scenario version. A mismatch is not silently treated as current.

### Errors

Errors use `{ "error": { "code": "...", "message": "..." } }`. Request validation and malformed JSON return `400`; missing/invalid JWT subject returns `401` (deployed requests are normally rejected by API Gateway first); oversized request bodies and DynamoDB items over the conservative 400 KiB guard return `413`; unknown resources/routes and sessions not owned by the caller return `404`; stale state, idempotency conflicts, and infeasible approval return `409`; expired sessions return `410`; a selected solve that exceeds its limit returns `504`; unavailable weather with no usable cache returns `502`; unavailable persistence returns `503`. Partial comparisons return `206` with a structured comparison body rather than the error envelope. Unexpected implementation or infrastructure faults are not converted into success-shaped responses.

## Example

```json
POST /sessions
{
  "scenario_id": "CANONICAL-30",
  "seed": 20261217
}
```

```json
POST /sessions/SESSION-…/solve
{
  "request_id": "solve-demo-001",
  "expected_state_version": 1,
  "expected_approval_revision": 0,
  "selected_alternative_kind": "hold",
  "estimated_delay_minutes": 120,
  "budget_rupees": 3000,
  "policy": "balanced",
  "max_solve_time_seconds": 1.5
}
```

The solve response includes top-level `selected_alternative_kind`, `is_current`, `is_approved`, `stale`, and `approval_eligible` fields alongside the independently checked `plan`. A deduplicated replay computes those status fields against the current session state rather than returning stale eligibility from the original response.

## Offline sensitivity

To keep synchronous API work bounded, run the precompute command against the same local SQLite store (`FOGCHAIN_DB_PATH`) or configured DynamoDB table. In a long-running SAM local session, use its warm function container and run the command in that container; local `/tmp` state is not shared with a separate host process:

```bash
PYTHONPATH=src python -m fogchain.api.precompute_sensitivity --session-id SESSION-…
```

The default computes a 17-point 0–240 minute delay grid at 15-minute steps and up to 10 budget samples from zero through the session's current budget, with a one-second solver limit per point. Each point includes solver status and a checked plan; adjacent action changes are reported as sampled brackets, not exact thresholds. Use `--delays` and `--budgets` to select other comma-separated samples within the model's 17-delay/10-budget limits. The API returns only results matching the current scenario version.

For sessions created by the SAM local process, execute the same command inside its warm container (use the `SAM_CONTAINER_ID` printed by SAM):

```bash
docker exec -e FOGCHAIN_STORE=sqlite \
  -e FOGCHAIN_DB_PATH=/tmp/fogchain.sqlite3 \
  <SAM_CONTAINER_ID> \
  python -m fogchain.api.precompute_sensitivity --session-id SESSION-…
```

For a future deployed run, execute the same command from a trusted operator environment configured with `FOGCHAIN_STORE=dynamodb`, `FOGCHAIN_TABLE_NAME`, the AWS region, and a short-lived IAM role permitted to read the session and conditionally write its sensitivity item. Do not grant the browser direct DynamoDB access. `GET /sessions/{session_id}/sensitivity` then returns the version-matched stored result; a state change makes old results unavailable until recomputed.
