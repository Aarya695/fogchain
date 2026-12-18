# FogChain final review: local evaluation evidence

All figures below are measured on 2026-12-17 using the Python 3.12 Lambda image, OR-Tools 9.14.6206, Pydantic 2.14.4, and Docker Engine 29.1.3 in WSL Ubuntu 24.04. No live fleet data or AWS resources were used.

## Paired 100-scenario cohort

Command:

```bash
PYTHONPATH=src python -m fogchain.evaluation.benchmark \
  --cases 100 --seed 20261217 --seconds-per-solve 0.5
```

Each case contains 30 synthetic shipments. CP-SAT and the smart heuristic receive the same scenario snapshot, departure candidates, balanced objective policy, cost assumptions, and budget. The seeded cohort varies:

- Seeds `20261217` through `20261217 + 99`; estimated delays observed in the cohort: 0, 30, 60, 90, 120, and 150 minutes.
- Budgets: ₹0, ₹900, ₹1,800, ₹3,000, ₹3,600, and ₹5,400.
- Confirmed spares present or unavailable; 3 or 4 available regular vehicles.
- Per-vehicle capacity scales of 0.70, 0.85, and 1.00; shipment deadlines shifted by -60, 0, or +60 minutes.
- Origin loading docks and destination receiving docks of 1 or 2; destination receiving close at 16:00 or 19:00.

The runner records a SHA-256 hash and factor profile for every scenario in `docs/paired-benchmark-results.json` so the paired inputs and outcomes can be inspected. Re-run the command to reproduce the cohort.

| Metric | CP-SAT | Smart heuristic |
|---|---:|---:|
| Cases | 100 | 100 |
| Independently feasible plans | 100 | 100 |
| Solver/strategy failures | 0 | 0 |
| Checker violations | 0 | 0 |
| On-time shipments (of 3,000) | 1,880 | 1,880 |
| Late shipments | 125 | 125 |
| Unassigned shipments | 995 | 995 |
| Mean runtime per case | 48.33 ms | 4,723.68 ms |
| Median runtime per case | 40.61 ms | 3,486.58 ms |
| 95th percentile runtime per case | 88.79 ms | 11,553.40 ms |

| Comparison | CP-SAT wins | Ties | Losses | Objective comparisons |
|---|---:|---:|---:|---:|
| CP-SAT vs smart heuristic | 0 | 100 | 0 | 100 |

CP-SAT returned `OPTIMAL` for all 100 scenarios. The smart heuristic reported `HEURISTIC` in 43 and `HEURISTIC_BOUNDED` in 57; neither status indicates a CP-SAT result. Each method reported aggregate modeled cash spend of ₹50,880 and the same aggregate delivery outcomes. Both methods produced the same objective in every paired case; this cohort shows no quality win over this heuristic. Runtime includes each strategy's plan construction and its own feasibility check, but excludes process/container startup. The final rerun was performed without the concurrent SAM sensitivity workload; timings remain machine-dependent. This seeded synthetic cohort is not representative of a real fleet or an independent statistical sample.

## Delay and budget sensitivity

The full delay grid uses the canonical 30-shipment scenario at balanced policy and ₹3,000 budget, with estimated delay samples `0, 15, …, 240` minutes. All 17 solves returned `OPTIMAL`.

| Estimated delay samples | Recommended action |
|---|---|
| 0 min | Leave |
| 15–60 min | Hold |
| 75–120 min | Combined |
| 135–180 min | Hold |
| 195–240 min | Leave |

The observed action-change brackets are **0–15** (leave → hold), **60–75** (hold → combined), **120–135** (combined → hold), and **180–195** (hold → leave).

The full budget grid uses the same canonical scenario at an estimated 120-minute delay, with budgets ₹0, ₹300, ₹600, ₹900, ₹1,200, ₹1,500, ₹1,800, ₹2,100, ₹2,400, and ₹3,000. All 10 solves returned `OPTIMAL`.

| Budget samples | Recommended action | Modeled cash spend |
|---|---|---:|
| ₹0–₹900 | Leave | ₹0 |
| ₹1,200–₹1,500 | Hold | ₹960 |
| ₹1,800–₹3,000 | Combined | ₹1,800 |

Observed budget transition brackets are **₹900–₹1,200** (leave → hold) and **₹1,500–₹1,800** (hold → combined). These are brackets between tested samples, not exact decision thresholds. The grid tests assert that every returned flip corresponds to an adjacent pair whose checked solver recommendations actually differ.

The offline precompute command now defaults to this 17-point delay grid and up to 10 evenly spaced budget samples, stores solver statuses with each checked plan, and persists the result against the session version. The API only serves matching current-version results; see [api-contract.md](api-contract.md).

## Final SAM HTTP verification

The corrected local backend was verified on 2026-12-17 against `http://127.0.0.1:3000`, served by the SAM local warm Lambda container. This extends the earlier runtime proof and supersedes its then-current Docker-access blocker.

- Python 3.12.3 full suite: **57 passed in 15.03s**.
- `sam validate --lint --template-file template.yaml`: passed.
- `sam build --template-file template.yaml`: passed for the x86_64 Python 3.12 image using Docker Engine 29.1.3 in WSL Ubuntu 24.04. Finch was not validated.
- API flow: `GET /health` returned `200`; session creation `201`; full comparison `200`; invalid scenario `400`; stale version `409`; unaffordable hold `409 no_feasible_plan`.
- CORS preflight: the configured origin `http://localhost:5173` received `200` with the allow-origin header; `https://untrusted.example` received `200` without one.
- All five alternatives (leave, hold, spare, smart heuristic, CP-SAT) were available and marked checked. Leave/hold/spare and CP-SAT reported `OPTIMAL`; the heuristic reported `HEURISTIC`.
- Canonical CP-SAT recommendation: `OPTIMAL`, independently checked; 25 on-time / 5 late / 0 unassigned; ₹1,800 cost against a ₹3,000 budget.
- The operator-selected spare alternative was persisted and approved. The selected departures were `PRIMARY-000` and `SPARE-1100`; approval revision advanced to 1; a competing revision-0 plan became stale and approval-ineligible. Repeating the same solve request returned a deduplicated response.
- Separately invoked `check_plan` inside the Lambda container on the canonical CP-SAT plan and approved selected-spare plan: both were feasible with zero violations.
- The precomputed sensitivity endpoint returned 17 delay and 10 budget points, all current and `OPTIMAL`, with four delay and two budget transition brackets. One immediate post-precompute GET returned `404`; repeated session and sensitivity reads succeeded. Its cause is unresolved.
- SAM local bypasses the configured JWT authorizer, so this HTTP flow does not verify JWT enforcement. No AWS resources were provisioned.
- The deployed API, live DynamoDB transactions, Cognito/JWT behavior, IAM behavior, and CloudWatch telemetry remain unverified. Additional endpoint examples and version rules are in [frontend-integration.md](frontend-integration.md).
