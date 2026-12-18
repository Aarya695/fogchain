# FogChain

FogChain is a human-operated, weather-aware logistics decision-support prototype. It compares leave, hold, and confirmed-spare recovery plans using reproducible fictional scenarios, Google OR-Tools CP-SAT, and an independently implemented feasibility checker. It does not dispatch vehicles and does not contain real company records.

## Current implementation

Open the [interactive world gallery](docs/world/index.html), watch the [Hindi](docs/world/hindi-reactions.webm) or [English](docs/world/reactions.webm) mission with sound or read the [implementation and QA report](docs/world/README.md). See [local setup and tests](frontend/README.md) for startup commands, exact-origin CORS and sensitivity preparation.

Operations opens by default. Switch to Christmas or Hindi without losing a draft or changing the session. After explicit approval, Driver View shows one vehicle’s planned movements and cargo in a read-only local demonstration. In Christmas, choose **Start Mission**, open the canonical scenario and inspect the inbound truck or sorting hub. The world uses a full-body SVG Santa, independent trucks and localized captions. Select **Sound on** to hear [five recorded reactions in the selected language](frontend/src/world/reactions/README.md). Missing cues use captions.

The [previous product report](docs/product/README.md), [corrective review](docs/corrective-review.md) and [earlier visual gallery](docs/premium/index.html) document prior iterations.


- Validated, provenance-carrying logistics models and deterministic seeded scenarios, including the specification's illustrative 30-shipment case.
- Physical departure candidates, leave/hold/spare baselines, a smart heuristic, bounded CP-SAT optimization, explicit unassigned shipments, and independent verification.
- Versioned plan comparison, estimated-versus-realized replay, bounded sampled sensitivity, and deterministic timeout fallback.
- Open-Meteo current-forecast context with units, attribution, timestamps, cache labeling, and explicit failure behavior. Weather is not used as a road-speed estimate.
- Synchronous Lambda HTTP API, Pydantic request/response contracts, transactional local SQLite sessions, and a conditional-write DynamoDB repository for AWS.
- AWS SAM container packaging and an HTTP API/DynamoDB template. The local runtime defaults to SQLite; the SAM deployment template selects DynamoDB, requires a JWT authorizer configuration, applies exact-origin CORS, and throttles requests.

See [PROJECT_SPEC.md](PROJECT_SPEC.md), [docs/api-contract.md](docs/api-contract.md), [docs/data-assumptions.md](docs/data-assumptions.md), and [docs/weather-sources.md](docs/weather-sources.md). The full master specification v1.0 remains authoritative.

## Requirements

- Python 3.12
- AWS SAM CLI and a Docker-compatible local container runtime (Docker Engine in WSL was used for validation; Finch has not been validated)
- No AWS credentials or cloud resources are needed for local tests and SAM API execution.

From WSL Ubuntu, in the repository directory:

```bash
python3.12 -m venv "$HOME/.venvs/fogchain"
source "$HOME/.venvs/fogchain/bin/activate"
python -m pip install -r requirements.txt -r requirements-dev.txt
PYTHONPATH=src python -m pytest -q
```

The Windows Python versions are not the target runtime. Keep development/testing on Python 3.12 where possible.

## Run the API locally

Start the local container engine if necessary, then build and serve the real Lambda handler through SAM:

```bash
sam validate --lint --template-file template.yaml
python3 scripts/local_sam.py
```

The [local launcher](scripts/local_sam.py) stages the backend in WSL’s Linux filesystem, builds from `template.yaml` and starts the resulting image on loopback port 3000 with `events/local-env.json`. It ignores the temporary `template.local.yaml` shortcut. Stop the previous SAM instance before rebuilding. Replacing the warm container discards its temporary sessions.

In a separate Windows PowerShell terminal at the project root run `npm.cmd --prefix frontend run dev` if Vite is stopped. Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/). Run `npm.cmd --prefix frontend ci` first only on a fresh checkout without dependencies.

`--warm-containers EAGER` keeps SAM's local SQLite `/tmp` database alive between HTTP requests for this development session. The database is ephemeral and disappears when the SAM process stops. Deployed Lambda uses DynamoDB instead.

In another terminal:

```bash
curl http://127.0.0.1:3000/health
curl http://127.0.0.1:3000/scenarios
curl -X POST http://127.0.0.1:3000/sessions \
  -H 'content-type: application/json' \
  -d '{"scenario_id":"CANONICAL-30","seed":20261217}'
```

Use the returned `session_id` in the versioned solve, compare, plan-detail, and approval routes described in [docs/api-contract.md](docs/api-contract.md). [docs/frontend-integration.md](docs/frontend-integration.md) provides the frontend handoff, examples and complete local run sequence. A local HTTP server is development-only.

Local persistence defaults to `./.local/fogchain.sqlite3` when running the handler directly. SAM local uses `/tmp/fogchain.sqlite3` inside its warm Lambda container. To precompute bounded delay/budget sensitivity outside the HTTP request, use the same `FOGCHAIN_DB_PATH` and store settings as the session-creating local process:

```bash
PYTHONPATH=src python -m fogchain.api.precompute_sensitivity --session-id SESSION-…
```

## Run under SAM

The Lambda handler accepts API Gateway HTTP API payload format 2.0. For a one-shot Lambda health request:

```bash
python3 scripts/local_sam.py --build-only
sam local invoke FogChainApi --event events/http-health.json --env-vars events/local-env.json
```

This only builds and runs locally. The deployed SAM template requires a Cognito-compatible JWT issuer and app-client audience, applies JWT authorization to API routes, and permits one configured CORS origin. No identity provider is provisioned by this repository. Before any deployment, configure a restricted user pool (disable public self-sign-up), set the real frontend origin, and review IAM, logging and throttling. **Do not run `sam deploy` or provision AWS resources without explicit approval.** Never expose the local unauthenticated development server to untrusted clients or use it with real operational data.

## Project documents

- [AGENTS.md](AGENTS.md): persistent development constraints.
- [PROJECT_SPEC.md](PROJECT_SPEC.md): concise product and engineering scope.
- [PROGRESS.md](PROGRESS.md): implemented work, current validation, and remaining tasks.
- [DECISIONS.md](DECISIONS.md): architecture decisions and tradeoffs.
- [docs/api-contract.md](docs/api-contract.md): API methods, request/version rules, and error shapes.
- [docs/frontend-integration.md](docs/frontend-integration.md): frontend endpoint handoff and startup commands.
- [frontend/README.md](frontend/README.md): frontend setup, demo workflow, security boundaries, and sensitivity precompute instructions.
- [docs/data-assumptions.md](docs/data-assumptions.md): synthetic data definitions and assumptions.
- [docs/weather-sources.md](docs/weather-sources.md): source provenance and actual integration evidence.
