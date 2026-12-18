# FogChain visual redesign · 18 December 2026

[Open the screenshot gallery](index.html) · [Local setup](../../frontend/README.md) · [Artwork and generation prompts](art.md)

## What changed

Operations opens by default. Switch to Christmas for **The Christmas Night Shift**. The opening offers one Start Mission action. The same controller owns the scenario, estimates, budget, policy, strategy, pending request IDs, draft and approval across both modes. No backend source or dependency changes were required.

- **Christmas** combines a moonlit illustrated depot, layered snow, moving mist, headlights and cargo sprites. The three original WebP assets total 981,310 bytes. The deployed bundle does not include the screenshot gallery. The browser loads the art when the winter view is mounted.
- **Santa** has greeting, idle, worried, thinking, explaining and celebrating poses with breathing, blinking and waving. Opt-in browser speech uses the current result. The mouth moves between speech start and end events. Mute, replay, captions, pause and reduced motion are supported.
- **Operations** presents compact planning controls, fleet details, aligned strategy cards, a sticky navigation bar and a separate human approval dialog. Expand Details for session IDs and API settings. The native dialog contains the checked draft’s action, cost and shipment outcomes. Escape returns to review.
- **Recovery** compares the displayed selection with a checked Leave result matching the scenario, projected version, policy and budget. A different recommendation stays separately labeled. An unavailable baseline or reloaded session gets a single result instead of an invented reference. A preview cannot be approved directly.
- **Simulation** uses up to three of the actual selected departures in schedule order. The earliest original departure anchors the sequence. Waiting compresses to at most four seconds, then each vehicle makes a single illustrative pass. The canonical two-hour hold waits four seconds. Replay only restarts the scene. Illustrative fog responds to estimated delay. Neither visual establishes a GPS location, a real dispatch or a measured visibility.
- **Approval** requires the server response, current session snapshot, checked plan identity and matching inputs. Celebration is limited to the approved displayed plan. Remaining late and unassigned counts stay visible.

## Verification

| Check | Observed result |
|---|---|
| Python regression suite | 65 passed |
| Frontend tests | 7 passed |
| TypeScript and Vite | Type check and production build passed |
| Installed Chrome via Playwright | 12 passed, including 8 existing checks and 4 new journeys |
| Actual API | Warm local SAM on loopback port 3002 with SQLite. The 27 Python files matched the existing container image after line-ending normalization. |
| Sensitivity | Both synthetic sessions returned 17 delay and 10 budget samples each. All 54 plans passed independent feasibility checks. |
| Assets | Three WebP files, no new libraries or WebGL dependency |

The canonical comparison returned all five strategies. Unrestricted CP-SAT was optimal with **25 on time, 5 late, none unassigned and ₹1,800 modeled cash cost**. Leaving on schedule gave 10 on time and 20 unassigned for ₹0. The comparison showed 15 additional on-time shipments for ₹1,800 more. The photographed operator chose Hold, with 15 on time, 15 late, none unassigned and ₹960 cash cost. Approval recorded that decision. The 100-shipment comparison returned an optimal CP-SAT plan and an explicitly partial heuristic result.

The [existing tests](../../frontend/browser/dispatch.spec.mjs) exercised edited inputs, retry IDs, old receipts, state conflicts, partial responses, weather validation and draft restoration. The [new tests](../../frontend/browser/winter.spec.mjs) exercised all six poses, selected strategy and hold timing, the modal and Escape key, approval, mode switching without extra writes, reduced motion, speech events, recovery from an interrupted comparison and restoration of prepared samples. When no prepared sessions are supplied the two grid-specific checks are omitted.

## Captures

The gallery uses a 1440 × 960 desktop viewport and a 390 × 844 mobile viewport. Some captures include the entire scrollable page. Operations opens directly to setup. The last two stages use a separate saved draft with sensitivity data.

| Stage | Christmas desktop | Operations desktop | Christmas mobile | Operations mobile |
|---|---|---|---|---|
| Opening | [View](1440-winter-start.jpg) | [View](1440-operations-start.jpg) | [View](390-winter-start.jpg) | [View](390-operations-start.jpg) |
| Scenario setup | [View](1440-winter-setup.jpg) | — | [View](390-winter-setup.jpg) | — |
| Planning inputs | [View](1440-winter-planning.jpg) | [View](1440-operations-planning.jpg) | [View](390-winter-planning.jpg) | [View](390-operations-planning.jpg) |
| Recommendation and comparison | [View](1440-winter-comparison.jpg) | [View](1440-operations-comparison.jpg) | [View](390-winter-comparison.jpg) | [View](390-operations-comparison.jpg) |
| Saved Hold draft | [View](1440-winter-draft.jpg) | [View](1440-operations-draft.jpg) | [View](390-winter-draft.jpg) | [View](390-operations-draft.jpg) |
| Approval dialog | [View](1440-christmas-confirm.jpg) | [View](1440-operations-confirm.jpg) | [View](390-christmas-confirm.jpg) | [View](390-operations-confirm.jpg) |
| Recorded approval | [View](1440-winter-approved.jpg) | [View](1440-operations-approved.jpg) | [View](390-winter-approved.jpg) | [View](390-operations-approved.jpg) |
| Restored CP-SAT draft and sensitivity grids | [View](1440-christmas-restore.jpg) | [View](1440-operations-restore.jpg) | — | — |
| Interrupted comparison | [View](1440-christmas-error.jpg) | [View](1440-operations-error.jpg) | — | — |

## Boundaries

The browser tests used synthetic data in local SAM. The weather failure and interrupted comparison were deliberately simulated. The speech test controlled browser speech events and verified the caption text, playback state and cancellation. Audible voice quality, exact lip synchronization, physical devices, other browsers, live forecast retrieval and deployed AWS behavior were outside this verification. Timings are illustrative and performance on other hardware remains unmeasured. No Git operation, backend rebuild or cloud provisioning was performed.
