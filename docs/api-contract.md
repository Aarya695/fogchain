# FogChain HTTP API contract

The Lambda handler accepts API Gateway HTTP API payload format 2.0. All responses are JSON with `Cache-Control: no-store`; request and response models reject unknown fields or validate the typed response before serialization. Session ids are opaque and expire after the configured TTL (8 hours by default).

This prototype has no authentication or authorization layer. Do not expose it to untrusted clients or use real operational data until an approved identity provider and access policy are added. Approval records an operator decision only; it never dispatches a vehicle.

## Routes

| Method and path | Request | Success response |
|---|---|---|
| `GET /health` | — | `{status, service, api_version}` |
| `GET /scenarios` | — | Synthetic scenario catalogue with counts and provenance |
| `POST /sessions` | `{scenario_id: "CANONICAL-30" \| "SEEDED-100", seed?}` | `{session_id, scenario_id, state_version, approved_revision, shipment_count, provenance, expires_at}` |
| `GET /sessions/{session_id}` | — | Versioned session and scenario snapshot |
| `POST /sessions/{session_id}/solve` | `{request_id, expected_state_version, expected_approval_revision, estimated_delay_minutes?, budget_rupees?, policy?, max_solve_time_seconds?}` | Independently checked plan, calculated metrics, version, solver status, idempotency and staleness flags |
| `POST /sessions/{session_id}/compare` | `{expected_state_version, estimated_delay_minutes?, budget_rupees?, policy?, max_solve_time_seconds?}` | Leave, hold, confirmed-spare, heuristic, and CP-SAT alternatives; no state mutation |
| `GET /sessions/{session_id}/plans/{plan_id}` | — | Plan details plus current/approved flags |
| `POST /sessions/{session_id}/approve` | `{request_id, plan_id, expected_state_version, expected_approval_revision}` | Human approval result and incremented approval revision |
| `GET /sessions/{session_id}/sensitivity` | — | Previously precomputed, version-matched delay and budget samples with sampled action-change brackets |
| `GET /weather/current?latitude=…&longitude=…&location_label=…` | — | Open-Meteo forecast context with units, valid/retrieved time, attribution, and provenance |

`ServicePolicy` values are `economy`, `balanced`, and `service_first`. Delay values in solve/compare are estimates available at decision time; realized outcomes are never accepted as planning inputs.

### Version and idempotency rules

- Every solve and comparison supplies the state version it read. A changed input produces a new scenario version; a concurrent state or approval change yields `409 version_conflict`.
- Solve and approval `request_id` values are scoped to a session. Replaying the same id and payload returns the prior result; reusing the id with a changed payload yields `409 idempotency_conflict`.
- Each approved plan must match the current scenario version and approval revision, carry the independent-check flag, and pass the independent feasibility checker again. Concurrent or stale approvals are rejected.
- Comparison results are not persisted. Call `/solve` with the selected scenario inputs to create a versioned stored plan before submitting its plan id to `/approve`.
- A prior plan remains retrievable after a new solve but is marked `is_current: false` and cannot be approved.
- Sensitivity is precomputed outside the synchronous HTTP request and is returned only for the current scenario version. A mismatch is not silently treated as current.

### Errors

Errors use `{ "error": { "code": "...", "message": "..." } }`. Request validation and malformed JSON return `400`; unknown resources/routes return `404`; stale state, idempotency conflicts, and infeasible approval return `409`; expired sessions return `410`; unavailable weather with no usable cache returns `502`. Unexpected implementation or infrastructure faults are not converted into success-shaped responses.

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
  "estimated_delay_minutes": 120,
  "budget_rupees": 3000,
  "policy": "balanced",
  "max_solve_time_seconds": 1.5
}
```

## Offline sensitivity

To keep synchronous API work bounded, run the precompute command against the same local SQLite store (`FOGCHAIN_DB_PATH`) or configured DynamoDB table. In a long-running SAM local session, use its warm function container and run the command in that container; local `/tmp` state is not shared with a separate host process:

```bash
PYTHONPATH=src python -m fogchain.api.precompute_sensitivity --session-id SESSION-…
```

The default computes up to nine delay samples and three budget samples, with a one-second solver limit per sample. Use `--delays` and `--budgets` to select other comma-separated samples within the model's 17-delay/10-budget limits.

For sessions created by the SAM local process, execute the same command inside its warm container (use the `SAM_CONTAINER_ID` printed by SAM):

```bash
docker exec -e FOGCHAIN_STORE=sqlite \
  -e FOGCHAIN_DB_PATH=/tmp/fogchain.sqlite3 \
  <SAM_CONTAINER_ID> \
  python -m fogchain.api.precompute_sensitivity --session-id SESSION-…
```
