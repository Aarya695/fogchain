# FogChain

FogChain is a weather-aware logistics decision-support prototype. Logistics scenarios in the eventual project will be reproducible synthetic data unless explicitly sourced otherwise; this repository does not yet contain operational logistics data.

## Current milestone

This repository currently targets the first runtime proof only: a Python 3.12 Lambda container that solves a three-item CP-SAT knapsack. It is not the logistics optimizer and does not make dispatch recommendations.

The proof model has capacity 7 and items A=(weight 4, value 9), B=(3, 6), C=(2, 5). The expected unique optimum is A+B, weight 7, value 15. These are mathematical test inputs, not logistics or benchmark data.

## Prerequisites

- WSL2 with Ubuntu and Python 3.12
- AWS SAM CLI
- A Docker-compatible container runtime available to SAM local (Finch preferred by the project specification)

No AWS account is needed for local tests/build/invocation. No cloud resources should be provisioned for this milestone.

## Run focused tests in WSL

From the repository directory mounted under `/mnt/c`:

```bash
mkdir -p "$HOME/.venvs"
python3.12 -m venv "$HOME/.venvs/fogchain"
source "$HOME/.venvs/fogchain/bin/activate"
python -m pip install -r requirements-dev.txt
python -m pytest -q
```

## Build and invoke through SAM locally

Ensure the container engine is running and accessible from WSL, then run:

```bash
sam build
sam local invoke CpSatProofOfConcept --event events/knapsack.json
```

For the currently verified WSL Docker setup, start the daemon from Windows PowerShell if needed:

```powershell
wsl -d Ubuntu -u root -- service docker start
```

Run SAM as root in WSL for this setup, or explicitly grant your WSL user Docker access. Membership in the Docker group grants root-equivalent privileges inside that distro.

The invocation should return solver status `OPTIMAL`, selected items `A` and `B`, total weight `7`, and total value `15`. A local SAM invocation is not an AWS deployment.

## Verified runtime proof

Verified on 2026-12-17 with Python 3.12.3 in WSL Ubuntu 24.04, OR-Tools 9.14.6206, pytest 8.4.2, AWS SAM CLI 1.175.0, and Docker Engine 29.1.3 (overlayfs). `sam build` succeeded for `public.ecr.aws/lambda/python:3.12`; the local invocation returned `OPTIMAL` with A+B, weight 7, value 15, capacity 7. The focused test suite reported 2 passed. Finch was not used. No AWS resources were deployed or provisioned.

## Project guidance

See [AGENTS.md](AGENTS.md), [PROJECT_SPEC.md](PROJECT_SPEC.md), [PROGRESS.md](PROGRESS.md), and [DECISIONS.md](DECISIONS.md). The master v1.0 specification remains authoritative.
