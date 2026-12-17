# Architecture decisions

## 2026-12-17 — Begin with a container runtime proof

**Decision:** Implement only a small Python 3.12 Lambda container and CP-SAT example before the logistics domain.

**Reason:** The master specification makes packaging/runtime validation the first task and warns against delaying the core project on cloud access. A small exact model gives an independently checkable result before the larger optimizer is started.

**Effect:** The first solver is a three-item 0/1 knapsack, not a logistics recommendation. The SAM function has no API, persistence, weather, or frontend dependencies.

**Validation:** Python 3.12.3 tests pass; SAM build and local invoke both pass.

## 2026-12-17 — Use WSL Python 3.12 for local development

**Decision:** Target the installed Ubuntu 24.04 WSL Python 3.12 runtime rather than the Windows host's Python 3.10/3.13.

**Reason:** Python version parity is required for the first milestone; the host does not currently have Python 3.12.

**Effect:** Local commands run in WSL. No AWS deployment is planned.

## 2026-12-17 — Use WSL Docker Engine for this proof

**Decision:** Use Docker Engine 29.1.3 with overlayfs inside WSL Ubuntu for the local SAM image build/invoke. Do not treat this as a permanent runtime choice; Finch remains preferred by the master specification if it is available and compatible later.

**Reason:** Neither Finch nor Docker was present on the Windows host. WSL Docker Engine was installable locally and successfully exercised by SAM.

**Effect:** SAM builds an x86_64 image from `public.ecr.aws/lambda/python:3.12`. The invocation is local emulation only; there are no AWS resources.

**Validation:** `sam build` succeeded; `sam local invoke` returned `OPTIMAL`, items A+B, weight 7, value 15, capacity 7.
