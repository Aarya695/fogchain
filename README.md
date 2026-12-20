# FogChain

**When visibility drops, deliveries shouldn't stop.**

FogChain helps dispatchers decide how to recover from winter delivery delays. It turns a disruption into a proposed shipment plan, checks the plan against operational constraints, and leaves the final decision to a human operator.

Built for **WeMakeDevs Winter Hacks 2026** by Arya Manve.

[Demo walkthrough](#demo-walkthrough) · [Results](#example-recovery) · [Architecture](#architecture) · [Run locally](#run-locally) · [AWS status](#aws-deployment-status)

## The problem

Imagine an inbound truck arriving two hours late because of dense fog. Some deliveries can still meet their deadlines, but available vehicles have limited capacity and the dispatcher has a fixed recovery budget. Moving one shipment may delay another. A tracking alert tells the dispatcher what went wrong, but it doesn't tell them which trade-offs to make.

FogChain lets the dispatcher test a recovery plan before committing to it. The demonstration uses **synthetic shipments and simulated disruptions**, not live traffic or customer data.

## Demo walkthrough

1. **Select a scenario** in the Operations dashboard and inspect the shipment schedule.
2. **Introduce an inbound delay** to see which commitments are at risk.
3. **Generate a recovery plan.** The Python backend uses Google OR-Tools CP-SAT to evaluate assignments against capacity, deadlines, priorities and cost constraints.
4. **Inspect the trade-offs.** Review late deliveries, unassigned shipments and modeled cost. An independent feasibility checker tests the proposed plan against the modeled constraints.
5. **Approve the plan** before applying it. Switch to Driver View to inspect assigned work.

### Christmas Mode

In Christmas Mode, Santa takes the dispatcher's role in an interactive, isometric winter warehouse. Walk through the scene, follow the trucks and respond to a disruption. Switch between English and Hindi to hear Santa's recorded reactions.

The dashboard and Christmas Mode share the same operational controller and recovery logic. The setting changes, but the decisions and constraints do not.

## Example recovery

In one synthetic run, **all 30 shipments received an assignment, but five were still late**. Showing both outcomes helps the operator distinguish coverage from punctuality.

| Measure | Result |
| --- | ---: |
| Shipments | 30 |
| On time | 25 of 30 (83.3%) |
| Late | 5 |
| Unassigned | 0 |
| Modeled recovery cost | ₹1,800 |
| Available recovery budget | ₹3,000 |
| Budget remaining | ₹1,200 (40%) |

The remaining ₹1,200 is unused budget, not measured savings against a baseline. These results describe one scenario, not a production benchmark.

## Architecture

### Local application and decision flow

```mermaid
flowchart TD
    A[Operations dashboard] --> C[Shared operational controller]
    B[Christmas Mode] --> C
    C --> D[Python recovery API]
    D --> E[OR-Tools CP-SAT solver]
    E --> F{Independent feasibility check}
    F -->|Fails| G[Do not apply]
    F -->|Passes| H[Review assignments, delays and cost]
    H --> I{Operator approves?}
    I -->|No| G
    I -->|Yes| J[Apply recovery plan]
    J --> K[Updated operations and Driver View]
```

The frontend uses React, TypeScript and Vite. Python handles optimization and validation. The solver proposes assignments; it does not authorize dispatch. Recorded audio provides Santa's reactions without relying on browser speech synthesis.

### Target cloud architecture

```mermaid
flowchart LR
    UI[Web application] -->|Sign in| Auth[Amazon Cognito]
    UI -->|Authenticated request| API[API Gateway HTTP API]
    API --> Fn[AWS Lambda]
    ECR[Amazon ECR] -->|Container image| Fn
    Fn --> DB[Amazon DynamoDB]
    Fn --> CW[Amazon CloudWatch]
    API --> CW
    CW -->|Alarm| SNS[Amazon SNS]
    S3[Private S3 template storage] --> CF[AWS SAM and CloudFormation]
    CF -.->|Provision| API
    CF -.->|Provision| Fn
```

This diagram shows the intended hosted request path. It is not a map of currently running services.

## AWS deployment status

**The demo runs locally.** The AWS foundation was provisioned successfully, but the hosted API is not live.

| Service | Implementation and status |
| --- | --- |
| AWS CloudFormation | Foundation stack created successfully. The application stack rolled back. |
| Amazon ECR | Dockerized Python backend published to a private repository and verified by image digest. |
| Amazon DynamoDB | On-demand table provisioned with string partition and sort keys (`PK`, `SK`). |
| Amazon S3 | Deployment template storage and retained project bucket. |
| AWS SAM | Serverless application template and local development workflow. |
| Lambda, API Gateway and Cognito | Defined in the application stack for compute, HTTP access and authentication. Not live after rollback. |
| CloudWatch and SNS | Logging, alarms and notifications defined for the application stack. |

The application deployment reached API Gateway stage creation, where AWS denied a required tagging operation. CloudFormation rolled back the application resources. The next deployment milestone is to validate the narrowly scoped permission, redeploy and verify the authenticated workflow end to end.

## Run locally

The commands below follow the Windows and WSL development setup used for the demo. They assume the project dependencies are installed. Use the repository root as the working directory in both terminals.

**Prerequisites:** Python 3, Node.js with npm, Docker, AWS SAM CLI and the project's Python dependencies, including OR-Tools. Start Docker before launching the local backend.

### 1. Start the backend — WSL

```bash
python3 scripts/local_sam.py
```

Check the [local health endpoint](http://127.0.0.1:3000/health) before starting the demonstration.

### 2. Start the frontend — Windows PowerShell

```powershell
npm.cmd --prefix frontend run dev
```

Open [http://127.0.0.1:5173/](http://127.0.0.1:5173/) or use the address printed by Vite. Keep both terminals running.

### 3. Check the demo

Load a scenario, introduce a delay and generate a proposal. Confirm that the proposal is not applied before approval. Check the resulting assignments in Driver View, then try Christmas Mode and switch languages.

## Validation and limitations

Development checks covered Python recovery logic, frontend behavior, browser interactions and compatibility. Local authentication simulations do not establish that hosted authentication works. The demo does not ingest live weather data, and modeled costs are not actual carrier invoices.

## What's next

- Complete the hosted deployment and test authenticated operator access, approval and monitoring.
- Add live visibility and weather signals to flag at-risk deliveries earlier.
- Evaluate larger, multi-depot scenarios against a baseline dispatch strategy.

## AI assistance and acknowledgements

OpenAI Codex assisted with implementation, refactoring, automated tests and infrastructure templates. ChatGPT assisted with product design, architecture discussions, troubleshooting and documentation. The recovery recommendations themselves come from constraint programming, not a language model.

FogChain builds on [Google OR-Tools](https://developers.google.com/optimization), [React](https://react.dev/), [TypeScript](https://www.typescriptlang.org/), [Vite](https://vite.dev/), [Docker](https://www.docker.com/) and [AWS SAM](https://aws.amazon.com/serverless/sam/). Third-party software and assets remain subject to their respective licenses.
