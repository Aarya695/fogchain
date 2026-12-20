# FogChain | Phase 1 AWS deployment readiness

19 December 2026 IST · Local inspection and isolated tests · **Hold production deployment**

The current release works locally and the optimizer passed the canonical check. The SAM template covers the core API and storage. The highest priority gaps are authenticated browser access, account and IAM verification, protected hosting, observability and live AWS proof. This audit created a private backup and this document. No Git actions, cloud deployments, purchases, live AWS account calls, changes to the application or new production builds were made. Public pricing and documentation were consulted. The local servers were left running.

## Recovery point before any changes

In Ubuntu on WSL, the private folder `/home/arya/FogChain-Backups/20261218T194813Z` contains the following. The timestamp is UTC. The directory has mode 0700 and files have mode 0600.

| File | Bytes | SHA-256 checked |
| --- | ---: | --- |
| FogChain.tar.gz | 133,083,272 | `dbe346da471501d547cdc73432c4a21c85c24eca9e92bc1222dfda8e3e29ef6d` |
| backend-image.tar | 285,912,576 | `bc41a5f43664b9645bd4a1129cb7b677ce1571d992b23b0df92889fe4b850f05` |

The project snapshot includes 9,041 regular files (331,528,690 bytes), four symlinks, local dependencies, build directories, project data, artwork and both audio sets. Only `.git` was excluded. Both checksum checks passed. GNU tar compared the project archive against the working tree with zero differences. The second archive holds the local `fogchainapi:fogchain-api` Docker image, ID `sha256:bd44f1939b400864e5f23447d1496f3eb2b7ac56b3c899191f8118cf24a5b19a`.

This is on the same machine. It does not protect against disk loss or capture transient SQLite state inside a running SAM container, outside downloads or external account profiles. Keep it private. An encrypted offline copy on a separate device is advisable before cutover. To inspect or recover later in WSL, use a fresh directory, never overlay the running workspace.

```bash
cd /home/arya/FogChain-Backups/20261218T194813Z
sha256sum -c SHA256SUMS
restore=$(mktemp -d)
tar -xzf FogChain.tar.gz -C "$restore"
printf '%s\n' "$restore"
```

Only if the original image must be recovered, load `backend-image.tar` on an isolated Docker daemon to avoid changing the local tag. A full restore drill has not been performed.

## Local evidence and cloud boundary

| Area | Observation | Production consequence |
| --- | --- | --- |
| Tools | WSL Ubuntu SAM CLI 1.175.0 and Docker Engine/CLI 29.1.3, Linux x86_64, warm SAM container. Windows PATH lacked SAM and Docker. Neither environment had AWS CLI or Finch on PATH. | Use WSL and Docker. Finch is optional and untested. Install AWS CLI v2 for the operator before preflight. |
| Identity | No standard AWS/Boto environment credentials, default profiles, login or SSO caches found in either environment. | Caller, account plan, existing stacks, ECR repositories, regional access, quotas, effective policies, organization restrictions, billing and credits are unknown. No inference about resources elsewhere. |
| Template | `sam validate --lint --region ap-south-1 --template-file template.yaml` passed. Three explicit SAM/CloudFormation resources. | This validates structure only. Review the transformed role, authorizer, invocation permissions and replacement behavior before executing any change set. |
| Live local system | Vite returned HTTP 200 at http://127.0.0.1:5173/ and SAM returned healthy API v1 at http://127.0.0.1:3000/health. | SQLite and local authentication bypass are development only. Keep them on loopback. No production data migration from SAM. |

**Proposed region** — Mumbai (`ap-south-1`) for an assumed India-based user base, local currency and an existing regional configuration example. The SDK recognizes the required regional endpoints. Mumbai is enabled by default in standard commercial accounts, while Hyderabad requires opt-in. Confirm account restrictions, user location and latency. Keep API, ECR, compute, identity, table and logs in one region. Global CDN caches and external weather calls preclude an unconditional India-only residency claim. See [AWS regions](https://docs.aws.amazon.com/global-infrastructure/latest/regions/aws-regions.html).

## What exists and what to complete

### Backend and optimizer

- [template.yaml](../template.yaml) defines one image Lambda, `FogChainApi`, 2,048 MB, x86_64, 30 s. [Dockerfile](../Dockerfile) uses the AWS Lambda Python 3.12 base and `lambda_handler.handler`. The image ran Python 3.12.16, OR-Tools 9.14.6206 with one solver worker, Pydantic 2.14.4 and boto3 1.45.2. The workspace, image and running SAM backend Python source hashes matched. Docker reported 285,898,575 bytes. The nine uncompressed layer archives totaled 797,383,168 bytes, comfortably within [Lambda limits](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html).
- The restricted Docker context and [local launcher](../scripts/local_sam.py) avoid sending the full mounted Windows tree. Keep production staging in a separate Linux directory with only reviewed build inputs. Exclude local overrides, warm-container settings, cached `.aws-sam` output, build products, credentials and all browser files. Do not reuse the local shortcut template or overwrite the working image tag.
- Provision a private same-region ECR repository after approval. Lock release tags, retain rollback digests, scan for vulnerabilities, pin a reviewed base digest and lock transitive dependencies. Produce a single Linux amd64 manifest. Check Lambda service pull permissions for `ecr:BatchGetImage` and `ecr:GetDownloadUrlForLayer` restricted to the intended function where supported. Use an immutable digest in the release. See [Lambda container requirements](https://docs.aws.amazon.com/lambda/latest/dg/images-create.html).
- In an isolated non-root container with networking off, read-only root, 512 MB writable temporary storage, one CPU and 2 GiB memory, a fresh process took 2.977 s to import, with observed peak RSS 119,352 KiB. The full local Docker run took 8.042 s including startup and both cases. These are single local observations. AWS initialization, network latency, concurrency, billed duration and memory peaks remain unmeasured.

| Synthetic case | Standalone CP-SAT with 2 s budget and independent feasibility check | Comparison |
| --- | --- | --- |
| CANONICAL-30 | OPTIMAL in 0.231 s. **30 shipments, 25 on time, 5 late, 0 unassigned, ₹1,800 modeled cost against ₹3,000 budget** | Complete in 0.289 s, 21,516 bytes |
| SEEDED-100, seed 20261217 | OPTIMAL in 0.151 s, feasible | Partial in 2.007 s, 66,563 bytes. CP-SAT recommended among available results |

- Keep CP-SAT, independent verification and explicit human approval unchanged. A partial comparison must remain visibly partial (HTTP 206). The API bounds comparisons at 2 s and solves at 5 s. The frontend requests 2 s and aborts after 20 s. Lambda and [HTTP API integration](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-quotas.html) both have a 30 s ceiling here. The handler discards the Lambda context. A browser timeout can precede a committed write. Measure cold and warm behavior, bound SDK retries, leave server response margin under the client timeout and reconcile ambiguous writes using the original request ID. Initial performance target for review is p95 below 10 s separately for cold and warm requests. Start without provisioned concurrency.
- Open-Meteo weather uses outbound HTTPS with a 5 s timeout and a per-container temporary cache with bounded fallback. No VPC or NAT gateway is required for the proposed setup. Review disclosure of coordinates, attribution and [commercial use terms](https://open-meteo.com/en/terms) before public use. Keep weather contextual and preserve provenance.

### API, identity and trust

- `FogChainHttpApi` is an HTTP API with a default stage, ANY proxy, payload v2, default JWT authorizer and route throttles of 10 requests/s with burst 20. The [ten endpoints](api-contract.md) cover health, scenario catalog, session creation and lookup, compare, solve, plan retrieval, approval, sensitivity and weather. Issuer and audience are mandatory parameters. No Cognito pool, client or login domain is defined. Health, catalog and weather rely on Gateway. Validate JWT enforcement on every business route and restrict Lambda invocation to the intended API. Do not enable direct browser Lambda invocation or a public function URL.
- The production configuration uses JWT and DynamoDB. The backend uses the trusted JWT subject for session ownership, checks versions and independently verifies plans. It records a human decision only. Driver View is a view within the operator session. There is no separate driver security role or approver entitlement. Admit only authorized operators unless distinct privileges are implemented and enforced server-side. A hidden UI control is insufficient.
- Use a restricted, invitation-only Cognito user pool, self-registration disabled, MFA with authenticator apps and a public SPA client without a secret. Set exact HTTPS callback and logout URLs. Use [authorization code with S256 PKCE](https://docs.aws.amazon.com/cognito/latest/developerguide/using-pkce-in-authorization-code.html). Require an appropriate access-token scope on protected routes, verify issuer and audience/client ID and reject ID tokens. An issuer/audience check alone can accept unintended token types. See [Gateway JWT behavior](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-jwt-authorizer.html).
- [useFogChain.ts](../frontend/src/useFogChain.ts) and the [API client](../frontend/src/api/client.ts) support manual bearer input in memory and an editable endpoint. The current initial health probe precedes sign-in, and changing a token can reset a session. Production needs login before protected calls, refresh preserving the same subject, sign-out clearing sensitive state and a locked HTTPS API origin. Retain local developer behavior only in local builds. No credentials in Vite variables, URLs, storage logs or bundles.
- Set `FrontendOrigin` to the exact deployed HTTPS origin without a trailing slash. The template defaults to HTTP localhost and permits HTTP parameters. Fail closed on production misconfiguration. CORS allows GET, POST, OPTIONS and Authorization/Content-Type, preflight cache 300 s. Test browser preflight without credentials, including the proxy route. Allow only preflight through without JWT if a separate OPTIONS route is needed. CORS does not authenticate clients. See [HTTP API CORS](https://docs.aws.amazon.com/apigateway/latest/developerguide/http-api-cors.html).

### Persistence and approval integrity

`FogChainSessionTable` is on-demand with PK/SK and TTL on `expires_unix`. [Repository](../src/fogchain/api/dynamodb_repository.py) uses consistent reads, conditional writes, transactions, version checks and request deduplication. Logical expiry is eight hours. [TTL removal is asynchronous](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/TTL.html). Receipts share expiry, so decide whether eight-hour records suffice before any real decisions. There is no configured point-in-time recovery, deletion protection or stack retention policy. Protect the table from deletion/replacement and agree on recovery and retention. PITR cannot substitute for a durable approval history.

Review IAM against [transaction authorization rules](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/transaction-apis-iam.html). The API role lists GetItem, PutItem, UpdateItem and `dynamodb:TransactWriteItems`. Transactions authorize the component operations. Remove the unsupported standalone action and validate the effective policy. The normal writes already list PutItem and UpdateItem. The separate [precompute command](../src/fogchain/api/precompute_sensitivity.py) needs a trusted short-lived role with table-scoped GetItem, PutItem and ConditionCheckItem. No direct browser table access. The API only reads current sensitivity results. No automatic precompute worker is provisioned.

Offline measurements used the actual repository serializer with a simulated DynamoDB client and the default 17 delay and 10 budget samples. The application checks serialized JSON against 409,600 bytes. These figures are neither billed units nor direct DynamoDB item measurements. See [DynamoDB item constraints](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/Constraints.html).

| Scenario or seed | STATE bytes | Sensitivity bytes | Local computation, seconds |
| --- | ---: | ---: | ---: |
| Canonical 30 | 38,642 | 123,853 | 2.675 |
| 100 · 20261217 | 112,966 | 393,673 | 4.844 |
| 100 · 0 | 110,764 | 375,510 | 7.230 |
| 100 · 1 | 110,764 | 374,551 | 5.068 |
| 100 · 42 | 111,084 | 380,946 | 8.614 |
| 100 · 2147483647 | 113,603 | 403,400 | 8.130 |

All samples fit. Only **6,200 bytes (1.51%)** remained in the largest case. Before promising the full grid for all inputs, test representative edited scenarios against real DynamoDB, verify the oversize failure path and use explicitly smaller supported sample sets if necessary. Preserve the unavailable state for missing or stale data.

### Frontend, assets and telemetry

- Hosting is absent from SAM. Use a private S3 REST origin with Block Public Access and [CloudFront origin access control](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/private-content-restricting-access-to-s3.html) scoped to the distribution. Redirect HTTP to HTTPS and use the default CloudFront hostname initially. No domain purchase is required. For a custom hostname, use an [ACM certificate in us-east-1](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/cnames-and-https-requirements.html). OAC protects the bucket. CDN viewers can still fetch public static files without signing in. Confirm publication rights for both voice sets and artwork or restrict viewer access before release.
- Build a clean release with `VITE_FOGCHAIN_API_BASE_URL` set to the stack's HTTPS `ApiUrl`. The current fallback is local loopback. Upload only reviewed `frontend/dist`. Use index.html as root, handle the exact callback route, restrict CSP connect-src and media-src, and avoid serving HTML as missing media. Use long caching only for fingerprinted assets. Revalidate HTML and unversioned winter assets, invalidate changed paths and retain previous versions.
- The existing local dist had 23 files totaling 2,603,709 bytes. Ten MP3 files (191,624 bytes) and five WebPs matched their source bytes. Repeat checks after CDN publication, including audio/mpeg, image/webp, HEAD, GET, [range requests](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/RangeGETs.html), user-gesture playback, captions, mute, replay and language change during playback. No media changes were made.
- Lambda has application logging calls, including raw route paths containing identifiers. No explicit log retention, gateway access logs, alarm notifications or budget controls are in the template. Verify execution-role log grants. Use route templates, request correlation IDs, error categories and timing only. Exclude headers, request bodies, coordinates and tokens. Set finite retention (suggest 14 days) because [CloudWatch logs default to indefinite retention](https://docs.aws.amazon.com/AmazonCloudWatch/latest/logs/Working-with-log-groups-and-streams.html). Start with Lambda errors, throttles, duration and Gateway 5xx alarms. Review 4xx, 206 rates, table throttling, transaction failures and log volume.
- Local pattern scan of 162 text files included source, configuration, tests and compiled output. Three matches were dynamic variables or test placeholders. No high-confidence embedded credential, key file or suspicious image environment name was found. This was not a forensic scan of 135 binary files, caches, dependency trees, Git history or every layer. Repeat secret and dependency scans on the staged release. Never upload the backup or entire workspace.

## Monthly cost scenarios

Planning estimate in USD for Mumbai and Indian CDN viewers using on-demand compute and pay-as-you-go CDN pricing. Public regional list rates checked during the audit via the [AWS Price List](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/using-the-aws-price-list-bulk-api-fetching-price-list-files-manually.html). Reprice against the actual account and plan before approval. No assumed promotional credits or free request, transfer or MAU allowances. Tax, foreign exchange and support are excluded.

| Item | Assumed rate | Per 1,000 missions |
| --- | --- | ---: |
| [Lambda](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSLambda/current/ap-south-1/index.json) | $0.0000166667 per x86 GB-second, $0.20 per million calls. 20,000 calls × 2 GB × 0.5 s average billed | $0.3373 |
| [HTTP API](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonApiGateway/current/ap-south-1/index.json) | $1.05 per million, 20,000 calls | $0.0210 |
| [DynamoDB](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonDynamoDB/current/ap-south-1/index.json) | $0.71 per million write units and $0.1425 per million read units. Assume 300,000 writes and 400,000 reads in units including transaction overhead | $0.2700 |
| [API transfer](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSDataTransfer/current/ap-south-1/index.json) | 0.5 GB outbound at $0.1093/GB | $0.0547 |
| [CloudFront](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCloudFront/current/index.json) and [S3](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/ap-south-1/index.json) | 2.6 GB at $0.109/GB, 20,000 HTTPS at $0.012 per 10,000, 2,000 origin GET at $0.0004 per 1,000 | $0.3082 |
| [CloudWatch](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCloudWatch/current/ap-south-1/index.json) | 0.1 GB ingested at $0.67/GB and 0.1 GB retained at $0.03/GB-month | $0.0700 |
| [Cognito Essentials](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCognito/current/ap-south-1/index.json) | 100 native monthly active users, all priced as billable at $0.015 each | $1.5000 |

Fixed example of $0.5025/month includes 1 GB of [ECR](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonECR/current/ap-south-1/index.json) at $0.10, 0.1 GB of S3 Standard at $0.025/GB and four standard alarms at $0.10 each. Assume no excess billable table storage or residual logs at idle. The model scales usage linearly and is illustrative. No production traffic has been measured.

| Monthly missions | Monthly active users | Estimated total |
| ---: | ---: | ---: |
| 0 | 0 | $0.50 |
| 100 | 10 | $0.76 |
| 1,000 | 100 | $3.06 |
| 10,000 | 1,000 | $26.11 |

If 100 users fall within included MAUs, the 1,000-mission case falls to about $1.56 before other allowances. Add $0.285/GB-month for billable Standard table storage beyond the included tier and $0.228/GB-month for PITR on protected data. S3 PUTs cost $0.005 per 1,000. Extra releases, backups, log retention, enhanced image scanning, SMS/email, custom domain/DNS, invalidations, KMS customer keys, WAF, provisioned concurrency, NAT and paid weather service are outside the baseline. Review existing shared usage and minimum charges.

**Spend exposure** — 10 accepted requests/s for 30 days at 2 s each and 2 GB would cost about $1,728 in Lambda compute alone before allowances. Throttling is best effort. Use restricted sign-in, pilot traffic limits, a small reserved concurrency limit if the account permits (consider five after quota review), and [AWS Budgets](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-managing-costs.html) notifications at $5 and $10 or the owner's chosen thresholds. Alerts can lag and cannot guarantee a cap.

## Manual actions for the owner

1. Confirm the target account privately, intended operator list, Mumbai and data-location policy, whether an operator may approve their own plan, retention requirements, publication rights, budget recipient and thresholds. Confirm the default CloudFront hostname is acceptable. No purchase is necessary for this choice.
2. Ask the administrator for an existing MFA-protected read-only IAM Identity Center assignment, the SSO start URL and its home region. If absent, plan identity setup separately with approval. Do not send keys, tokens, codes or account output in chat. Install [AWS CLI v2](https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html) in WSL. Use the [SSO wizard](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sso.html) locally. These are suggested preflight commands, not executed by this audit.

```bash
aws --version
aws configure sso --profile fogchain-audit
aws sso login --profile fogchain-audit
aws sts get-caller-identity --profile fogchain-audit --region ap-south-1 --query Account --output text
aws ec2 describe-regions --profile fogchain-audit --region ap-south-1 --all-regions --query 'Regions[].[RegionName,OptInStatus]' --output table
aws lambda get-account-settings --profile fogchain-audit --region ap-south-1 --query AccountLimit
```

3. Privately compare the account number with the intended account. Verify available services, regional quota headroom, existing resources, account plan, SCPs, permission boundaries, billing permissions and current spend with the administrator. A successful identity lookup alone does not prove deploy rights.
4. Before deployment, authorize a separately scoped deployment role and CloudFormation execution role with narrowly restricted PassRole, only required resource actions and artifact access. Keep read-only audit, deployment, runtime and sensitivity roles separate. Review the planned changes, actual estimate and rollback owner. Explicitly approve the environment and provisioning scope before any resource creation or upload.
5. After an approved staging deployment, accept the MFA invitation and billing/monitoring notifications, perform the human approval test with synthetic data, review results and authorize production cutover separately.

## Proposed sequence after authorization

1. Freeze a reviewed release manifest of source, dependency, image and asset hashes. Preserve local SAM. In a separate directory close the authentication, endpoint, IAM, logging, retention and timeout gaps. Run Python tests, lint, TypeScript, frontend tests, browser regressions and the documented local integration gates. Reproduce the canonical result before release.
2. Inventory existing resources and quotas first. Define budgets and monitoring, then private artifact storage, ECR, frontend bucket and CDN in isolated staging. Obtain the exact origin, configure restricted Cognito and the SPA client, then record issuer and audience. Treat even [SAM packaging and change-set preparation](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/sam-cli-command-reference-sam-deploy.html) as gated because uploads and managed-resource creation can precede change-set execution.
3. Build, test, scan and push the unique image. Review transformed IAM and resource changes for replacement or deletion. Deploy the table and authenticated regional API with the exact HTTPS origin, issuer and audience. Capture the image digest, stack outputs and rollback version. Verify denied access before onboarding operators.
4. Build and publish only the verified release dist for that endpoint. Upload fingerprinted assets first and HTML last. Run the checks below with synthetic users. Promote a reviewed release to production only after sign-off. Repeat environment-specific configuration, denial checks and smoke tests before wider access.

### Release gates

- Test unauthenticated, expired, wrong issuer/client, ID-token and insufficient-scope requests. Expect rejection before mutations. Test valid preflight and wrong-origin browser denial. Verify a second user's access returns 404. Ensure the S3 origin cannot be fetched directly. Inspect logs for sensitive data.
- Create, compare, adjust, save an alternative, reload a draft and explicitly approve only the current verified plan. Confirm canonical numbers, stale 409, changed-payload conflict, retry deduplication and historical receipts, logical expiry 410 and unavailable sensitivity. Confirm a failed or timed-out request produces no false success. Test live conditional writes and concurrent approval attempts.
- Check both visual modes and Driver View across desktop and mobile, including refresh, mode switch without mutations, all English and Hindi reactions, fallback captions, real audio delivery and sign-out isolation.
- Repeat cold and warm 30- and 100-shipment runs at one and five simultaneous users within approved limits. Review p50/p95, initialization, duration, max memory, billed time, 206 frequency, 429s, 5xx, weather fallback and transaction cancellations. Check alarm delivery and actual cost. Stop on any authorization bypass, unverified plan, mismatched receipt, canonical regression or persistent timeout.

### Rollback and teardown

- Before release, retain the prior frontend manifest and assets, stack parameters, matching API schema and image digest. Add a version/alias rollback target or retain a previous stack template pinned to the digest. On failure, pause new access/writes, reconcile in-flight requests and preserve receipts. Roll back compatible backend and frontend together, invalidate changed CDN paths and rerun denial and canonical tests. For a first deployment with no prior cloud version, disable access and retain the working local system. Never expose local SAM as a fallback.
- Do not roll back table data blindly. If necessary and separately authorized, restore PITR to a new table, reconcile versions and approvals, then switch configuration. No rollback should silently approve, dispatch or erase decisions.
- For approved teardown only, inventory owned resources by stack and tags. Stop traffic, revoke test access, retain required evidence and backups, disable and wait for CDN distribution changes, remove dependencies and delete only dedicated stacks in reverse creation order. Reconcile retained tables, backups, log groups, alarms, notifications, bucket versions and delete markers, ECR digests, SAM artifact storage, Cognito, DNS and certificates. Preserve shared resources. Review regional and global inventories and billing after reporting delays before removing spend alerts.

## Schedule and decision

Allow **1.5–3 engineering days** after access and decisions, approximately 1–2 hours for preflight, 6–10 hours for authentication, hosting and infrastructure hardening, 2–4 hours for staged deployment, and 3–8 hours for live verification, recovery rehearsal and cutover. Identity approvals, quota increases, legal review, DNS validation or remediation can extend this. No AWS provisioning has been authorized or started. The next gate is owner review.
