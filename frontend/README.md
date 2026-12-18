# FogChain

Operations is the initial view. Use the header switch to enter or leave Christmas at any time. A single `useFogChain` controller owns the API connection, controls, session, comparison, pending requests, checked draft and approval. The switch changes presentation only. The English/Hindi language switch and Driver View use the same state. See the [product report](../docs/world/README.md) and [recorded walkthrough](../docs/world/walkthrough.webm).

The React/TypeScript frontend presents backend-generated scenarios and plans. All operational counts, costs, alternatives, sensitivity samples, plan status, and approval outcomes come from the FogChain API. The illustrated trucks are symbolic plan visualizations, not GPS tracking. Approval records an operator decision and never dispatches a vehicle.

## Local setup

Prerequisites: Node.js 22.13+ (tested with 22.13.0), npm, AWS SAM CLI, and a Docker-compatible runtime for SAM. The backend's warm Lambda container must stay running in its own terminal.

### Terminal 1 — backend API

From WSL Ubuntu in the repository root with Docker Engine running and SAM on PATH, run the following command. Stop any previous SAM process first. Its SQLite data lives only inside that warm container.

```bash
python3 scripts/local_sam.py
```

SAM serves the API at `http://127.0.0.1:3000`. Local SAM is unauthenticated and is development-only; never expose it to untrusted clients or use real operational data.

### Terminal 2 — frontend

```powershell
Set-Location "C:\path\to\FogChain\frontend"
npm ci
npm test
npm run build
npm run dev
```

Open **http://127.0.0.1:5173/**. The API base defaults to `http://127.0.0.1:3000`. Use the connection settings in the page to change it. The launcher sets CORS to the exact browser origin `http://127.0.0.1:5173`. The template default used by the Playwright preview is `http://localhost:5173`. Those are different origins.

The tested local machine uses Windows PowerShell for frontend commands and Docker Engine through WSL for SAM. If SAM cannot access the container runtime, start Docker Engine in WSL before building or serving the backend.

Rebuild and restart SAM after backend changes. A previously running warm container can still report healthy while serving an older contract. The launcher builds from the current source, bypassing the old image-only shortcut. A newly created session’s GET response must include `draft_plan_id`, even when its value is null.

## Demo workflow

Select Christmas and **Start Mission** for the illustrated opening. The scenario form is available directly in Operations. The mode switch never submits the form. Inspect the inbound truck, cargo, sorting hub or a parked vehicle directly or use the object selector. The planning sheet compares the selected option with leaving on schedule when that baseline is available. **Pause** freezes movement. **Sound on**, **Mute**, **Replay** and **CC** control short local reactions and captions. Enable **Sound on** to hear [five recordings per language](src/world/reactions/README.md). Unavailable cues use captions. Reduced motion skips travel. The approved route compresses waits and depicts planned departure order.

Use **Details** to find the full ID and connection form inside **Engineering evidence**. After confirming approval, open **Driver View** to inspect one truck at a time. The app checks the latest approved revision on entry. This is a local snapshot with no driver authentication. The **Review** link leads to the saved plan. A preview is never approved directly.

1. Start SAM and the frontend as above. Confirm the top-bar API indicator says **API connected**.
2. Choose `CANONICAL-30` or `SEEDED-100`; use the displayed seed to reproduce generated scenarios. Each catalogue entry is explicitly synthetic.
3. Adjust the estimated inbound delay, recovery budget, and service policy. These values are planning inputs, not realized future outcomes.
4. Compare alternatives. A `206` response is shown as partial; timed-out alternatives remain unknown and cannot be selected.
5. Select an available alternative and save it. The API recomputes the selected kind, persists a versioned plan, and runs its independent feasibility check.
6. Review costs, shipment outcomes, explanations, timeline, current/stale status, and approval eligibility. Confirm the approval dialog only after a human review. Approval is not dispatch.
7. Fetch weather context only when an operator can provide a meaningful location label and coordinates. It is separate context; airport or point visibility is not interpreted as highway speed.
8. Prepare sensitivity after the session is at the final state version for the demo, then use **Refresh** in the sensitivity panel.

### Precompute demo sensitivity

Sensitivity is not computed during an HTTP request. Precompute it after the last solve that changes scenario inputs: a solve may advance the session's scenario version and make earlier samples stale. Human approval changes the approval revision but not the scenario version. Keep SAM's warm Lambda container running and use the exact full session ID shown inside **Details → Engineering evidence**.

The SAM startup log identifies its warm function container as `SAM_CONTAINER_ID`. From Windows PowerShell when Docker is available through WSL, set those values to the actual IDs and run:

```powershell
$container = "PASTE_SAM_CONTAINER_ID"
$session = "PASTE_FULL_SESSION_ID"
wsl docker exec -e FOGCHAIN_STORE=sqlite -e FOGCHAIN_DB_PATH=/tmp/fogchain.sqlite3 $container python -m fogchain.api.precompute_sensitivity --session-id $session
```

For a Linux terminal with Docker available directly:

```bash
docker exec -e FOGCHAIN_STORE=sqlite \
  -e FOGCHAIN_DB_PATH=/tmp/fogchain.sqlite3 \
  "$SAM_CONTAINER_ID" \
  python -m fogchain.api.precompute_sensitivity --session-id "$SESSION_ID"
```

Wait for the precompute command to finish successfully, then click **Refresh** in the sensitivity panel. It reports only samples matching the current scenario version. Samples and decision-change brackets are finite tested points; brackets are not exact thresholds. A different session ID, a stale scenario version, or a stopped SAM container will not produce current samples.

## Authentication and privacy

The page's optional bearer-token field is for a future deployed JWT-protected API. The token exists only in React memory and is not placed in local storage, cookies, URLs, source files, or logs. Never enter a client secret. The deployed API must retain its configured JWT authorizer and exact-origin CORS; this UI does not bypass authentication. A browser refresh clears the token.

## Restoring and retrying

Copy the full session ID before leaving the page. Resume loads the last saved unapproved draft if present, otherwise the most recent approval. Unsubmitted edits, comparisons, tokens and unresolved retry IDs live in memory across mode changes only. After a network failure, retry the same save or approval without changing its inputs. The controller reuses the ID for the unresolved payload. A conflict refreshes state for human review.

## Browser regression tests

For the already running local development servers, use an installed Google Chrome and run the following from the frontend directory in PowerShell. The live option skips the build and preview server. Use only a local synthetic demo instance. The suite creates sessions and saves test approvals.

```powershell
$env:FOGCHAIN_LIVE = "1"
$env:FOGCHAIN_TEST_API = "http://127.0.0.1:3000"
npm.cmd run test:browser
```

To include sensitivity restoration, also set `FOGCHAIN_TEST_SESSIONS` to two comma-separated IDs prepared as above. The first needs an unapproved draft. Running `node.exe browser/record-demo.cjs` in the same terminal refreshes the winter yard gallery and silent WebM against the numeric loopback URL. The recorder creates a synthetic session and records an approval. It can run without prepared IDs.

For a separate production-preview run in a fresh terminal, leave `FOGCHAIN_LIVE` unset. Start a warm local SAM test instance with synthetic data using `python3 scripts/local_sam.py --origin http://localhost:5173` from the repository root in WSL. Leave port 5173 free. From this directory run `npm run test:browser`. Playwright builds and previews the production client, creates synthetic sessions and records test approvals. It accepts only a loopback SAM address. The default is port 3000. For review screenshots on the default port use PowerShell as follows.

```powershell
$env:FOGCHAIN_TEST_API = "http://127.0.0.1:3000"
$env:FOGCHAIN_GALLERY = "1"
npm run test:browser
```

Gallery capture updates the JPEGs in `docs/premium`. To include grid checks, set `FOGCHAIN_TEST_SESSIONS` to comma-separated full session IDs with current precomputed samples before running the suite. Use two prepared scenarios for the 22-test run. The first must have a saved, unapproved draft for the restore check. Leave it unset for 20 tests without prepared grids. The older `FOGCHAIN_SCREENSHOTS` flag targets the historical review images. Run `npm run build` afterward to restore the usual API base in the production output.

## Checks and boundaries

```powershell
npm test
npm run build
```

The API client validates response shapes, keeps `206` status, encodes opaque session IDs, and surfaces HTTP/network failures. API version conflicts refresh the session without automatically replaying a mutating action. Sensitivity, weather and plan details remain subject to backend availability and session expiry.

This frontend does not provision AWS resources, contain real fleet records, implement live vehicle tracking, dispatch vehicles, or claim a measured optimizer advantage.
