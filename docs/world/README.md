# Winter sorting yard · implementation review

[Launch the local application](http://127.0.0.1:5173/) · [Screenshot gallery](index.html) · [Hindi recording](hindi-reactions.webm) · [English recording](reactions.webm) · [Earlier silent recording](walkthrough.webm) · [Art and provenance](art.md)

## Play the canonical mission

Choose **Christmas → Start Mission → Open this mission** with the default 30-shipment scenario. Select the inbound lorry to see the delay, cargo count and transfer requirement. Select the hub or parcels to see readiness and dock information. The **Inspect map** selector offers keyboard and small-screen access to the same objects.

Choose **Find a recovery plan**. Inspect the highlighted vehicles and try another option before saving. **Save and review** asks SAM to recompute and independently check the selected strategy. Review the draft and confirm the approval dialog to record the decision. Use the route replay or switch to Operations and inspect the same revision. Driver View remains a read-only snapshot.

The canonical default uses a two-hour estimated delay and ₹3,000 budget. These counts are expected outcomes for a synthetic exercise.

| Checked choice | On time | Late | Unassigned | Cash |
|---|---:|---:|---:|---:|
| Scheduled departure alone | 10 | 0 | 20 | ₹0 |
| Hold for cargo | 15 | 15 | 0 | ₹960 |
| Scheduled truck plus confirmed spare | 25 | 5 | 0 | ₹1,800 |

The recommendation adds 15 on-time shipments over the scheduled departure alone. Five shipments remain late. The checked CP-SAT result is unchanged. With the budget set to zero the response instead selected leaving on schedule. With a 60-minute delay at the default budget the recommendation was to hold.

## How the world works

- [ChristmasWorld](../../frontend/src/components/ChristmasWorld.tsx) replaces the dashboard in Christmas Mode. It keeps the shared header, language and [application controller](../../frontend/src/useFogChain.ts). Operations, Driver View, the backend, validation, version checks and approval protocol are retained. Engineering details open in a drawer. A scrollable mission sheet sits next to the map or beneath it on mobile.
- [useWorld](../../frontend/src/world/useWorld.ts) places controls, waypoints and independent truck sprites in terrain-relative coordinates. The interactive area uses roughly 77% of desktop width at 1280 px. The inbound vehicle illustrates the affected trip. It carries no real position data. Available and confirmed spare vehicles come from the scenario. Their assignments use the selected departure and vehicle IDs.
- Santa walks with separate leg, boot and arm motion, turns toward objects, waves, looks concerned, studies the plan, points and jumps. Localized captions stay near him. Motion can be paused. Reduced motion skips travel and sparks.
- The comparison shows actions, counts, budget and the matched leave baseline when available. It identifies recommendations by strategy. Preview and draft trucks stay in their bays. A matching approval enables the route, departure replay, jump and sparks. Switching back to a matching approved session can replay the illustration. It submits no new approval.
- Replay uses planned times relative to the earliest original departure. A 120-minute wait is four seconds in the canonical example. Longer schedules scale together to a maximum four-second wait. Each drive takes 5.6 seconds. Paths, common exit and stopping points are symbolic. The schedule and exceptions in the sheet are authoritative. The scene does not infer actual dispatch, road safety, GPS, weather changes or delivered cargo.
- No game engine, new runtime dependency or external request for art or narration was added. The SVG character extends the project's original artwork. The requested new character sheet could not be generated due to the generation limit. See [asset details and generation prompts](art.md).

## Localized reactions on 19 December 2026

Choose **हिन्दी → क्रिसमस → आवाज़ चालू करें**. Switching language stops the current clip and clears the rest of its sequence. Select **फिर सुनें** to replay the current event in Hindi. Missing audio uses captions. See the [recording notes](../../frontend/src/world/reactions/README.md) for the exact phrases and loudness measurements.

The [29-second Hindi demonstration](hindi-reactions.webm) captures real local SAM responses and browser audio. The thinking sound cuts short when the comparison returns. Chrome decoded the entire 1280 × 840 WebM with 260 video frames and a 48 kHz Opus track. The [mobile opening](hi-mobile-welcome.jpg) shows the production build.

TypeScript, the production build, 20 frontend unit tests and all 22 Playwright tests passed. The browser suite used the warm local API and two newly prepared sensitivity grids. Chrome checked all five clips in both languages, including mouth and joint motion, Hindi captions, mute, replay, switching during playback, cancellation of the queued laugh, and a Hindi load failure with no English fallback. In this run the expected Hindi pose and non-silent samples coincided within 48–74 ms of the browser playing event. A separate check of the production assets confirmed English → Hindi → English playback. Mobile checks used a 390 × 844 viewport in Chrome. Physical phone speakers and device-specific audio policies remain untested.

## English audio verification on 18 December 2026

The production build, TypeScript, 18 frontend tests and 20 live Chrome tests passed after integrating the recordings. Both prepared grids were regenerated in local SAM for this run. The audio test observed the first non-silent samples together with the expected pose 35–86 ms after browser playback began. It also measured joint motion while the clips were audible. This measures browser timing, without speaker latency or phoneme matching. The older fallback tests now deliberately block media requests to cover missing files.

The [new capture](reactions.webm) contains the actual browser audio, including a short thinking cue interrupted by the returned comparison. FFmpeg decoded 330 video frames and the stereo Opus audio. The earlier gallery and the measurements below predate the change in mission scale.

## Original visual verification on 18 December 2026

| Check | Observed result |
|---|---|
| Python | 65 tests passed, including the canonical checker and a scenario without a confirmed spare |
| Frontend | TypeScript passed, 17 unit tests passed, production build passed |
| Live browser | 19 Playwright tests passed in Chrome against local SAM, including two prepared 27-point grids |
| Recording | Chrome played the silent 1280 × 840 WebM to the end, 45.1 seconds and 516 video frames. All 13 gallery images decoded. White rings mark automated clicks in the live browser. |

The canonical run covered session creation, inbound and warehouse inspection, comparison, a hold preview, reselecting the recommendation, save, human confirmation, recovery and the Operations receipt. The first full test pass exposed a missing two-row comparison after retry. Reusing the existing result component restored the baseline and selected rows. The retry test then passed unchanged.

Browser coverage includes the 100-shipment scenario, budget and hold changes, alternative approval, network and invalid-response recovery, request IDs, stale approval and driver rejection, restoring a checked draft, language and mode changes, mobile sizing, keyboard controls, mute, pause and reduced motion. Fault tests deliberately abort or alter selected responses. The recorded successful mission uses real local responses. No-spare coverage uses Python and the frontend fleet fixture. The live catalogue has no dedicated no-spare scenario.

Existing position assertions were updated for parking bays in place of the old horizontal strip. Obsolete browser-speech mocks were replaced by tests for silent localized fallback and the absence of synthesized narration. [New browser measurements](../../frontend/browser/world.spec.mjs) sample rendered bounding boxes on animation frames. In a 1440 × 1000 run, Santa travelled 202 CSS px on entry. Each boot moved 46 px relative to the body, the hand moved 21 px and the wrist 16 px. The inbound truck moved 200 px. Both outbound trucks moved zero pixels during preview. During the first 2.5 seconds after approval only the scheduled truck moved. In 6.3 seconds the scheduled truck moved 409 px, the spare 55 px and the jump spanned 41 px. These are screen distances, not operational measurements.

## Performance and remaining review

The lazy Christmas chunk measured 9.06 kB compressed JavaScript and 4.97 kB compressed CSS. The main JavaScript measured 116.29 kB compressed. The two new images total 971,870 bytes. A fresh Operations load requested neither image. The yard loaded on entering Christmas and the truck atlas on opening a mission.

Short 2.5-second samples in headless Chrome on the Vite server measured animation callbacks per second. With the default renderer at 1366 × 900, two runs measured 24–32 on first entrance, 54–59 during approach, 60 in preview and 58 at 390 × 844. Most frame intervals were close to 17 ms, but the first entrance had a 1.2–1.5 second gap. Disabling CSS filters did not remove it. A diagnostic software-rendering run measured 36, 36, 39 and 60 respectively with a 50 ms maximum entrance interval. The recorder uses that Chrome flag to reduce startup stalls. The application leaves browser rendering settings untouched. Smoothness on other hardware remains unverified. At 320 × 660 the Hindi view fit the page with scrolling inside the sheet.

**Audio update** · [Watch the mission with sound](reactions.webm). The earlier silent gallery illustrates the original character size. Santa now uses 6.2% of the map width during the default desktop mission and 8.2% on small screens. The opening stays large. Choose **Sound on** to hear the [edited recordings](../../frontend/src/world/reactions/README.md). “Aha” and “Oh dear” have no recording and use localized captions. The [audio regression](../../frontend/browser/reactions.spec.mjs) checks decoded sound alongside changing joint transforms and verifies mute, replay, the approval sequence and cleanup on returning to Operations.

The owner approved the visual foundation. Physical phone performance, voice quality on the intended speakers and final audio acceptance remain open.

## Local startup and reproduction

Use the existing servers while they are running. Replacing the warm SAM container discards its temporary SQLite sessions. With Docker Engine running, start the backend from the project root in WSL Ubuntu if it is stopped.

```bash
python3 scripts/local_sam.py
```

In Windows PowerShell at the project root, start Vite if it is stopped.

```powershell
npm.cmd --prefix frontend run dev
```

Open [127.0.0.1:5173](http://127.0.0.1:5173/). SAM listens on port 3000. The numeric origin matters for local CORS. See [setup and sensitivity preparation](../../frontend/README.md). In a separate PowerShell window, run the following from the root. The browser suite and recorder create synthetic local sessions and record demo approvals.

```powershell
Set-Location frontend
npm.cmd test
npm.cmd run build
$env:FOGCHAIN_LIVE = "1"
$env:FOGCHAIN_TEST_API = "http://127.0.0.1:3000"
npm.cmd run test:browser
node.exe browser/record-demo.cjs
```

Without prepared grids the suite runs 20 cases. Set `FOGCHAIN_TEST_SESSIONS` to two comma-separated current prepared IDs for 22. The first needs a saved unapproved draft. Run `PYTHONPATH=src python -m pytest -q` at the root with the backend environment active.
