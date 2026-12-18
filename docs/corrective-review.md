# FogChain corrective review · 18 December 2026

Operations and Christmas use one controller, session and API. The controller owns planning inputs, pending writes, comparison selection, saved plan and approval. A mode switch only changes the view. A human approves a checked plan. No vehicle is dispatched.

## Findings and regression evidence

| Finding | Correction | Evidence |
|---|---|---|
| Edited inputs blocked saving | Compare carries the base state and approval revision. The projected version can advance. Save requires matching inputs and original versions. | Changed delay to 60, then budget to ₹2,700 and policy to service first. The old preview became unsavable. Saving the new Hold preview advanced v1 to v2. |
| Celebration carried into another plan | Current plan ID, scenario version, approval revision, detail flags and control values govern celebration. | Approved Hold, saved Leave, saw no celebration or sparks and restored the new eligible draft. |
| Approval replay changed history | SQLite and DynamoDB adapters preserve the original receipt and return current metadata separately. | Retried revision 1 after another approval. The receipt still said 1 and the session said 2. |
| Request IDs crossed payloads | In-memory retry IDs include operation, session and the full immutable payload. | Dropped real solve and approval responses after execution. Identical retries kept their IDs. A changed strategy got a new one. |
| Heuristic exhausted the deadline | Unrestricted CP-SAT receives the first half of the shared deadline. The remaining strategies share what is left. | The seeded comparison returned HTTP 206 with CP-SAT OPTIMAL and HEURISTIC_TIMEOUT_PARTIAL. Timeout outcomes vary by load. |
| Misleading unassigned reasons | Both engines distinguish physical eligibility, weight and volume, schedule conflicts, additional spend and service/cost choices. | Engine regressions and the browser’s zero-budget case, which showed 20 budget-limited shipments. These reasons describe insertion into the chosen schedule. Replanning can change them. |
| Duplicate recommendation badges | Use the recommended strategy kind with a matching checked plan. | The canonical comparison marked CP-SAT even when another strategy returned the same plan ID. |
| Empty coordinates became zero | Validate required fields before numeric conversion and reject non-finite or out-of-range inputs. | Empty fields sent nothing. Explicit zeros reached a controlled network failure. |
| Trucks left the road | Separate SVG placement from motion and show up to three planned departures with the total. | Truck bounds and page width checked on desktop and mobile. |
| Weak responses and missing draft restore | Validate typed nested responses and reconcile saved plan details with the session. Persist a draft pointer atomically and clear it on approval. | A comparison containing an unchecked plan failed closed. A new comparison succeeded. Full-ID resume recovered both draft and approved states. |

## Verification

| Check | Result |
|---|---|
| Python 3.12.3 and pytest | 65 passed in 17.76 seconds |
| TypeScript and Vite | Standalone type check and production build passed |
| Vitest | 7 passed |
| SAM CLI and Docker | Template lint and isolated image build passed. All 27 Python source files matched the running container after line-ending normalization. |
| Playwright with installed Chrome | 6 core journeys and 2 prepared-session checks passed against local SAM in 59.5 seconds |
| Sensitivity | 17 delay and 10 budget samples per scenario. All 54 were independently feasible. Both modes displayed each grid. |

The local run used a separate image tag and warm SAM instance on loopback port 3002 with SQLite. The browser used the production bundle at localhost port 5173. The real API created the synthetic sessions, compared plans, solved and recorded approvals. Playwright deliberately interrupted responses and altered one comparison to exercise failure handling. The weather request was intercepted. See the [run instructions](../frontend/README.md) and [API contract](api-contract.md).

The canonical comparison returned HTTP 200 and five results. The unrestricted optimum had **25 on time, 5 late, 0 unassigned and ₹1,800 cash cost**. The screenshots show an operator-selected Hold alternative with 15 on time, 15 late, none unassigned and ₹960 cash cost. These are synthetic modeled outcomes. The previous paired benchmark was not rerun.

## Visual review

| Mode | Entry | Active session | Mobile |
|---|---|---|---|
| Operations | [Setup](review/operations-start.png) | [Checked Hold draft](review/operations-review.png) | [Full review](review/operations-mobile.png) |
| Christmas | [Winter scene](review/christmas-start.png) | [Approved Hold](review/christmas-approved.png) | [Santa and truck](review/christmas-mobile.png) |

The session ID is masked where visible. Christmas retains its existing illustrated scene. Fog is illustrative, trucks represent plan departures and the approval state drives celebration. The final cinematic redesign awaits art direction.

## Boundaries

- Switching modes preserves unsaved edits. Reloading requires the full ID to resume persisted state. Comparisons, unresolved retry IDs, unsaved edits and tokens remain in memory. Legacy drafts saved before the pointer existed cannot be inferred reliably.
- Local SAM skips the configured authorizer. Live AWS identity, DynamoDB, throttling and cloud deployment were outside this run. The DynamoDB tests use a test double.
- The screenshots use Chrome viewports. Physical devices, other browsers, audible speech synthesis and live forecast retrieval were not verified in this run.
