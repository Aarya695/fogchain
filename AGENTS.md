# FogChain development instructions

- Treat `PROJECT_SPEC.md` and the supplied FogChain Master Project Specification v1.0 as the source of truth.
- This repository is a decision-support prototype, not an autonomous dispatch system. Do not invent fleet, shipment, weather, or performance data.
- Keep pure domain and optimization code independently testable; isolate AWS integrations behind thin adapters.
- Preserve weather provenance and the separation between estimated inputs used for planning and realized outcomes used only for evaluation.
- Every proposed plan must be independently checked before it is surfaced or approved. Never assume spare capacity or availability.
- Keep AWS deployment, billable resource provisioning, and destructive operations out of scope unless explicitly approved.
- Pin dependencies, write focused tests, and report only validation actually performed.
- Complete the runtime proof of concept before implementing the logistics optimizer or frontend.
