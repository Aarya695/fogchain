# Local backend verification and evaluation

## Verification run

Run on 2026-12-17 with the Python 3.12 Lambda base image, OR-Tools 9.14.6206, Pydantic 2.14.4, AWS SAM CLI 1.175.0, and Docker Engine 29.1.3 in WSL Ubuntu 24.04.

- SAM template lint/validation passed.
- `sam build` succeeded for the x86_64 `public.ecr.aws/lambda/python:3.12` container.
- `sam local invoke FogChainApi --event events/http-health.json --env-vars events/local-env.json` returned HTTP 200 from the actual Lambda handler.
- `sam local start-api --env-vars events/local-env.json --warm-containers EAGER` completed the HTTP workflow: health, create a 30-shipment session, solve, retrieve plan, compare five alternatives, and approve. The returned plan was `OPTIMAL`, independently checked, with 25 on-time, 5 late, and 0 unassigned; approval revision advanced to 1.
- Full test suite in the Python 3.12 Lambda image: **37 passed in 10.73s**.
- No AWS resources were deployed or provisioned. The DynamoDB adapter was tested with an in-memory client stub, not against AWS or DynamoDB Local.

Finch was not used. SAM local required `--warm-containers EAGER` for the container-local SQLite file to survive between HTTP requests. Deployed Lambda is configured to use DynamoDB instead.

## Paired synthetic benchmark

Command:

```bash
PYTHONPATH=src python -m fogchain.evaluation.benchmark \
  --delays 0,60,120 --seconds-per-solve 2
```

Executed inside the Python 3.12 Lambda image on 30-shipment canonical synthetic scenarios, with identical seed (`20261217`), budget, policy, and remaining inputs for each strategy. This is a three-case teaching sample, not a statistically representative fleet benchmark.

| Estimated delay | Strategy | On time | Late | Unassigned | Cash cost (₹) | Objective |
|---:|---|---:|---:|---:|---:|---:|
| 0 min | CP-SAT | 30 | 0 | 0 | 0 | 0 |
| 0 min | Leave / hold / spare / smart | 30 | 0 | 0 | 0 | 0 |
| 60 min | CP-SAT | 30 | 0 | 0 | 480 | 480 |
| 60 min | Leave | 10 | 0 | 20 | 0 | 12,000 |
| 60 min | Hold | 30 | 0 | 0 | 480 | 480 |
| 60 min | Spare | 25 | 5 | 0 | 1,800 | 3,300 |
| 60 min | Smart heuristic | 30 | 0 | 0 | 480 | 480 |
| 120 min | CP-SAT | 25 | 5 | 0 | 1,800 | 3,300 |
| 120 min | Leave | 10 | 0 | 20 | 0 | 12,000 |
| 120 min | Hold | 15 | 15 | 0 | 960 | 5,460 |
| 120 min | Spare | 25 | 5 | 0 | 1,800 | 3,300 |
| 120 min | Smart heuristic | 25 | 5 | 0 | 1,800 | 3,300 |

CP-SAT was `OPTIMAL` for all 3 cases; it had no solve failures. Every CP-SAT and baseline plan passed the independent feasibility checker (0 violations). Against the same objective, CP-SAT recorded:

| Baseline | CP-SAT wins | Losses | Ties | Cases |
|---|---:|---:|---:|---:|
| Leave-on-time | 2 | 0 | 1 | 3 |
| Hold-departure | 1 | 0 | 2 | 3 |
| Confirmed-spare | 1 | 0 | 2 | 3 |
| Smart heuristic | 0 | 0 | 3 | 3 |

Measured CP-SAT runtimes for 0/60/120-minute cases were approximately 228/143/112 ms. Runtimes vary by environment; they are evidence for these runs only. The smart heuristic matched CP-SAT on all three cases. No general performance or quality claim follows from this small canonical sample.
