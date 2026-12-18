# FogChain product and verification report

18 December 2026 · [Gallery](index.html) · [Silent Chrome recording](walkthrough.webm) · [Local setup](../../frontend/README.md) · [API contract](../api-contract.md)

## Outcome

The local app at [127.0.0.1 on port 5173](http://127.0.0.1:5173/) uses the warm SAM service on port 3000 with synthetic scenarios. The canonical CP-SAT result remains **OPTIMAL with 25 on time, 5 late, 0 unassigned and ₹1,800 modeled cost from ₹3,000 available**. Compared with the scheduled departure alone, the checked plan predicts 15 more shipments on time. The five late shipments stay visible after approval. No vehicles are dispatched. No backend source, deployed resources, authorization policy or optimization objective changed.

## Audit and design response

The initial Chrome walkthrough created a session, compared strategies, saved, explicitly approved, switched modes and restored the decision. The starting point worked. Several details made it difficult to act on the results.

| Observed in the earlier app | Change |
|---|---|
| Setup and engineering information competed with the disruption. | A separate practice setup leads into the truck, cargo, delay and fleet overview. Review disruption leads to the estimate and budget. The diagram describes a transfer, without drawing a geographic route. |
| Matching strategies looked like different actions. | Group exact allocations, retain individual method identity, and label distinct cargo allocations even with identical headline scores. Expand Cargo list before saving. |
| At 390 × 844 the earlier result page measured 3,147 CSS pixels high with Save about 2,039 pixels down. | Jump to the comparison and keep Save available while scrolling through alternatives. In a final 390 × 844 check the page measured 3,414 pixels and the button occupied y 781–829 in the comparison viewport. The full record remains long. |
| A static pose sheet provided little interaction. | A jointed Santa, an approaching inbound truck, a planning board, selectable animated previews and a receipt share real application events. |
| Voice could fail silently and the interface assumed English. | Opt-in playback, explicit fallback and failure text, captions and language switching throughout the workflow. |
| A new session has no sensitivity evidence. | Prepared and checked two 27-point grids in the existing warm container. The panel shows sampled decision changes and their applicable version. |

## Architecture and safeguards

- `App.tsx` composes views, handles focus after actions and lazy-loads Christmas. `useFogChain.ts` owns the session, request identity, connection, policy, language, preview, draft and approval. Language, presentation, replay and animation controls issue no writes. The API client and Zod contracts remain in place. Comparisons also reject unknown shipment and departure references.
- `logistics.ts` derives affected cargo, dates, truck loads and operating explanations from the session and plan. Exact grouping uses the set of departure IDs and shipment-to-departure pairs. The recommendation uses the backend's strategy kind. A tie does not establish a solver advantage. The method table, objective components, constraints, identifiers and revisions remain under Details.
- `recovery.ts` requires a matching scenario, revision of scenario inputs, policy and budget for the leave baseline. A preview without a recommendation cannot silently inherit a prior approval. Restoration loads a saved draft first, otherwise an approved plan. A reload loses unsaved edits, comparisons and in-memory retry IDs. Recompare to recover a missing baseline.
- Saving reruns the selected method, stores the independently checked result and retrieves the session and plan. The operator reviews the actual saved assignments and confirms a separate approval dialog. Version or revision conflicts block stale decisions. Reusing a lost response's request ID is scoped to the same payload. A historical receipt cannot replace the current approval.
- `PlanReview` and `PlanTimeline` share the approved manifest with Driver View. Entry rechecks the server's current plan ID, state version and approval revision. The parked-use view is a local snapshot, with no driver authentication, continuous refresh or fleet controls. Confirm current instructions with dispatch before any movement.
- `Insights` keeps point forecast provenance, time, source, coordinates and cache status separate from the delay assumption. No forecast-to-speed conversion is made. Coordinate validation and network failure were tested. A successful live provider retrieval was outside this local verification.
- Sensitivity uses offline computation in the existing SQLite container. Both synthetic sessions have 17 delay and 10 spending samples. The independent checker was run on each adjusted scenario and plan. For the canonical grid, the sampled action changes from hold to a combined plan between 60 and 75 minutes and between ₹1,500 and ₹1,800. Brackets describe samples only. Fresh sessions need separate computation. See [precomputation commands](../../frontend/README.md#precompute-demo-sensitivity).

## Mission, character and sound

`mission.ts` derives WELCOME, DISRUPTION, PLANNING, COMPARISON, REVIEW, APPROVED and ERROR from the current decision and pending operations. An incomplete comparison distinguishes timeouts from unavailable strategies. The interface also flags searches that returned partial incumbents. Santa explains the selected allocation, cost, predicted exceptions and matching service change. No artificial delay is added to show the planning animation.

`SantaRig.tsx` contains original SVG paths, gradients and separate joints for the head, hat, eyes, sleeves, elbow, wrist and mouth. CSS controls entrance from below, wave, breathing, blink, concern, clipboard inspection, pointing, acknowledgment and an error reaction. This is a waist-up entrance. A 3D pipeline would have needed a rigged, licensed model and reliable animation clips which were unavailable. The current rig avoids an additional engine.

`WinterVillage` renders an illustrative depot with independently moving snow, light, fog and headlights. An inbound approach is shown only for an affected load. Up to three planned departures are ordered by timestamp and labeled with times, truck IDs and cargo totals. Actual minute differences from the earliest original departure scale down to at most four seconds of waiting, followed by an illustrative pass. The confirmed spare has a contrasting finish. Replay restarts the pass. The glow and parting fog acknowledge a recorded decision. There is no GPS, route inference, forecast clearance or road-safety determination. Pausing affects scene animations and reduced motion removes continuous movement. Audio has separate controls.

`voice.ts` exposes a cancellable provider. Exact language and line matches can use reviewed audio files with amplitude-driven mouth opening via Web Audio. No reviewed clips are bundled. The opt-in device fallback uses speech events and word boundaries for mouth cues. It is not phoneme synchronization. `useSanta` cancels pending and active narration on a relevant change, mode exit, modal review, mute or stop. Sound on also requests a quiet two-note synthesized cue. No continuous music plays.

**Premium Santa voice remains open.** No approved character recordings, local bilingual production model or authorized paid synthesis service was available. Chrome reported eight local English voices, zero Hindi voices and a synthesis failure. Both languages showed the unavailable message and captions in the final browser check. Callback tests exercised playback state, stopping, language changes and cancellation. Neither the chime nor a character performance has been audibly reviewed. The recording is silent.

The [Polly voice list](https://docs.aws.amazon.com/polly/latest/dg/available-voices.html) and [speech mark documentation](https://docs.aws.amazon.com/polly/latest/dg/using-speechmarks.html) were reviewed for potential bilingual synthesis and timing. No voice was selected or commissioned. A future audition should cover greetings, concern, laughter, Hindi quantities and rupee pronunciation with permission to use the recordings. Use the exact-line registry for approved fixed clips and implement the provider interface for dynamic narration. Keep service credentials off the client.

## Localization and accessibility

`messages.ts` includes 316 paired English/Hindi entries. `locale.ts` handles Indian currency, local timestamps and durations. Coverage includes setup, controls, forecast labels, comparisons, recovery explanations, validation and retry guidance, the confirmation dialog, driver warnings, captions and accessible control names. The document language follows the selection. System font fallbacks include Nirmala UI, Noto Sans Devanagari and Mangal. No font is downloaded.

Opaque IDs, method names, raw diagnostic text, provider attribution and units can remain in their source language. Native browser validation prompts follow the browser locale. The test checks placeholder parity across the dictionary. Chrome verified language changes on an active plan and mobile driver instructions. No native-speaker review, field usability study, screen-reader audit or physical-device testing was performed. Keyboard access, dialog dismissal, text labels alongside colors, focus visibility, captions and responsive layout were checked in Chrome.

## Assets and attribution

| Asset | Source and usage |
|---|---|
| `depot.webp` · 567,448 bytes and `cargo.webp` · 33,334 bytes | Existing original generated project art. [Source prompts and dimensions](../premium/art.md). Local WebP files. |
| `santa.webp` | Earlier original sprite retained on disk. The runtime character uses the SVG rig. |
| Rig, interface icons, snow, fog, lighting and sound cue | Original project code and CSS. No third-party character, recording, purchased library, font file or music added. |
| Screenshots and WebM | Generated from the local synthetic workflow. The gallery is separate from the app bundle. |

Existing dependency licenses still apply. This report records provenance and grants no additional redistribution rights.

## Verification

| Check | Observed result |
|---|---|
| Backend | 27 Python files matched the warm image. WSL Python 3.12 ran 65 passing tests in 16.80 seconds. |
| Frontend | TypeScript compilation passed. Vitest passed 14 tests. Vite production build passed. |
| Browser | 17 tests passed in one final Chrome run against local SAM with both grids. This includes all existing cases and five new integration tests. |
| Evidence | 23 JPEG captures decoded. Chrome played the silent 1280 × 840 WebM through its end at 47.75 seconds. The capture uses Chrome screencast frames and canvas MediaRecorder, so playback cadence differs from the live app. |

The suite covers retries after lost save and approval responses, changed payloads, stale approvals, historical receipts, restoration, malformed responses, zero budget, mode and language switching, disconnected health checks, narration cancellation, mobile truck placement, reduced motion and driver load identity. One test advances approval from a second client and verifies that the first cannot enter Driver View with stale instructions. Fault tests deliberately abort requests or corrupt a response. The speech lifecycle test supplies browser callbacks. The successful comparisons, saved plans, approvals and demo recordings use real SAM responses.

The no-confirmed-spare case is covered in the Python solver and frontend presentation tests. All-unavailable and all-timeout states are isolated presentation tests. The two HTTP catalog scenarios do not expose arbitrary fleet removal or a guaranteed globally infeasible instance. Zero budget is a real restricted case and still permits leaving. No unsupported backend scenario was added.

An initial regression found that the technical plan reference showed a translated action instead of its code. The raw reference and sensitivity version wording are restored. One Vite development run cached an empty module while files were formatted. Refreshing the Vite module graph and repeating the entire run resolved it. No validator was relaxed.

### Observed planning results

| Case | Action | On time | Late | Unassigned | Modeled cash |
|---|---|---:|---:|---:|---:|
| Canonical, default | Scheduled departure and confirmed spare | 25 | 5 | 0 | ₹1,800 |
| Canonical, selected hold at 120 minutes | Hold 2 hours | 15 | 15 | 0 | ₹960 |
| Canonical, 60-minute estimate | Hold 1 hour | 30 | 0 | 0 | ₹480 |
| Canonical, ₹0 budget | Leave on schedule | 10 | 0 | 20 | ₹0 |
| Seeded 100, default seed | Scheduled departure and two holds | 70 | 9 | 21 | ₹1,920 |

In a separate Chrome walkthrough, the 60-minute estimate changed Santa's recommendation. Canceling approval left Driver View inaccessible. After confirmation, instructions showed TRUCK-PRIMARY, 30 shipments weighing 3,000 kg, a one-hour wait, 10 am planned departure and noon planned arrival. Cost appears in planning and review. The larger run included a partial heuristic result, and two allocations had equal totals but different assignment identities.

### Performance sample

The production build reported 116.30 kB gzip for the main JS, 3.88 kB for its CSS, and 4.40 kB JS plus 3.91 kB CSS for the lazy winter chunk. The Operations landing page fetched no WinterVillage module or winter artwork. Entering Christmas loaded the depot and starting a scenario added the truck. No new dependency or polling loop was introduced.

A short 2.5-second requestAnimationFrame sample per state in local headless Chrome yielded 46 callbacks/s for Operations, 40 during the entrance, 52 during desktop movement at 1366 px and 57 during movement at 390 px. The 95th percentile intervals were 17.0–17.2 ms. Isolated gaps reached 833 ms on entrance, 600 ms in Operations and 100 ms at mobile width. These development measurements include startup and host scheduling. They do not establish sustained display frame rates or smoothness on ordinary phones.

## Running and demonstrating

Keep the verified servers running to preserve temporary sessions. For a fresh start with Docker Engine running, use the following from the project root in WSL Ubuntu.

```bash
python3 scripts/local_sam.py
```

In a separate PowerShell terminal at the project root, with dependencies installed, run the frontend.

```powershell
npm.cmd --prefix frontend run dev
```

Open [FogChain](http://127.0.0.1:5173/). Use the numeric address to match the launcher's exact origin. Keep unauthenticated local SAM on loopback. Replacing its warm container discards SQLite sessions. See the [frontend guide](../../frontend/README.md) for setup, grids, browser tests and capture commands.

1. Start in Operations with the single transfer. Review the 20 inbound shipments, 10 ready and two-hour estimate.
2. Switch to Christmas, compare and preview Hold. Compare its ₹960 and 15 late with the recommended ₹1,800 and 5 late. Point out the identical allocations in engineering evidence.
3. Save the recommended option. Review each truck, cancel once to show human control, then explicitly approve. Replay the plan and check the five exceptions.
4. Open Driver View, choose the spare and switch to Hindi. Return to Operations and inspect the same approval.
5. Resume a prepared session to inspect the delay and budget brackets. Use a fresh scenario to demonstrate ₹0 or a 60-minute estimate. Use the larger practice scenario to show distinct allocations and partial search handling.
