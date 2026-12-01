# Agentic migration UI: production readiness and backend hand-off

For the developer who takes over the agentic migration UI and wires the backend pieces it still lacks. It says what
works on today's Hub, what waits on which backend piece, the contract proposed for each piece, and how to switch a
feature on once its piece ships.

Backend references are to konveyor/tackle2-hub at `6c94cb5c` and konveyor/agentic-controller at `cdded34c` (`main`,
November 2026). The TypeScript contract `client/src/app/api/agentic/contract.ts` follows the controller types at
`38046470`, the version the Hub compiles against and decodes with. "Checked on a real Hub" means a local Hub at those
commits on kind, auth off, driven by this UI with `MOCK` unset (every capability off) and by a route-level smoke test
(72 of 72 checks).

## Contents

1. [Summary](#1-summary)
2. [What works on today's Hub](#2-what-works-on-todays-hub)
3. [What waits on which backend piece](#3-what-waits-on-which-backend-piece)
4. [How to switch a capability on](#4-how-to-switch-a-capability-on)
5. [Proposed contract](#5-proposed-contract)
6. [Design questions](#6-design-questions)
7. [RBAC](#7-rbac)
8. [Entity and field mapping](#8-entity-and-field-mapping)
9. [Mock and test infrastructure](#9-mock-and-test-infrastructure)
10. [Contract drift and upstream work to track](#10-contract-drift-and-upstream-work-to-track)
11. [Upstream PR split](#11-upstream-pr-split)
12. [Real-Hub behaviour differences](#12-real-hub-behaviour-differences)

## 1. Summary

### What ships

The agentic migration UI for tackle2-ui, on the Hub's agentic API (section 2) with the controller behind it:

- **Configuration:**
  - Skills and skill collections;
  - Agents and their test runs;
  - Models (Administration);
  - Migration plans, with a wizard.
- **Execution:**
  - Run migration plan from the Applications pages;
  - plan runs and stage runs, with details and YAML (logs and transcript once the Hub serves them);
  - the application Migration and Plan runs tabs;
  - approvals in the stage's live session, from the stage run page.
- **Upstream screens it touches** show their agentic parts only when the flag is on: the application inventory, the
  application details page, the archetype drawer and the target profiles page.
- **It replaces upstream's dev-preview agentic console** (konveyor/tackle2-ui#3546) and keeps that console's
  real-backend client (`client/src/app/api/agentic/` and `client/src/app/api/rest/agent-runs.ts`). Section 11 has the
  upstream story.

### Enabling it

- **On the UI container**, set `AGENTIC_ENABLED=true` (`isAgenticEnabled`, `client/src/app/Constants.ts`). The default
  is `false`. The flag gates:
  - every agentic route and the agentic sidebar group;
  - Administration > Models;
  - the agentic parts of the inventory, the application details page, the archetype drawer and the target profiles
    page.
- **On an operator install**, set `spec.agentic_enabled` on the Tackle CR (konveyor/operator#596, default `false`).
  That makes the agentic controller an opt-in operand. This path was not checked here: the test Hub ran without the
  operator.
- **Users** need the agentic scopes of section 7. A user without the agentic read scopes who opens an agentic URL
  lands on the application inventory.
- **How a production image decides:** `AGENTIC_ENABLED` alone turns the agentic UI on (`server/src/serverConfig.js`,
  default `false`), and every capability is off but `liveApprovals`. `MOCK` changes neither: the mock and the capability map's `MOCK` read
  (`servedByMock` in `client/src/app/agentic/capabilities.ts`) work only in a development bundle
  (`process.env.NODE_ENV === "development"`, as `client/src/index.tsx` starts the mock).
- **Dev server:** `AGENTIC_ENABLED` defaults to `true` when `MOCK` stubs the `agentic` group
  (`client/config/rspack.dev.mts`), for development against the mock.
- **`AGENTIC_STEER_ENABLED`** has no effect: this UI has no steering (section 10).

### The capability model in five lines

1. One static map, `capabilities` in `client/src/app/agentic/capabilities.ts`, has 18 keys, one per backend piece the
   UI waits on. `liveApprovals` is derived from it: on exactly when `stageApproval` is off.
2. Every key but `liveApprovals` is off against a real Hub and in every production bundle, and on with `MOCK=stub`
   on the dev server, whose `agentic-proposed` group serves the proposed routes of section 5. `liveApprovals` is the
   opposite of `stageApproval`: on against a real Hub, off with `MOCK=stub`.
3. While a key is off, the UI calls none of its routes and sends none of its fields. Its surfaces are hidden, read
   "Unavailable", or fall back to what the Hub serves (section 3).
4. The map is coupled to the release, not set at runtime: a UI release is built for the Hub it ships with.
5. To switch a piece on: match the contract in section 5, try it on a real Hub with the key set locally, then flip the
   key and its JSDoc for that release (section 4).

### The top five backend asks

1. **List runs by application and serve the application migration view.**
   - Minimum: `?filter=application:<id>` on `workflowruns` and `agentruns`, as hub#1186 did for `managed`.
   - Full: the `applicationMigrations` aggregate.
   - Unblocks the inventory column, the Migration and Plan runs tabs, and the run dialog's readiness without reading
     every run.
2. **A workflow reference on `TargetProfile`, with an API to set it** (`targetProfilePlans`). Unblocks:
   - plan assignment and the plans list Target profiles column;
   - migration paths and the recommended plan at start;
   - Run from the plans pages.
3. **Where a run's Model comes from, and a way to create a Model's credential.** The first is a Hub setting the Hub
   seeds in a migration, and a consumer that applies it to runs (`defaultModel`, route `defaultGateway`). The second is an endpoint that turns a Hub identity into the Secret that
   `credentialRef` names (`modelCredentials`). Without them, the three Agents the controller ships have no Model and
   cannot run from the UI.
4. **Run artifacts on the Hub** (ADR 0024, controller #353): GET `/agentic/agentruns/:name/transcript?offset=` and
   `.../logs?container=&offset=` (`agentRunLogs`, `agentRunTranscript`). Without them, the stage and test run pages
   have no Logs or Transcript tab.
5. **Durable approvals as a gate after the stage, or a confirmed "attended only"** (design question A, controller
   #348, `stageApproval`).

Next in line:

- correct cache headers and 409, 422 and 403 statuses on the Hub (section 2);
- in-use protection on delete, and a run cascade or run delete (design question E);
- skill attachments and a resolve endpoint;
- descriptions and display names.

## 2. What works on today's Hub

The Hub serves seven agentic groups under `/hub/agentic` (`HUB_AGENTIC_PATHS` in
`client/src/app/api/rest/agentic/paths.ts`): `agents`, `skills`, `skillcollections`, `gateways`, `workflows`,
`workflowruns` and `agentruns`. Each has a list (GET, POST) and `/:name` (GET, PUT, DELETE); `workflowruns` and
`agentruns` have no PUT. A run's live session is ACP: POST `agentruns/:name/acp/nonce`, then a WebSocket at
`agentruns/:name/acp`. Everything else the UI can show sits behind a capability (section 3) and is not requested
while that capability is off. Some REST functions check the key themselves and send nothing: the skills resolve
rejects as NotFound, logs and transcripts as Unavailable (their hooks return `isUnavailable`), Model create throws
without `modelCredentials`, a skill save with archetype, target profile or application attachments throws without
`hubScopeSkills`, the Model, Skill and plan reads join Providers, the default Model, attachments and migration paths
only while their keys are on, and the application migration view is composed from the served routes instead of the
aggregate. The others rely on their callers, whose queries are disabled and controls hidden while the key is off: the
Provider functions, `setDefaultModel`, `getSkillPlans`, the entity skill PUTs, `assignPlanToTargetProfile` and
`decideStage`. On a real Hub, a run of the whole execution plane sent no request to any proposed route.

The UI as a whole is behind `AGENTIC_ENABLED` (`isAgenticEnabled`, `client/src/app/Constants.ts`); the dev server
turns it on when `MOCK` stubs the `agentic` group.

### Screens

| Screen                         | Works on today's Hub                                                                                                                                                                                                                                                                                                                                                                 | Hidden or unavailable until (section 3)                                                                                                                                                                                                                                                                                        | Checked on a real Hub                                                                                                                                                                                                                                                                            |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Skills                         | List, detail, create (inline SKILL.md, git, OCI image), edit, rename (`spec.displayName`), delete; attach to Agents and skill collections (operator Agents disabled)                                                                                                                                                                                                                 | Archetype, target profile and application attachments (`hubScopeSkills`); Used in migration plans (`skillPlans`)                                                                                                                                                                                                               | Create, edit, rename, delete (inline source); taken name on Name and on Content; operator Agents disabled; no plans request                                                                                                                                                                      |
| Skill collections              | List, detail, create, edit skills and Agents, delete; name read-only on edit                                                                                                                                                                                                                                                                                                         | Description (`entityDescriptions`)                                                                                                                                                                                                                                                                                             | Lists and create form; a taken name shows the Hub's AlreadyExists on Name                                                                                                                                                                                                                        |
| Agents                         | List, detail, create, edit (name read-only), delete once no plan uses it; operator defaults read-only; an Agent with no gateway shows Model "None" (the three the controller ships)                                                                                                                                                                                                  | Description and rename (`entityDescriptions`); capabilities (`agentCapabilities`); default Model preselected (`defaultModel`)                                                                                                                                                                                                  | Create and edit send CRD fields only; AlreadyExists on Name; "None" for gateway-less Agents; Delete held while a plan uses the Agent                                                                                                                                                             |
| Agent test runs                | Start (`POST /hub/agentic/agentruns`) with a target branch the agent pushes its commits to, list per Agent, detail (its facts, the target branch, why a failed run failed); Start disabled for an Agent with no Model, with the reason. For the three Agents the controller ships (read-only, no Model) the dialog asks a Hub administrator to set a model                           | Added skills (`agentTestRunAddedSkills`); the transcript (`agentRunTranscript`)                                                                                                                                                                                                                                                | Start held with "has no model" for a gateway-less Agent                                                                                                                                                                                                                                          |
| Models (Administration)        | List, edit (model id free text; the provider read-only, as the endpoint and credential that match it are kept; `credentialRef`, `contextWindow` and `tier` kept), delete once no Agent names it (any of its gateways, on every Agent the Hub has, listed or not); a Model on a provider the controller does not probe (Bedrock, Vertex AI) reads Not verified, and Agents can use it | Create (`modelCredentials` and `providers`); Default label and Set as default (`defaultModel`); description (`entityDescriptions`)                                                                                                                                                                                             | List, edit form, unreachable alert; a saved edit kept `credentialRef`, `contextWindow` and `tier`; no request to a proposed route                                                                                                                                                                |
| Providers (Administration)     | Not registered                                                                                                                                                                                                                                                                                                                                                                       | The page, route and navigation entry (`providers`)                                                                                                                                                                                                                                                                             | No request to `/hub/agentic/providers`                                                                                                                                                                                                                                                           |
| Migration plans                | List, detail, create (wizard), edit (name read-only), delete while the plan has no runs; Require approval writes `execution.mode: approve`; Run from the plans pages is disabled and points to the application inventory; a stage Agent with no Model reads "None" and is flagged as having no Model, not as an unverified one                                                       | Target profiles column and assignment, and the plan page's Target profiles and Applications facts, hidden (`targetProfilePlans`); the wizard Skills step, its Excluded skills line and Skills by stage (`planSkillResolve`); exclusions (`skillExclusions`)                                                                    | List (managed filter, no Target profiles column); wizard create (CRD fields and the name annotation only) and the plan read back; a name taken on the Hub shown on Name; Run held on the plans pages; Delete held by a run, allowed once the runs are gone; Agent usage from the Hub's workflows |
| Plan runs                      | List, detail, stage detail with its AgentRun and its Details and YAML tabs; status with the controller's failure reason; a run shows its id (the plan's resource name, cut to 40 characters, and a time-based suffix); Approve for a live permission request on the stage page (design question A)                                                                                   | The Awaiting approval filter, Approve and Reject at any time (`stageApproval`); commits (hidden; `runResults`); run skills (`runSkills`); target profiles (`targetProfilePlans`); live usage; the Logs and Transcript tabs and every link to them (`agentRunLogs`, `agentRunTranscript`; "Review stage" opens Details)         | Start, Failed with the controller's stop reason on the run, stage and YAML; the list; only the stage's own AgentRun read; no logs or transcript request; live approvals with a scripted model                                                                                                    |
| Application inventory and tabs | Migration column and status filter, Run migration plan, Migration and Plan runs tabs; composed on the client. The run dialog creates one AgentWorkflowRun per application, proposes a fresh target branch and checks it, holds Run for a plan whose stage Agent has no Model (naming the plan and the Agent), and names each application the Hub refused, with its reason            | The Hub aggregate (`applicationMigrations`) and the statuses only it can report; recommended plan, target profile choice and plan filter (`targetProfilePlans`); skills preview (`planSkillResolve`); exclusions (`skillExclusions`); Action required, Approve and Reject (`stageApproval`); the Skills tab (`hubScopeSkills`) | One labelled AgentWorkflowRun posted per application; Failed, Ready to start and "Blocked: The application has no source repository."; the start's refusal of a Model-less plan, nothing posted                                                                                                  |
| Archetypes                     | The drawer's Target profiles tab shows upstream's table (generators, analysis profile); the target profiles page shows Name, Generators, Analysis profile and the row actions, like upstream                                                                                                                                                                                         | Plan per target profile and the Migration plan column (`targetProfilePlans`, and permission to read plans); Manage skills, the Skills column and the drawer's Skills fact (`hubScopeSkills`)                                                                                                                                   | The drawer's Details (no Skills fact) and Target profiles tab, and the target profiles page, as described                                                                                                                                                                                        |
| Live session and approvals     | The stage run page attaches to the live session of each running agent run of the stage (`useAcpSessions`, `client/src/app/queries/agentic/acp-session.ts`) and offers Approve for the oldest pending permission request (design question A)                                                                                                                                          | Durable approvals (`stageApproval`)                                                                                                                                                                                                                                                                                            | ACP nonce minted (smoke test); approve, two tabs, reload, timeout, fast denial, Reconnect and a lost session, with the controller and a scripted model                                                                                                                                           |

A plan with runs cannot be deleted from the UI: Delete is held while the plan has runs ("A migration plan with runs
cannot be deleted."), and no page deletes a run that started. See design question E. The one run a page deletes is a
plan run that never started (`PlanRun.notStarted`: none of its workflow runs has a `startTime`): it waits for its plan
to be Ready, ran nothing, and holds its applications ("A plan run on this application has not ended yet") until it
starts by itself. Its page offers Delete in Actions, with a confirmation, to users with `agentic.workflowruns:delete`;
`deletePlanRun` sends one `DELETE /hub/agentic/workflowruns/:name` per application and refuses once one has started.

### Conventions the UI relies on

| Convention                  | What the UI does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Code                                                                                                                                                                                                | Checked on a real Hub                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Managed filter              | Agents and AgentWorkflows are listed with `?filter=managed:true` (hub#1186); the Hub labels the Agents and AgentWorkflows created through it `konveyor.io/managed=true` (hub `AgentCreate`, `WorkflowCreate`). It labels no other kind, and only those two lists take the filter. A Model's usage reads the Agents unfiltered (`getAgentModelUses`): an Agent applied with kubectl or GitOps uses Gateways too. So do the delete checks of skills and skill collections and the edit warnings of both (`getAgentSkillUses`): such an Agent names SkillCards and SkillCollections too. An Agent's Delete check reads every AgentWorkflow unfiltered (`getPlanAgentUses`), so a workflow applied with kubectl or GitOps that names the Agent still holds Delete | `MANAGED_ONLY` in `client/src/app/api/rest/agent-runs.ts`                                                                                                                                           | Smoke: `true`, `false`, and 400 for another value                                           |
| Display names               | Create writes annotation `konveyor.io/display-name` on Agents, Gateways, SkillCollections and AgentWorkflows; a SkillCard uses `spec.displayName`. A PUT drops metadata, so the annotation is fixed at create                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `DISPLAY_NAME_ANNOTATION` in `client/src/app/agentic/adapters/common.ts`                                                                                                                            | Smoke: create keeps it, update leaves it                                                    |
| Names read-only on edit     | A PUT that renames is answered 204 and dropped, so the forms lock the name and the REST layer refuses a rename before any request                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | `assertNotRenamed`, `RenameNotSupportedError` in `client/src/app/agentic/errors.ts`                                                                                                                 | Smoke: rename PUT 204, old name kept                                                        |
| Plan run batch              | A plan run is the AgentWorkflowRuns sharing label `konveyor.io/planrun`; one run per application, named `{token}-{application id}`, token `{workflow name cut to 40}-{time base 36}{2 random}`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | `PLAN_RUN_LABEL` in `client/src/app/agentic/adapters/plan-runs.ts`                                                                                                                                  | Start posted one labelled run                                                               |
| Run inputs                  | Each run carries label `konveyor.io/application` and env `APP_ID`, env `TARGET_BRANCH` (the branch the harness pushes the agent's commits to; a test run's too), optional `spec.gateway`; the Hub adds `HUB_BASE_URL` and the token Secret                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `RUN_ENV` in `client/src/app/api/agentic/contract.ts`                                                                                                                                               | Smoke: the Hub's env entries                                                                |
| Stage AgentRun              | Named by the controller `{workflow run}-{stage}`, cut to 63 characters with a hash suffix (`stageAgentRunName`); the UI reads it from `status.stages[].agentRunName` and never composes it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | `client/src/app/api/rest/agentic/execution-common.ts`                                                                                                                                               | Smoke and the execution-plane check                                                         |
| Test runs                   | AgentRuns without label `konveyor.io/agentworkflowrun`, named `{agent}-test-{suffix}`, filtered by `spec.agentRef` on the client                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `isAgentTestRun` in `client/src/app/agentic/adapters/agent-runs.ts`                                                                                                                                 | Smoke: AgentRun create and delete                                                           |
| Client preflight            | An application with no repository, with a repository that is not Git (the harness clones Git only), or with no source credential (none linked with the role `source` and no default `source` credential, read from `/hub/identities`; unknown, so not reported, when the user cannot read credentials) is Blocked. A start is refused before any write (`StartRefusedError`) when an application has no plan, needs a plan picked, or a stage Agent has no Model or several and the run sets none (the Model comes from the stage Agent), or has a required parameter without a default (the run sets no parameters); the run dialog holds Run for such a plan, and for a plan not Ready, with `MigrationPlan.runBlocker`                                     | `applicationRunBlocker` in `client/src/app/agentic/run-eligibility.ts`; `StartRefusedError` in `client/src/app/agentic/errors.ts`; `toPlanRunBlocker` in `client/src/app/agentic/adapters/plans.ts` | "Blocked" for the application with no repository; a Model-less plan refused, nothing posted |
| Part-way start              | Each application's run is created on its own, and a refused one does not stop the rest; `PartialStartError` names the plan runs created and each application not started with the Hub's reason, shown as a warning toast that links the runs                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | `PartialStartError` in `client/src/app/agentic/errors.ts`                                                                                                                                           | Jest only                                                                                   |
| Adapter defaults            | Agent create sets `spec.image` to the image of a listed operator-managed Agent (the one annotated `konveyor.io/related-image: RELATED_IMAGE_AGENT_JAVA` first), so an operator install's release image; with none, `quay.io/konveyor/agent-java:latest`. Model create sets `spec.model.contextWindow` to 200000                                                                                                                                                                                                                                                                                                                                                                                                                                               | `toDefaultAgentImage`, `DEFAULT_AGENT_IMAGE`, `DEFAULT_CONTEXT_WINDOW` in `client/src/app/agentic/adapters/`                                                                                        | Smoke: an Agent without `spec.image` is 500                                                 |
| Target branch               | The run dialog and the Test agent dialog propose a fresh `konveyor/migration-<unix seconds>` on each opening (and rerun), and refuse a name go-git refuses as `refs/heads/<branch>`, the application's source branch, or one branch for two applications on the same repository URL (their runs would race on one branch)                                                                                                                                                                                                                                                                                                                                                                                                                                     | `defaultTargetBranch`, `invalidTargetBranchReason` in `client/src/app/api/agentic/contract.ts`; `targetBranchBlocker` in `client/src/app/agentic/run-eligibility.ts`                                |                                                                                             |
| Operator defaults read-only | Objects labelled `app.kubernetes.io/managed-by=agentic-controller-defaults` are read-only, and fan-out writes refuse them: the operator reverts their spec while the Hub answers 204                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | `OPERATOR_DEFAULTS_MANAGER`, `isOperatorManaged` in `client/src/app/agentic/adapters/common.ts`                                                                                                     | The operator's three Agents disabled in the skill form                                      |
| Error mapping               | A failure becomes `AgenticHubError` with a reason (NotFound, AlreadyExists, Invalid, BadRequest, Forbidden, Unauthorized, Unavailable, RenameNotSupported, Unknown) read from the status and the Kubernetes message, with the field it is about                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `client/src/app/api/rest/agentic/errors.ts`                                                                                                                                                         | AlreadyExists (500) shown on Name                                                           |
| Fresh reads                 | Every GET under `/hub/agentic` and on the proposed routes sends `Cache-Control: no-cache` and `Pragma: no-cache` (Hub caching bug, below)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | `freshAgenticRead` in `client/src/app/api/rest/agentic/fresh-reads.ts`, imported from `client/src/index.tsx`                                                                                        | Found on the real Hub                                                                       |
| Batch status                | A plan run's status is AwaitingApproval, then Running, then Pending when all are, any other non-terminal reads Running, then Failed, then Succeeded                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `aggregateStatus` in `client/src/app/agentic/adapters/plan-runs.ts`                                                                                                                                 |                                                                                             |

### Work done on the client

Paths are under `client/src/app/`.

| Logic                                  | Where                                                                                                                                                       | What the backend could do                                                                |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Plan runs from workflow runs           | `toPlanRunBatches` (`agentic/adapters/plan-runs.ts`), `readBatch` (`api/rest/agentic/execution-common.ts`)                                                  | A label selector on the runs lists, or the plan run as a resource                        |
| Runs by plan, by Agent, by application | Client filters on `spec.workflowRef`, `spec.agentRef` and label `konveyor.io/application`                                                                   | A label or field filter on `workflowruns` and `agentruns`, as hub#1186 did for `managed` |
| Application migration view             | `toApplicationMigrations` (`agentic/adapters/application-migrations.ts`), from every workflow run                                                           | The aggregate route `applicationMigrations` (section 5)                                  |
| Run preflight                          | `applicationRunBlocker`, the plan's `runBlocker` (`noModel`, `severalModels`, `missingParameter`, `notReady`; `agentic/adapters/application-migrations.ts`) | Report it in the aggregate; reject the create with a 4xx and the reason                  |
| Stage times and outcome                | Read from each stage AgentRun (`withStageAgentRuns`, `agentic/observability.ts`)                                                                            | Stage `startTime`, `completionTime` and outcome on `AgentWorkflowRun.status.stages[]`    |
| Plan readiness                         | `getPlanConfigurationChecks` (`agentic/projection.ts`) next to the workflow's `Ready` condition                                                             | A plan view that joins the stage Agents and Gateways                                     |
| Run counts                             | The plans list counts the workflow runs per `spec.workflowRef`                                                                                              | A count on the workflow                                                                  |
| Delete checks                          | The pages check usage before they offer Delete: Agents used by plans, Models by Agents, skills, collections, plans by runs                                  | In-use protection (409) on delete; the Hub has none                                      |
| Names of referenced objects            | Joined from the lists (`joinedList`, `api/rest/agentic/lists.ts`)                                                                                           | Names on the references                                                                  |
| A skill's Agents                       | Reverse lookup over `Agent.spec.skillCards`; a save writes one Agent PUT per changed Agent, not atomic                                                      | Acceptable at catalog scale                                                              |
| Plan runs by archetype                 | `runTouchesArchetype` (`agentic/projection.ts`): current membership, not a snapshot                                                                         | An `archetype` filter if runs are ever paged on the server                               |
| Display status                         | `getMigrationDisplayStatus` (`agentic/projection.ts`)                                                                                                       | Keep on the client (presentation)                                                        |

### Hub behaviour the UI works around

- **Caching.** The Hub answers GETs with `Last-Modified` set to the time of the answer and no `Cache-Control`, and
  answers `If-Modified-Since` in the same second with 304, even after a write, so a browser shows the list from
  before the write. The UI sends `no-cache` on agentic reads only; `/hub/applications` behaves the same, and the
  composed migration view reads it. The Hub should send `Cache-Control: no-store` (or no `Last-Modified`) on API
  answers.
- **Errors.** AlreadyExists and Kubernetes Invalid arrive as 500 with the message in `{"error": ...}`, and so can a
  Kubernetes Forbidden on the `konveyor.io` resources (`isAgenticRbacError`, `client/src/app/utils/agentic.ts`, reads
  it from the message); 409, 422 and 403 would let clients stop parsing messages. A DELETE of a missing object is 204.
  A failed read shows the Hub's status and message with Try again, and names the missing Role when the Hub's
  ServiceAccount is denied; "Unable to connect" is kept for no answer or a 502, 503 or 504 (`AgenticFetchError` and
  `AgenticFetchAlert`, `client/src/app/components/agentic-fetch-error.tsx`).
- **Transient failures.** The Hub answers 500 for API-server errors (a timeout, a leader change), and its route 502
  or 503 while the Hub restarts. A view that has read its data keeps it under "The information shown could not be
  refreshed" and keeps polling at its interval, so it catches up once the Hub answers; a read that never succeeded,
  or a 4xx, stops polling until Try again or the window regains focus (`pollThroughTransientErrors`,
  `client/src/app/queries/agentic-polling.ts`). Each poll retries a failure once, so an outage costs at most two
  requests per interval.
- **Strict decoding.** An unknown field is 400 (`json: unknown field`), matched case-insensitively, which is why
  proposed fields are sent only while their capability is on. Nested objects are decoded strictly too; the
  development mock checks the top level, `spec` and a workflow's `stages` only.
- **Spec-only PUT.** A PUT copies `spec` only and replaces it wholesale, so the UI always GETs and writes the whole
  spec back (section 8), and names and annotations cannot change.
- **Operator defaults.** The operator reverts writes to its defaults while the Hub answers 204 (hub#1138, which
  would have rejected them, is closed).
- **No in-use protection.** Deleting a SkillCard, Gateway, SkillCollection, Agent or AgentWorkflow that others
  reference succeeds and leaves the references. A deleted plan leaves its runs without a plan, so the UI holds the
  delete while a plan has runs.
- **Public Git skills only.** The skill loader clones a Git source without credentials and the SkillCard has no
  secret reference, so the skill form takes only an http or https URL and says the repository must be public.
- **Model create.** No API turns a Hub identity into the Secret a Gateway's `credentialRef` names, so a Hub with
  credentials but no Providers cannot create a Model from the UI.
- **Test runs of the shipped Agents.** The three Agents the controller ships declare no gateway and expect the run to
  name one; the Test agent dialog names none, so they cannot be test-run until a test run can name a model
  (`AgentRun.spec.gateway`, which the controller accepts for an Agent with no gateways) or the Hub stores a default
  model that runs use (`defaultModel`). The dialog says so instead of offering Edit.
- **No OpenAPI** for the agentic routes; the contract is `client/src/app/api/agentic/contract.ts` against the
  controller types.

## 3. What waits on which backend piece

One row per key of `capabilities` (`client/src/app/agentic/capabilities.ts`; its JSDoc is the source). Every key but
the derived `liveApprovals` (last row) is off against a real Hub and on with `MOCK=stub` (the mock's `agentic-proposed`
group serves them all). The routes named are the keys of section 5.

One rule for what is off: whatever no object can have while a capability is off, or a list never carries, is hidden,
whether a column, tab, section, wizard step or single fact. "Unavailable" is only for a fact some objects have and
this one lacks (a cell whose neighbours in the same column can have data), or a read that failed. A list column the
user may not read in any row is hidden the same way.

| Key                       | Surfaces                                                                                                                                                                                              | Off (today's Hub)                                                                                                                                                                                                                                                                                                                           | Waits on                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Tracking                               |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------- |
| `applicationMigrations`   | Inventory Migration column and filters, the "need action" alert, the application Migration and Plan runs tabs, the run dialog's readiness                                                             | Composed on the client from the workflow runs (latest per application) and the client preflight; fields and statuses only the aggregate serves are left out                                                                                                                                                                                 | A Hub aggregate (route `applicationMigrations`), or an `application:<id>` filter on the `workflowruns` and `agentruns` lists                                                                                                                                                                                                                                                                                                                                                                                                                     | hub#1186 (the filter mechanism)        |
| `targetProfilePlans`      | Assigning a plan to a target profile, the plan on target profiles, the plans list Target profiles column, a plan's migration paths and impact, a run's target profiles, the recommended plan at start | Assignment and the column are hidden; the archetype Target profiles tab shows upstream's table; the Migration tab hides its Target profile fact and its Migration plan fact names the latest run's plan; the plan page hides its Target profiles and Applications facts; Run from the plans pages is disabled; a run needs an explicit plan | A workflow reference on the Hub TargetProfile, which has only `name`, `generators` and `analysisProfile` (hub `shared/api/archetype.go`); routes `migrationPaths` and `targetProfileWorkflow`                                                                                                                                                                                                                                                                                                                                                    |                                        |
| `providers`               | The Providers page, route and navigation entry; "Go to providers" on the Models empty state; the Model form's provider picker and available models                                                    | Not registered; the Model form shows the provider read-only, named from a fixed catalog, and a free-text model id                                                                                                                                                                                                                           | A Provider resource with an available-models probe (routes `providers`, `provider`, `providerModels`), or a decision that the fixed catalog is final. `GatewaySpec.provider` is a free string the controller only normalizes. With `providers` on, the UI writes the Provider's name to `GatewaySpec.provider`; the backend must resolve it to the runtime id from the Provider's `spec.type` before the controller reads it (section 5, Provider types), and a Provider's `spec.identity` needs the same identity-to-Secret step as a Gateway's |                                        |
| `defaultModel`            | Set as default and the Default label on Models; the agent form preselecting the default; a test run of an Agent with no model using it                                                                | Hidden; nothing preselected; the setting is not read                                                                                                                                                                                                                                                                                        | A stored default (route `defaultGateway`, a Hub setting seeded as `""`) and a consumer that applies it to runs; today a run without `spec.gateway` gets the Agent's single declared gateway (controller `validateGateway`)                                                                                                                                                                                                                                                                                                                       |                                        |
| `modelCredentials`        | Create model (with `providers`) and its credential field                                                                                                                                              | Create model hidden; an edit keeps `spec.credentialRef`                                                                                                                                                                                                                                                                                     | A Hub endpoint that turns a Hub identity into the Secret `credentialRef` names (proposed `GatewaySpec.identity`)                                                                                                                                                                                                                                                                                                                                                                                                                                 |                                        |
| `hubScopeSkills`          | The skill form's archetype, target profile and application pickers; Manage skills on archetypes, target profiles and the application Skills tab; those usage rows                                     | Hidden; skills attached to Agents work                                                                                                                                                                                                                                                                                                      | A Hub relation from SkillCard to archetype, target profile and application, used when stage AgentRuns are assembled (routes `skillAttachments`, `skillCardAttachments`, `archetypeSkills`, `targetProfileSkills`, `applicationSkills`)                                                                                                                                                                                                                                                                                                           |                                        |
| `agentTestRunAddedSkills` | Added skills in the Test agent dialog; Test with an agent on a skill page                                                                                                                             | Hidden; a test run uses the Agent's own skills                                                                                                                                                                                                                                                                                              | A run-level skill list on AgentRun (proposed `AgentRunSpec.skillCards`); `AgentRunSpec` has none                                                                                                                                                                                                                                                                                                                                                                                                                                                 |                                        |
| `planSkillResolve`        | The plan wizard Skills step, Skills by stage on a plan, the run dialog's skills preview                                                                                                               | The wizard Skills step and its Excluded skills line, and Skills by stage on a plan, are hidden; so is the run dialog's Review skills by stage without `applicationMigrations`; the resolve is refused as NotFound with no request                                                                                                           | A dry-run resolve over a draft workflow (route `workflowSkillsResolve`) answering the skills per stage with their origins                                                                                                                                                                                                                                                                                                                                                                                                                        |                                        |
| `skillPlans`              | Used in migration plans on the skill Usage tab                                                                                                                                                        | Hidden; not requested                                                                                                                                                                                                                                                                                                                       | A route keyed by skill (`skillWorkflows`), or the resolve route                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |                                        |
| `skillExclusions`         | Exclusion checkboxes in the plan wizard and the run dialog; excluded skills on plans and plan runs                                                                                                    | Hidden; no exclusion is written                                                                                                                                                                                                                                                                                                             | `skills.exclude[]` on `AgentWorkflowStage` (today `name`, `agentRef`, `instructions`, `execution`) and on `AgentWorkflowRun.spec`                                                                                                                                                                                                                                                                                                                                                                                                                |                                        |
| `stageApproval`           | Awaiting approval (status, plan runs filter); Approve and Reject on the Migration tab, the inventory and the run pages, at any time                                                                   | No stage is Awaiting approval (the status is derived only while the key is on); the Awaiting approval filter, the inventory's Action required, and Approve and Reject outside the live session are hidden; approval happens in the live session (`liveApprovals`)                                                                           | A gate after the stage (design question A): proposed `status.stages[].awaitingDecision` and route `stageDecision`                                                                                                                                                                                                                                                                                                                                                                                                                                | controller #348                        |
| `agentRunLogs`            | The Logs tab of the stage run page, live and after the run                                                                                                                                            | The tab and every link to it are hidden ("View logs"; "Review stage" opens Details), and the approval alert asks to check the commits only. No request; the Hub serves no logs                                                                                                                                                              | Run artifact persistence and a Hub route (`agentRunLogs`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | controller #353 (ADR 0024), issue #341 |
| `agentRunTranscript`      | The Transcript tab of the stage run page and the transcript of the test run page, once the pod is gone                                                                                                | The tab and every link to it are hidden, and the test run page ends with its facts. No request                                                                                                                                                                                                                                              | The same persistence and a Hub route (`agentRunTranscript`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | controller #353 (ADR 0024), issue #341 |
| `entityDescriptions`      | Descriptions of Agents, Models, Skill collections and plans; renames of those (`spec.displayName`); stage and run display names                                                                       | Inputs hidden and never sent; descriptions hidden; names fixed at create                                                                                                                                                                                                                                                                    | `description` and `displayName` on `AgentSpec`, `GatewaySpec`, `AgentWorkflowSpec` and `SkillCollectionSpec`, or an annotation the Hub keeps on update                                                                                                                                                                                                                                                                                                                                                                                           |                                        |
| `agentCapabilities`       | The Capabilities field and fact on Agents                                                                                                                                                             | The field and the Capabilities fact on an Agent are hidden, and nothing is sent                                                                                                                                                                                                                                                             | A `capabilities` field on `AgentSpec`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |                                        |
| `runResults`              | A run's commits and pushed branch on the Migration tab, plan runs and stage runs                                                                                                                      | No Commits section on the stage page and no Commits fact on a plan run; the Migration tab shows commits only when a run reports them                                                                                                                                                                                                        | The push record in the harness termination data                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | controller #349, issue #129            |
| `runSkills`               | The skills a run assembled: plan run and stage skills                                                                                                                                                 | Hidden on plan runs and stage runs                                                                                                                                                                                                                                                                                                          | The assembled skills on `AgentRun.status`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | controller issue #172                  |
| `liveApprovals`           | Derived, not a backend piece: on exactly when `stageApproval` is off. Approve on the stage run page, answered in the live ACP session (the harness's permission request; design question A)           | On today (off only when `stageApproval` is on)                                                                                                                                                                                                                                                                                              | Nothing; it goes when `stageApproval` is on                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |                                        |

Run usage has no key. An AgentRun's proposed typed `status.usage` (controller #282) is read when present, else
`status.terminationData.usage`, and while a run is live the session's usage fills the rest. Each reading is a single
fact that says "Not reported" when absent, so nothing needs switching when the field ships.

## 4. How to switch a capability on

The map is static and release-coupled: the operator installs a UI with the Hub it was built for, so what the backend
serves is a property of the release. When a backend piece ships:

1. **Match the contract.** Compare the shipped route or field with section 5. If it differs, change the REST
   function in `client/src/app/api/rest/agentic/`, its types in `client/src/app/api/agentic/proposed.ts`, the
   adapter, and the mock's handler in `client/src/mocks/stub-new-work/agentic/proposed-handlers.ts`.
2. **Try it on a real Hub.** Set the key to `true` locally and run
   `AGENTIC_ENABLED=true AUTH_REQUIRED=false TACKLE_HUB_URL=<hub> npm run start:dev` with `MOCK` unset: only that
   feature is on, and every request goes to the Hub. To see the other proposed features next to a real Hub, add
   `MOCK=stub=agentic-proposed`: the mock then fakes only the proposed routes and turns every key on. Use it for reads
   only: writes on the CRD routes then send proposed fields, which the real Hub refuses with 400, and the faked routes
   answer from the mock's own applications and archetypes.
3. **Flip the key** in `client/src/app/agentic/capabilities.ts` for the release that ships with that Hub, and update
   its JSDoc. A key may gate only some surfaces: with `runResults` off, the Migration tab still shows commits a run
   reports, so check every surface its JSDoc names. Once no supported Hub lacks the piece, delete the key and its
   reads, move the route to `HUB_AGENTIC_PATHS`, and move the mock handler from `agentic-proposed` to the `agentic`
   group. For a field key, also move the field from `proposedSpecFields` to `specFields` (or, for a stage field, from
   its item's `proposed` list to `fields`) in `client/src/mocks/stub-new-work/agentic/crd/config-codec.ts` or
   `crd/execution-codec.ts`, or the `agentic` mock group answers 400 for it; write it always instead of through
   `proposedFields()` or `executionFields()`; and add it to its CRD type in `client/src/app/api/agentic/contract.ts`.
   When `defaultGateway` moves, keep its no-cache read (`client/src/app/api/rest/agentic/fresh-reads.ts`):
   `HUB_AGENTIC_PATHS` holds `/hub/agentic` roots only.
4. **Checklist.**
   - A REST test for the route against the served shape (`client/src/app/api/rest/agentic/*.test.ts`, with
     `client/src/app/api/rest/agentic/__fixtures__/hub-server.ts`).
   - Write gating: proposed fields go out only through `proposedFields()`
     (`client/src/app/api/rest/agentic/proposed-fields.ts`) or `executionFields()`
     (`client/src/app/api/rest/agentic/execution-common.ts`); a test shows none is sent while the key is off.
   - Off-state tests stay while the key exists: `withCapabilities({ key: false })` from
     `client/src/app/test-config/capabilities.ts` (every test starts with every key on).
   - Query effects: a new write names what it refetches in `MUTATION_EFFECTS`
     (`client/src/app/queries/agentic/keys.ts`).
   - The mock e2e suite runs with every key on: `npm run test:e2e:mock`.
   - Sections 3 and 5 of this document: `client/src/app/agentic/handoff-doc.test.ts` fails when a key or a proposed
     route has no row, or a row has no key.

## 5. Proposed contract

### Routes

`PROPOSED_AGENTIC_PATHS` in `client/src/app/api/rest/agentic/paths.ts` (its JSDoc is the source; `pathOf` fills a
template). Types are in `client/src/app/api/agentic/proposed.ts`; resource bodies are `{ metadata, spec }` as on the
served routes. Four of the types are the UI's own, from `client/src/app/agentic/types.ts`: `SkillWorkflows` is
`SkillPlansResponse`, `WorkflowSkillsResolveRequest` is `ResolvePlanSkillsRequest`, `WorkflowSkillsResolution` is
`SkillsByStage`, and `ApplicationMigrationResource` extends `ApplicationMigrationView`. The mock implements each route
(`proposed-handlers.ts`).

| Key                     | Path                                                     | Methods and contract                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Capability              |
| ----------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------- |
| `providers`             | `/hub/agentic/providers`                                 | GET `ProviderResource[]`; POST, 201                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `providers`             |
| `provider`              | `/hub/agentic/providers/:name`                           | GET, 404 when unknown; PUT `{ metadata, spec }`, 204, spec replaced; DELETE, 204                                                                                                                                                                                                                                                                                                                                                                                                           | `providers`             |
| `providerModels`        | `/hub/agentic/providers/:name/models`                    | GET `ProviderModel[]` `{ id, displayName }`                                                                                                                                                                                                                                                                                                                                                                                                                                                | `providers`             |
| `defaultGateway`        | `/hub/settings/agentic.gateway.default`                  | GET a JSON string, the Gateway name, `""` when none (a 404 reads the same); PUT a string, 204. The Hub must seed the key as `""` in a migration, because its settings PUT answers 404 for a missing key and the UI never POSTs. The route stores any value and does not check that the Gateway exists: a name no Gateway has reads as no default                                                                                                                                           | `defaultModel`          |
| `skillWorkflows`        | `/hub/agentic/skills/:name/workflows`                    | GET `SkillWorkflows`: the plans whose stages get the skill; 404 for an unknown SkillCard                                                                                                                                                                                                                                                                                                                                                                                                   | `skillPlans`            |
| `skillAttachments`      | `/hub/agentic/skillattachments`                          | GET `SkillAttachment[]` `{ skill, scope, resource }`, scope `archetype`, `targetProfile` or `application`                                                                                                                                                                                                                                                                                                                                                                                  | `hubScopeSkills`        |
| `skillCardAttachments`  | `/hub/agentic/skills/:name/attachments`                  | PUT `SkillAttachmentsRequest`, 204: replaces one skill's attachments                                                                                                                                                                                                                                                                                                                                                                                                                       | `hubScopeSkills`        |
| `archetypeSkills`       | `/hub/archetypes/:id/skills`                             | PUT `AttachedSkillsRequest` `{ skills: { name }[] }`, 204: replaces the set                                                                                                                                                                                                                                                                                                                                                                                                                | `hubScopeSkills`        |
| `targetProfileSkills`   | `/hub/archetypes/:id/targetprofiles/:profile/skills`     | PUT `AttachedSkillsRequest`, 204                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `hubScopeSkills`        |
| `applicationSkills`     | `/hub/applications/:id/skills`                           | PUT `AttachedSkillsRequest`, 204                                                                                                                                                                                                                                                                                                                                                                                                                                                           | `hubScopeSkills`        |
| `workflowSkillsResolve` | `/hub/agentic/workflows/skills/resolve`                  | POST `WorkflowSkillsResolveRequest` (`ResolvePlanSkillsRequest`: stage Agent names, target profile and application Hub ids, excluded SkillCard names; not a workflow spec), 200 `WorkflowSkillsResolution` (`SkillsByStage`, with `stages` and `everyStage`). A stage with no `name` answers `""`, which the UI words by its order. An unknown Agent, application or target profile adds no skills. 400 for a malformed body or a target profile pick outside the application's archetypes | `planSkillResolve`      |
| `migrationPaths`        | `/hub/agentic/migrationpaths`                            | GET `MigrationPathResource[]`: one entry for every target profile of every archetype, in archetype then target profile name order, with the archetype's `applications` (always present) and the `workflow` it uses (absent means none)                                                                                                                                                                                                                                                     | `targetProfilePlans`    |
| `targetProfileWorkflow` | `/hub/archetypes/:id/targetprofiles/:profile/workflow`   | PUT `TargetProfileWorkflowRequest` `{ name }`, 204; 400 for an empty or missing `name`; 404 for an unknown archetype, a profile not of that archetype, or an unknown workflow                                                                                                                                                                                                                                                                                                              | `targetProfilePlans`    |
| `stageDecision`         | `/hub/agentic/workflowruns/:name/stages/:stage/decision` | POST `StageDecisionRequest` `{ decision: approve \| reject }`, 204. `:stage` is `status.stages[].name`. A stage that succeeded waits; approve starts the next stage (or completes the run), reject fails the stage and the run. It applies to that workflow run only. The same decision again is 204; 409 when the stage never waited or was decided the other way; 404 for an unknown run or stage; 400 for any other decision                                                            | `stageApproval`         |
| `applicationMigrations` | `/hub/agentic/applicationmigrations`                     | GET `?application=1,2`, `ApplicationMigrationResource[]`, one per application asked for that the Hub knows (none asked: `[]`). Plan runs are batch ids (`konveyor.io/planrun`), plans are AgentWorkflow names, and `preflightReason` is shown as served, not translated                                                                                                                                                                                                                    | `applicationMigrations` |
| `agentRunLogs`          | `/hub/agentic/agentruns/:name/logs`                      | GET `?container=&offset=` (bytes), `text/plain`, header `X-Log-Source: live \| saved`. `container` is `agent` or `skill-loader`, `agent` when absent. An offset at or past the end answers an empty body; 400 for a malformed offset; 404 for an unknown run or container, and while the container has written nothing                                                                                                                                                                     | `agentRunLogs`          |
| `agentRunTranscript`    | `/hub/agentic/agentruns/:name/transcript`                | GET `?offset=` (lines), `application/x-ndjson`, headers `X-Transcript-Status` (`recording`, `complete`, `incomplete`, `skipped`; another value reads as `incomplete`) and `X-Transcript-Skip-Reason` (`approve mode`, `askUser enabled`). A skipped run answers 200 with no lines, its status and reason; 404 for an unknown run, and until the recorder has created the run's directory; 400 for a malformed offset; an offset at or past the end answers no lines                        | `agentRunTranscript`    |

Why some routes take the shape they do:

- `defaultGateway` is a seeded setting. The UI writes it with a PUT only, as the upstream UI writes every Hub setting
  (`updateSetting` in `client/src/app/api/rest/settings.ts`). A POST on a 404 was not chosen: the Hub already seeds
  each setting it serves in a migration, and a second write path for one setting would need its own 409 handling.

### Fields

Read leniently (absent means not reported, never "none"); written only while their capability is on.

| Field                                                                                                                                                                                                                                                                         | Capability                |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- |
| `spec.description`, `spec.displayName` on Agent, Gateway, AgentWorkflow and SkillCollection                                                                                                                                                                                   | `entityDescriptions`      |
| `displayName` on a workflow stage and on the run's `status`                                                                                                                                                                                                                   | `entityDescriptions`      |
| `AgentSpec.capabilities`                                                                                                                                                                                                                                                      | `agentCapabilities`       |
| `GatewaySpec.identity` (a Hub identity, written `{ id }`). On create the UI sends no `credentialRef`: the Hub makes the Secret and sets the `credentialRef` the CRD requires. An edit sends the kept `credentialRef`, and `identity` when one is picked; then `identity` wins | `modelCredentials`        |
| `AgentRunSpec.skillCards` (added skills of a test run)                                                                                                                                                                                                                        | `agentTestRunAddedSkills` |
| `skills.exclude[]` `{ ref }` on a workflow stage and on `AgentWorkflowRun.spec`                                                                                                                                                                                               | `skillExclusions`         |
| `AgentWorkflowRun.spec.targetProfile`, `spec.archetype`: written `{ id }`, read `{ id, name }`; `targetProfile: null` means none                                                                                                                                              | `targetProfilePlans`      |
| `status.stages[].awaitingDecision` `{ since }` (the stage's AgentRun succeeded and the stage, its `phase` still Running, waits for a decision), `approvedAt`                                                                                                                  | `stageApproval`           |
| `status.stages[].startTime`, `completionTime`                                                                                                                                                                                                                                 | read when present         |
| `status.stages[].commits`                                                                                                                                                                                                                                                     | `runResults`              |
| `status.stages[].sessionMessages`                                                                                                                                                                                                                                             | `agentRunTranscript`      |
| `status.skills` on AgentWorkflowRun                                                                                                                                                                                                                                           | `runSkills`               |
| `AgentRun.status.usage` (`RunUsage`: tokens, context, compactions, turns, cost, currency, model; `cost` is a decimal string, as `ExecutionSpec.maxCost`)                                                                                                                      | read when present         |

### Provider types

With `providers` on, the Model form writes the Provider's name to `GatewaySpec.provider` (`toGatewaySpec` in
`client/src/app/agentic/adapters/models.ts`) and reads it back as that Provider. The controller passes
`GatewaySpec.provider` to the run as `KONVEYOR_LLM_PROVIDER`, and the harness sets `GOOSE_PROVIDER` from it and forwards
the key and endpoint by that id (controller `harness/internal/goose/lifecycle.go` `providerEnv`). So the backend must
resolve a Provider name to a runtime provider id from the Provider's `spec.type` wherever it reads the field (the run's
environment, the Gateway verification probe). A `provider` that names no Provider stays a runtime id, as today. A
Provider's `spec.identity` needs the same identity-to-Secret step as a Gateway's (`modelCredentials`). Nothing changes
while `providers` is off: the Model form then writes a runtime id from its fixed catalog.

| Provider `spec.type` | Runtime provider id                                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `anthropic`          | `anthropic`                                                                                                                   |
| `openai`             | `openai`                                                                                                                      |
| `vertex`             | `gcp_vertex_ai` (credentials from ADC, no API key)                                                                            |
| `other`              | `openai`: an OpenAI-compatible endpoint, `spec.endpoint` as its host                                                          |
| `azure_openai`       | None that works today: the harness passes `azure_openai` through but forwards no key or endpoint for it ("unmapped provider") |
| `ollama`             | None that works today: the harness passes `ollama` through but forwards no endpoint for it                                    |

The fixed catalog (`PROVIDER_CATALOG` in `client/src/app/pages/agentic/models/components/provider-catalog.ts`) also
offers `xai` and `aws_bedrock`, and the harness also maps `google`; no Provider type names them yet, so a Model of
those providers cannot move to a Provider until the type list covers them. The alternative is a separate field naming
the Provider (for example `GatewaySpec.providerRef`), with `provider` kept the runtime id: the Model form would then
write the id from the Provider's type, and the mapping above would move to the UI.

### Naming rules

- New collections are `/hub/agentic/<plural>`, lowercase, no hyphens, one object at `/:name` (the Kubernetes name),
  as the served groups are.
- Relations of an existing Hub resource are sub-resources of it (`/hub/archetypes/:id/skills`), as its tags are.
- A sub-resource of an agentic object takes the object's name (`/hub/agentic/agentruns/:name/logs`).
- A route that only reads should be a GET: `workflowSkillsResolve` is a POST, which the Hub's RBAC would check as
  `agentic.workflows:post` (section 7).

## 6. Design questions

### A. Approvals happen in the live session

Today (`stageApproval` off, `liveApprovals` on):

- Require approval on a stage writes `execution.mode: approve` (`toStageMode` in
  `client/src/app/agentic/adapters/plans.ts`). The harness then asks permission for each tool call (ACP
  `session/request_permission`) and offers the ask only to attached viewers. With no viewer the ask is denied at once;
  when nobody answers within `HARNESS_HITL_TIMEOUT_SECONDS` (default 180, at most 600) it is denied (controller
  `harness/internal/tee/tee.go`). A denied ask declines that action and the stage goes on. A run never waits for a
  decision, and the next stage starts when the previous one succeeds.
- The stage run page attaches to the session of each of the stage's agent runs (one per application) that is `Running`
  with `ACPReady` True (`StageAgentRun.acpReady`), when the stage requires approval and the user has
  `agentic.agentruns.acp`: a nonce, then a WebSocket, per agent run (`useAcpSessions` in
  `client/src/app/queries/agentic/acp-session.ts`, used by `useApproveStage`). Each session dials, redials and closes
  on its own. While one of them is `Pending` or not listening yet, the page reads the agent runs every second instead
  of every five, so it attaches soon after `ACPReady` turns True. The harness starts the stage as soon as its endpoint
  listens, and `ACPReady` follows up to about two seconds later (the pod's readiness probe runs every 2 s): an ask
  made in that time reaches no viewer and is denied.
- On a live Hub the plan form's checkbox reads "Require approval for each action", described "The agent asks for
  approval before each action in this stage, on the stage page while it runs. A request no one answers in time is
  denied.", and the stage's Details tab reads "Before each action, while the stage runs" whatever the stage's status
  (nothing records the answers, so a stage that succeeded does not read "No approval recorded"). The mock keeps
  "Require approval after this stage" and "Required after this stage". No stage reads Awaiting approval, and a stage
  after a gated one starts after that one finishes, not after it is approved.
- The durable path, behind `stageApproval`: the run reports `status.stages[].awaitingDecision` and the UI answers with
  `stageDecision` (section 5). Controller #348 (ADR 0023) adds an attended stage that asks a human before planning.

Outcome: on today's backend approvals are live only. While the harness offers a permission request, the stage run
page's alert offers Approve, which answers the request with its `allow_once` option. A request covers one agent
action, not the stage; one nobody answers within `HARNESS_HITL_TIMEOUT_SECONDS` is denied and the stage carries on
without that action, and with nobody attached every request is denied at once. No other page shows a request, because nothing outside the session records it.

- Approve only, per action and per application: no Reject on this path (`reject_once` declines one action, not the
  run). In a run on several applications the alert shows the oldest open request across the stage's agent runs and
  names its application; Approve answers it in that application's session only, whichever application the page shows.
  A confirm acts only on the request it was opened for: request ids repeat across applications, so the page keys a
  request by agent run and id.
- Only the stage page attaches: each attachment opens a connection in the run's pod, so the plan run page, the
  Migration tab and the inventory do not. The plan run page, and the stage page of another stage, say which running
  stage asks for approval before each action and link to its stage page.
- Run creation does not set `HARNESS_HITL_TIMEOUT_SECONDS`, so the backend default (180 s) stands.
- A dropped connection is dialed again after 2, 4, 8, 16 and 32 s; a sixth drop within 10 minutes ends that, and the
  stage page says "Live session lost" with Reconnect, which dials again with a fresh budget. When the Hub refuses the nonce (401,
  403), it says "Your role cannot open the live session", without Reconnect.
- After a request or a question times out, the harness denies later asks at once until a viewer attaches again
  (controller `harness/internal/tee/tee.go`). The stage page keeps an "Agent requests denied" warning with Reconnect
  until it attaches again, or until the harness offers an ask again.
- "Request approved" shows once the agent reports that the action runs (its `tool_call_update`); otherwise the toast
  says "Approval sent", "Action did not run" or "Request already closed". "Approval sent" points to the transcript only
  where the server keeps one (`agentRunTranscript`).
- The page never answers an `elicitation/create` or a request without `allow_once`. While the harness holds a question,
  the stage page says the agent asked a question that the page cannot answer, and that the run fails if nobody answers
  it in time.
- Checked on a real Hub with the controller and a scripted model: two tabs, approve, an answer from the other tab,
  reload replay, the timeout, fast denial, Reconnect and a lost session. On a run of two applications: both
  applications' requests answered from one stage page, in each of two gated stages; the link from the plan run page
  and from the other stage's page; and a held question (`HARNESS_HITL_ASK=on`).

Durable approvals (a stage that waits, Approve and Reject later from the Migration tab or the inventory) stay behind
`stageApproval`. The proposed contract is a gate after the stage, in the AgentWorkflowRun controller:

- A stage with `execution.mode: approve` runs its actions without asking. When its AgentRun succeeds, the controller
  does not start the next stage: it sets `status.stages[].awaitingDecision.since` and keeps the stage's `phase` and the
  workflow run Running. The UI reads a stage with a terminal `phase` as decided, whatever `awaitingDecision` says
  (`client/src/app/agentic/adapters/plan-runs.ts`).
- `stageDecision` on that workflow run decides (section 5). Approve sets the stage Succeeded with `approvedAt` and
  starts the next stage, or completes the run after the last one; reject sets the stage and the run Failed.
- Each application's workflow run waits and is decided on its own. The plan run page posts one decision to every
  workflow run of the batch that waits on the stage (`approveStageRun` in
  `client/src/app/api/rest/agentic/plan-runs.ts`); the Migration tab posts one, to its application's latest workflow
  run that waits (`resolveApplicationMigrationRequest` in `client/src/app/api/rest/agentic/application-migrations.ts`).
- The gate replaces the per-action asks for such a stage. If `approve` also kept asking before each action, a stage
  with nobody attached would have every action denied before it reached the gate. The transcript recorder's skip of
  approve mode runs (`X-Transcript-Skip-Reason: approve mode`) then has no reason to stay; the UI reads either.
- The mock keeps one stage state per plan run: a stage waits on the run's first application only, the other
  applications' workflow runs read it Succeeded and hold in lock-step, and a decision on the waiting workflow run moves
  them all. A decision on another workflow run of the batch answers 409, as the stage never waited there. The mock also
  keeps the waiting stage's AgentRun Running with its pod (logs `live`), where under the gate it has Succeeded and its
  logs are saved; the UI takes the stage's status from the workflow run.

Why the gate and not a permission request parked durably: the copy the UI shows with `stageApproval` on is "Require
approval after this stage", "The run pauses after this stage until someone approves it" and "Required after this
stage"; the route and the field name a workflow run's stage, not an action; and a permission request lives in the
run's pod and its ACP session, which a decision taken hours later from the inventory cannot answer unless the pod and
the session are kept alive. A parked request would change the route, the field, the `agentic.plan.requireApproval*`
copy and the `liveApprovals` rule in `client/src/app/agentic/capabilities.ts`.

### B. Runs need inputs the UI does not collect

Outcome:

- **Model.** The Model comes from the stage Agent (`spec.gateways[0]`). The adapters can set a run's `spec.gateway`,
  but neither the run dialog nor the Test agent dialog offers a Model choice. A stage Agent with no gateway, or with
  several (the controller fails the stage with `InvalidGateway` unless the run picks one), blocks the start
  (`StartRefusedError`, kind `noModel` or `severalModels`, before any write) and is held in the run dialog and flagged
  on the plan page; a test run of an Agent with no gateway starts only with a default model (`defaultModel`). The
  Agent form edits `spec.gateways[0]` and keeps any further gateways, so removing them is an edit of the Agent resource.
  The three Agents the controller ships have no gateway (section 2, "Test runs of the shipped Agents").
- **Parameters.** No dialog collects run parameters (`spec.params`). The controller fails a stage whose Agent has a
  parameter that is `required`, has no (or an empty) `default` and is not set by the run (`InvalidParams`), so such a
  stage Agent blocks the start like a missing Model (`StartRefusedError`, kind `missingParameter`), is held in the run
  dialog and is flagged on the plan page. The fix in the UI is a default value on the Agent (a default clears
  `required`). Collecting values needs typed inputs per stage Agent in the run dialog.
- **Target branch** is required and sent as env `TARGET_BRANCH`, by plan runs and test runs alike: the harness does
  not start without it, and pushes the agent's commits to it, so a test run pushes too. The push needs a Source Control
  credential with write access on the application: the harness takes the identity linked to the application with the
  role `source`, else the default identity of kind `source`, and checks it can push before the agent starts. The
  composed preflight blocks an application with neither (`hasSourceCredential`, kind `noCredential`); whether the
  credential can push is not checked by the UI. The run dialog and the Test agent dialog propose a fresh
  `konveyor/migration-<unix seconds>`, refuse a name go-git refuses for `refs/heads/<branch>` (the harness checks the
  branch out with go-git: a space, `..`, `//`, `@{`, any of `~ ^ : ? * [ \`, a leading `-` and so on;
  `invalidTargetBranchReason`) or the application's source branch when it is known, and ask for a branch that is not
  the repository's default or source branch. The run dialog sends one branch for every application, so it holds Run
  when two applications that run share a repository URL (a monorepo's applications differ by `repository.path`): each
  run pushes to that branch without fetching, so one push fails or stacks on the other's work. Nothing stops a branch equal to the repository's default branch when the
  application names no branch (section 10).
- **Application** is label `konveyor.io/application` and env `APP_ID`; the Hub adds `HUB_BASE_URL` and the token.
- **Agent image** on create is the image of the operator's own Agents (`toDefaultAgentImage`), else
  `DEFAULT_AGENT_IMAGE`, and kept on edit; a Model's `contextWindow` is
  `DEFAULT_CONTEXT_WINDOW` on create and kept on edit.

### C. Names are immutable

Outcome: names are read-only on edit for every kind. The name is set at create from the display name
(`toNewResourceName`, `client/src/app/agentic/resource-names.ts`), with the display name in the
`konveyor.io/display-name` annotation; a SkillCard renames through `spec.displayName`. A rename of an Agent, Model,
Skill collection or plan waits on the proposed `spec.displayName` (`entityDescriptions`).

### D. One workflow run per application

Outcome: a plan run is a batch of AgentWorkflowRuns, one per application, sharing label `konveyor.io/planrun`; its id
is the label value. A run created outside the UI (no label) shows as a plan run of its own application, with the
run's name as its id. The Hub filters runs by neither label, so the client groups them.

### E. Deleting a plan with runs

Outcome: a plan that has runs cannot be deleted from the UI. Delete is held while it has runs, and no page deletes a
run that started (a plan run that never started can be deleted from its page, section 6). This matches the rest of the UI, where an object something else uses cannot be deleted. The UI does not
cascade: that would be several writes with no transaction, and it would delete run history.

Backend question: a Hub cascade (ownerReferences from AgentWorkflowRun to AgentWorkflow) or a run delete action would
let the UI drop the runs check.

## 7. RBAC

The UI checks scopes, never role names (`useHasSomeScopes`: a constant passes on any one of its scopes). The Hub
checks `<resource>:<http method>` through `Required(resource)` in `internal/api/auth.go`; the agentic groups are in
`AgenticHandler.AddRoutes` (`internal/api/agentic.go`). Roles are from `internal/auth/seed/roles.yaml`; admin holds
`*:*`.

| User action                                                                                                                   | Constant (`client/src/app/scopes.ts` unless noted)                                         | Hub scopes                                                                                   | Seed roles                                     |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| See the agentic navigation and reach its routes (`layout/SidebarApp/SidebarApp.tsx`, `Routes.tsx`)                            | `agenticConfigurationReadScopes`                                                           | `agentic.workflows:get`, `agentic.agents:get`, `agentic.skills:get`                          | all four                                       |
| See migration status: the inventory's Migration column, filters and alerts, and an application's Migration and Plan runs tabs | `agenticWorkflowRunsReadScopes`                                                            | `agentic.workflowruns:get`                                                                   | all four                                       |
| Reach Models and Providers (Administration)                                                                                   | `adminViewScopes` (`client/src/app/auth/roles-to-scopes.ts`)                               | any of `settings`, `identities`, `questionnaires` post, put or delete, `proxies` post or put | admin                                          |
| See "View models" on a plan                                                                                                   | `agenticGatewaysReadScopes` and `adminViewScopes`                                          | `agentic.gateways:get`                                                                       | admin (the others hold the get, not the route) |
| Create, edit, delete an Agent or Model; set the default model; manage providers                                               | `agenticAgentsWriteScopes`, `agenticGatewaysWriteScopes`                                   | `agentic.agents:post/put/delete`, `agentic.gateways:post/put/delete`                         | admin                                          |
| Edit a skill's Agents, or a collection's Agents (stored on each Agent)                                                        | `agenticAgentsWriteScopes`                                                                 | `agentic.agents:put`                                                                         | admin                                          |
| Create, edit, delete a skill                                                                                                  | `agenticSkillsWriteScopes`                                                                 | `agentic.skills:post/put/delete`                                                             | admin, architect                               |
| Create, edit, delete a skill collection; edit a skill's collections                                                           | `agenticSkillCollectionsWriteScopes`                                                       | `agentic.skillcollections:post/put/delete`                                                   | admin, architect                               |
| Create, edit, delete a migration plan                                                                                         | `agenticWorkflowsWriteScopes`                                                              | `agentic.workflows:post/put/delete`                                                          | admin, architect                               |
| Start an agent test run                                                                                                       | `agenticAgentRunsCreateScopes`                                                             | `agentic.agentruns:post`                                                                     | admin, architect, migrator                     |
| Start a plan run (inventory, Migration tab, plans and run pages)                                                              | `agenticWorkflowRunsCreateScopes` (in the inventory, with `agenticWorkflowRunsReadScopes`) | `agentic.workflowruns:post`                                                                  | admin, architect, migrator                     |
| Delete a plan run that never started (plan run page)                                                                          | `agenticWorkflowRunsDeleteScopes`                                                          | `agentic.workflowruns:delete`                                                                | admin, architect, migrator                     |
| Approve or reject a stage (run pages, Migration tab)                                                                          | `agenticWorkflowRunsCreateScopes`                                                          | `agentic.workflowruns:post` (proposed `stageDecision`)                                       | admin, architect, migrator                     |
| Approve in the live session (ACP permission request)                                                                          | `agenticAcpScopes` (the stage run page)                                                    | `agentic.agentruns.acp:post` (hub `AgentRunConnectNonce`)                                    | admin, architect, migrator                     |
| See target profile plans on an archetype                                                                                      | `agenticWorkflowsReadScopes`                                                               | `agentic.workflows:get`                                                                      | all four                                       |
| Assign a plan to a target profile                                                                                             | `archetypesWriteScopes` and `agenticWorkflowsReadScopes`                                   | `archetypes:put` (proposed `targetProfileWorkflow`)                                          | admin, architect                               |
| Manage archetype, target profile or application skills                                                                        | `agenticSkillsWriteScopes` (`useCanManageSkills`)                                          | `agentic.skills:put`; the proposed routes need `archetypes:put` or `applications:put`        | admin, architect                               |

- `agenticGatewaysReadScopes` and `agenticGatewaysWriteScopes` match the Hub: gateways are their own group
  (`Required("agentic.gateways")`), and architect, migrator and project-manager hold `get` only. Providers and the
  default model have no Hub resource of their own; the UI reuses `agentic.gateways`. If the Hub registers
  `Required("agentic.providers")`, change the Providers page's constant (`agenticGatewaysWriteScopes`, used by
  `client/src/app/pages/administration/providers/providers.tsx`) and the role map in
  `client/src/app/auth/roles-to-scopes.ts` together with the `roles.yaml` lines.
- Defined but unused: `agenticSteerScopes` (steer waits on hub#1116), `agenticAgentRunsDeleteScopes` and
  `agenticWorkflowRunsDeleteScopes`. Live approval needs `agenticAcpScopes`, which the same three roles hold; a role
  the Hub refuses the nonce sees "Your role cannot open the live session".
- Scopes the proposed routes would need (unverified: inferred from the group each path lands in, since no Hub serves
  them):
  - `archetypeSkills`, `targetProfileSkills`, `targetProfileWorkflow`: `archetypes:put`
    (`ArchetypeHandler.AddRoutes`); `applicationSkills`: `applications:put`. The UI gates skill attachments on
    `agentic.skills:*`, a different scope the same roles hold today.
  - `defaultGateway`: `settings:put`, admin only; the UI gates Set as default on `agenticGatewaysWriteScopes`, also
    admin only.
  - `skillWorkflows`, `skillCardAttachments`: `agentic.skills:get/put`. `stageDecision`: `agentic.workflowruns:post`.
    `agentRunLogs`, `agentRunTranscript`: `agentic.agentruns:get`.
  - A new resource (`providers`, `skillattachments`, `migrationpaths`, `applicationmigrations`) is registered with
    `Required(...)`. Admin gets it through `*`; every other role needs a line in `roles.yaml`, or it gets a 403 on
    reads the UI shows to all four roles.
- Mismatch: `workflowSkillsResolve` only reads, but as a POST in the `agentic.workflows` group it needs
  `agentic.workflows:post`, which migrator and project-manager lack, while plan details (every role) and the run
  dialog (migrator) call it. Make it a GET, or give it a resource whose `post` every reader holds.
- By design: the architect holds `agentic.gateways:get` but cannot open Models (no `adminViewScopes`). The live ACP
  socket (hub `AgentRunConnect`, a GET) has no `Required`; the nonce is the check.
- The development masquerade presets (`client/src/app/auth/masquerade/masquerade.ts`) match the seed for every
  `agentic.*`, `archetypes`, `applications` and `settings` scope. Outside the agentic UI they add
  `applications.tags:*` and `kai:*`, and leave out `users`, `tokens`, `roles` and `scopes`.

## 8. Entity and field mapping

The adapters are pure mappers in `client/src/app/agentic/adapters/` (CRD types in
`client/src/app/api/agentic/contract.ts`, proposed fields in `client/src/app/api/agentic/proposed.ts`); the REST
layer in `client/src/app/api/rest/agentic/` reads, joins and writes through them.

General rules:

- **Ids.** `id` is `metadata.name` (`toEntityId`). A create picks it: `toCreateMetadata(displayName)` writes
  `toNewResourceName(displayName)` (RFC 1123, at most 63 characters) and the annotation `konveyor.io/display-name`
  on Agents, Gateways, SkillCollections and AgentWorkflows. SkillCards and Providers keep the name in
  `spec.displayName`. The UI names runs (`newPlanRunToken`, `newTestRunName`).
- **Display names.** `toDisplayName`: proposed `spec.displayName`, else the annotation, else `metadata.name`.
- **Renames.** Without `entityDescriptions`, an update whose name differs is refused before any request
  (`assertNotRenamed(current, requestedName)` throws `RenameNotSupportedError`). Skills and Providers rename through
  `spec.displayName`.
- **Refs.** CRDs reference each other by bare `metadata.name` (`{ ref }`, `agentRef`, `workflowRef`,
  `skillCardRef`, `spec.gateway`). `toEntityRef(ref, names)` takes the name from a `NameIndex`; a join that fails
  (`joinedList`) leaves the id as the name. A run's application is label `konveyor.io/application`, else env `APP_ID`
  (`toRunApplication`), named from the Hub applications, else `#id`.
- **Times.** `createTime` is `metadata.creationTimestamp`; `updateTime` is the latest
  `metadata.managedFields[].time` that is not a status write (`toUpdateTime`; Agents, Skills, plans).
- **PUT replaces `spec`.** Each update GETs the resource, then the writer (`toAgentSpec`, `toGatewaySpec`,
  `toSkillCardSpec`, `toSkillCollectionSpec`, `toWorkflowSpec`) spreads the current spec as `base`, so fields the
  domain does not model, including ones a newer controller adds, are written back unchanged. Body:
  `{ metadata: { name }, spec }`.
- **Operator-managed.** `MANAGED_BY_LABEL` with `OPERATOR_DEFAULTS_MANAGER` (`isOperatorManaged`) sets
  `operatorManaged` on Agents, Skills, Skill collections and plans. It is not `konveyor.io/managed=true`
  (`MANAGED_LABEL`), which the Hub stamps when it creates an Agent or an AgentWorkflow, and on no other kind.
- **Proposed fields.** The REST layer passes `proposedFields()` (`descriptions` from `entityDescriptions`,
  `agentCapabilities`, `credentials` from `modelCredentials`) and `executionFields()` (adds `exclusions` from
  `skillExclusions`, `targetProfiles` from `targetProfilePlans`).
- **Round trip.** `client/src/app/agentic/adapters/real-samples.test.ts` takes every controller default and sample in
  `client/src/app/agentic/adapters/__fixtures__/agentic-controller-369070c6/` through domain, request and writer over
  its own spec, and expects the spec back unchanged. The 17 files are still byte for byte the controller's
  `config/defaults/` and `config/samples/` at `cdded34c`; refresh the folder (and its name) when the controller
  changes them.

### Model and Gateway (`/hub/agentic/gateways`)

| Domain (`ModelProjection`)     | Wire                                                            | Notes                                                                                                                                                                                                                                                                                                                   |
| ------------------------------ | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `name`                   | `metadata.name`, `toDisplayName`                                |                                                                                                                                                                                                                                                                                                                         |
| `description`                  | proposed `spec.description` (`entityDescriptions`)              | `undefined`                                                                                                                                                                                                                                                                                                             |
| `provider`                     | `spec.provider`                                                 | with `providers`, a `ProviderResource` name (`toProvider`); else the runtime id as id and name                                                                                                                                                                                                                          |
| `model`                        | `spec.model.name`                                               |                                                                                                                                                                                                                                                                                                                         |
| (none)                         | `spec.model.contextWindow`                                      | create: `DEFAULT_CONTEXT_WINDOW`; edit keeps it and `tier`                                                                                                                                                                                                                                                              |
| `endpoint`                     | `spec.endpoint`                                                 | required: a request without one keeps `base`'s, or with `providers` takes the Provider's; `toGatewaySpec` throws when there is none                                                                                                                                                                                     |
| `credential`                   | proposed `spec.identity`, written `{ id }` (`modelCredentials`) | create needs `modelCredentials` and sends no `credentialRef`; edit keeps `spec.credentialRef`                                                                                                                                                                                                                           |
| `verificationStatus`           | `status.conditions` `Ready`                                     | `toVerificationStatus`: none, `Unknown`, reason `Verifying` or an `observedGeneration` behind `metadata.generation` is `pending`; `True` is `verified`, or `notVerified` for reason `VerificationSkipped` (a provider the controller does not probe: shown as Not verified, still usable by Agents); else `unreachable` |
| `lastVerified`, `statusReason` | `Ready` `lastTransitionTime`, `message`                         | no `lastVerified` while pending                                                                                                                                                                                                                                                                                         |
| `isOrganizationDefault`        | proposed Hub setting `defaultGateway` (`defaultModel`)          | a JSON string Gateway name; `setDefaultModel` PUTs it                                                                                                                                                                                                                                                                   |

### Provider (proposed `ProviderResource`, `providers`)

| Domain (`Provider`)                                  | Wire                                                          | Notes                                    |
| ---------------------------------------------------- | ------------------------------------------------------------- | ---------------------------------------- |
| `id`                                                 | `metadata.name`                                               | create: `toNewResourceName(name)`        |
| `name`, `description`                                | `spec.displayName` (else `metadata.name`), `spec.description` |                                          |
| `providerType`                                       | `spec.type`                                                   | unknown reads as `other`                 |
| `endpoint`, `credential`                             | `spec.endpoint`, `spec.identity`                              |                                          |
| `verificationStatus`, `lastVerified`, `statusReason` | `status.conditions` `Ready`                                   | as on Gateway                            |
| available models                                     | route `providerModels`                                        | `ProviderModel[]` (`getAvailableModels`) |

`toProviderSpec` writes the whole spec (no `base`).

### Agent (`/hub/agentic/agents?filter=managed:true`)

| Domain (`Agent`)                              | Wire                                                   | Notes                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `name`                                  | `metadata.name`, `toDisplayName`                       |                                                                                                                                                                                                                                                                                                                                                                                 |
| `description`                                 | proposed `spec.description` (`entityDescriptions`)     | `""`                                                                                                                                                                                                                                                                                                                                                                            |
| `model`                                       | `spec.gateways[0].ref`                                 | `{ id: "", name: "" }` when none; the writer replaces the first and keeps the rest                                                                                                                                                                                                                                                                                              |
| `skills`, `skillCollections`                  | `spec.skillCards[].ref`, `spec.skillCollections[].ref` |                                                                                                                                                                                                                                                                                                                                                                                 |
| `prompt`                                      | `spec.prompt`                                          | `""`                                                                                                                                                                                                                                                                                                                                                                            |
| `capabilities`                                | proposed `spec.capabilities` (`agentCapabilities`)     | `[]`                                                                                                                                                                                                                                                                                                                                                                            |
| `parameters[]`                                | `spec.params[]`                                        | `type` defaults to `string`; `defaultValue` is `default`; `required` kept from the current param, cleared when a default is set (a CEL rule; `toCrdParam`). The form checks what the controller enforces: names match `^[a-zA-Z_][a-zA-Z0-9_]*$`, and every `$(agent.<name>)` in the prompt names a declared parameter (an undeclared one fails every run with `InvalidParams`) |
| (none)                                        | `spec.image`                                           | create: the operator Agents' image (`toDefaultAgentImage`), else `DEFAULT_AGENT_IMAGE`; edit keeps it                                                                                                                                                                                                                                                                           |
| (none)                                        | `spec.gitConfig`, `spec.execution`                     | kept from `base`                                                                                                                                                                                                                                                                                                                                                                |
| `readiness`                                   | `status.conditions` `Ready` (`toReadiness`)            | absent until set for the current generation; the agent page and the Test agent dialog show the message, the Agents list a marker with it                                                                                                                                                                                                                                        |
| `operatorManaged`, `createTime`, `updateTime` | general rules                                          |                                                                                                                                                                                                                                                                                                                                                                                 |

A Model's usage and its Delete check read `AgentModelUse` (`toAgentModelUse`, `getAgentModelUses`) from the unfiltered
list (`/hub/agentic/agents`): every `spec.gateways[].ref` as `modelIds`, and `isListed` from the `konveyor.io/managed`
label (an Agent the list leaves out is named, not linked).

### Agent test run (`/hub/agentic/agentruns`)

Test runs are the AgentRuns without label `konveyor.io/agentworkflowrun` (`isAgentTestRun`), filtered by
`spec.agentRef` on the client. Read: `toAgentTestRun`; create: `toAgentRunCreate`.

| Domain (`AgentTestRun`, request)            | Wire                                                                   | Notes                                                                                                                                                  |
| ------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                                        | `metadata.name`                                                        | `newTestRunName`: `{agent cut to 40}-test-{time base 36}{2 random}`                                                                                    |
| `name`                                      | proposed `status.displayName` (`entityDescriptions`)                   | else the id                                                                                                                                            |
| `agent`                                     | `spec.agentRef`                                                        |                                                                                                                                                        |
| `application` (`applicationId`)             | label `konveyor.io/application`, env `APP_ID`                          | both written; left out on read when neither                                                                                                            |
| `task`                                      | `spec.instructions`                                                    | `""`                                                                                                                                                   |
| `phase`, `startedAt`                        | `status.phase`, `status.startTime`                                     | `Pending` when absent; no start until the run starts (a run that fails validation before its pod has none)                                             |
| `createdAt`                                 | `metadata.creationTimestamp`                                           | sorts a run that never started; never shown as a start                                                                                                 |
| `addedSkills`                               | proposed `spec.skillCards[].ref` (`agentTestRunAddedSkills`)           | written only while on                                                                                                                                  |
| request `modelId`, `targetBranch`, `params` | `spec.gateway`, env `TARGET_BRANCH`, `spec.params[]` `{ name, value }` | each left out when empty; the dialog sends the Agent's own Model                                                                                       |
| `targetBranch`                              | env `TARGET_BRANCH`                                                    | left out on read when absent                                                                                                                           |
| `failureReason`                             | `runFailureReason`: harness `stopReason`, else the condition message   | only for a failed run that says why                                                                                                                    |
| `waitingReason`                             | `waitingReason`: the condition message until the run starts            | `AgentNotReady`, `GatewayNotFound`, `SandboxCreationFailed`, `PodNotRunning` (the sandbox pod cannot be scheduled, or a container waits for its image) |
| `verification`                              | `runVerification`, as on `StageAgentRun`                               | the test run page's Verification fact, once the run ended                                                                                              |

### Skill and SkillCard (`/hub/agentic/skills`)

| Domain (`Skill`)                    | Wire                                                              | Notes                                                                                                                                                             |
| ----------------------------------- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                | `metadata.name`                                                   | create: the inline SKILL.md frontmatter `name` when it matches `RESOURCE_NAME_PATTERN`, else `toNewResourceName(name)` (`newSkillCardName`)                       |
| `name`, `description`               | `spec.displayName` (else `metadata.name`), `spec.description`     | renamable                                                                                                                                                         |
| `sourceType`                        | which of `spec.inline`, `spec.source`, `spec.image` is set        | `inline`, `git`, `oci`; none reads `inline`; the writer sets exactly one                                                                                          |
| `content`                           | `spec.inline`                                                     | a write adds SKILL.md frontmatter to content without it (`withSkillFrontmatter`): the card name, the description (else `name`)                                    |
| `repoUrl`, `repoBranch`, `repoPath` | `spec.source`, `spec.ref`, `spec.subPath`                         | an empty branch writes no `ref` (the default branch); `""`, `"/"` and edge slashes mean no `subPath`                                                              |
| `imageRef`, `repoPath`              | `spec.image`, `spec.subPath`                                      | `repoPath` is the skill's directory in the image, as for a repository                                                                                             |
| `loadPolicy`                        | `spec.type`                                                       | absent reads `skill`; written only when it changes                                                                                                                |
| `readiness`                         | `status.conditions` `Ready`, else for an image `Resolvable` False | absent until set for the current generation; `Resolvable` Unknown is ready; the Skills list marks a skill not ready, with the message                             |
| `generatedBy`                       | label `konveyor.io/skillcollection`                               | a card the controller generates from a collection's `spec.image`: each enumeration rewrites it and the collection's delete deletes it, so Edit and Delete are off |
| `associations` (scope `agent`)      | reverse of `Agent.spec.skillCards`                                | one Agent PUT per changed Agent, not atomic                                                                                                                       |
| `associations` (Hub scopes)         | proposed skill attachments (`hubScopeSkills`)                     | `undefined` when a source could not be read                                                                                                                       |
| (none)                              | `spec.tags`, `spec.version`                                       | kept from `base`                                                                                                                                                  |

The delete checks of skills and skill collections, and the edit warnings of both, read `AgentSkillUse`
(`toAgentSkillUse`, `getAgentSkillUses`) from the unfiltered list (`/hub/agentic/agents`): every
`spec.skillCards[].ref` and `spec.skillCollections[].ref`, and `isListed` from the `konveyor.io/managed` label. An
Agent applied with kubectl or GitOps that names a skill or collection blocks its delete, by name, and an edit warning
counts it. A skill's `agent` associations, its Usage tab and the attach fields stay on the Agents list.

The proposed attachment routes (section 5): `skillAttachments` feeds `Skill.associations`; a skill form save PUTs
`skillCardAttachments`; `updateArchetypeSkills`, `updateTargetProfileSkills` and `updateApplicationSkills` PUT the
three Hub-side sets. With `hubScopeSkills` off, a Hub-scope association is refused before any write.

### Skill collection (`/hub/agentic/skillcollections`)

| Domain (`SkillCollection`) | Wire                                                                                       | Notes                                                                                                                                                                                                                |
| -------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`, `name`               | `metadata.name`, `toDisplayName`                                                           |                                                                                                                                                                                                                      |
| `description`              | proposed `spec.description` (`entityDescriptions`)                                         | `""`                                                                                                                                                                                                                 |
| `skills`                   | `spec.skills[].skillCardRef` plus `status.resolvedSkills`, deduplicated                    | writer: entries keep position and `name`; `image` and `source` entries are always kept; new cards are appended as `{ name, skillCardRef }` (`unusedEntryName`); at least one entry                                   |
| `sourceEntries`            | `spec.skills[]` entries with `image` or `source`: `name`, `oci` or `git`, the image or URL | read-only members with no SkillCard (the controller makes none for them); kept on every write, and they count as the entry the CRD needs                                                                             |
| `readiness`                | `status.conditions` `Ready`                                                                | absent until set for the current generation; the page shows the controller's message (`SkillsNotReady`, `EnumerationFailed`), the collections list a marker with it                                                  |
| `image`                    | `spec.image`                                                                               | an enumerated collection: its `skills` are `status.resolvedSkills`; Edit is off and `toSkillCollectionSpec` throws. Its delete is blocked while an Agent names one of those skills, because they are deleted with it |
| `operatorManaged`          | general rules                                                                              |                                                                                                                                                                                                                      |

From the other side: `updateSkillCollectionMemberships` (one collection PUT each) and `updateSkillCollectionAgents`
(`Agent.spec.skillCollections`, one Agent PUT each). Every change is checked before the first write; not atomic, last
write wins.

### Plan and AgentWorkflow (`/hub/agentic/workflows?filter=managed:true`)

| Domain (`MigrationPlan`, `PlanStage`)         | Wire                                                                | Notes                                                                                                                   |
| --------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `id`, `name`                                  | `metadata.name`, `toDisplayName`                                    |                                                                                                                         |
| `description`                                 | proposed `spec.description` (`entityDescriptions`)                  | `""`; `spec.guide` is agent guidance, never shown                                                                       |
| `stages[]`, `PlanStage.order`                 | `spec.stages[]`, index + 1                                          |                                                                                                                         |
| `PlanStage.id`                                | stage `name`                                                        | a new stage: `toResourceName(name, 60)`, made unique with `-2`, `-3`                                                    |
| `PlanStage.name`                              | proposed stage `displayName` (`entityDescriptions`)                 | else the stage `name`, read-only on a saved stage (the list key)                                                        |
| `PlanStage.agent`, `instructions`             | stage `agentRef`, `instructions`                                    |                                                                                                                         |
| `PlanStage.requiresApproval`                  | stage `execution.mode === "approve"`                                | off clears `approve` and keeps another mode                                                                             |
| `excludedSkills`                              | proposed stage `skills.exclude[].ref` (`skillExclusions`)           | read as the union, written on every stage                                                                               |
| `migrationPaths`, `applicationImpact`         | proposed route `migrationPaths` (`targetProfilePlans`)              | `undefined` when off; assign through `targetProfileWorkflow`                                                            |
| `runCount`                                    | workflow runs with this `spec.workflowRef`, one per `toPlanRunId`   | plans list only (`runCounts`)                                                                                           |
| `readiness`                                   | `status.conditions` `Ready` (`toPlanReadiness`)                     | absent until set; the `ready` configuration check                                                                       |
| `runBlocker`                                  | the stage Agents (`toPlanRunBlocker`), else `readiness`             | the first stage Agent with no gateway or several, or a required parameter without a default; the `stageAgentRuns` check |
| `operatorManaged`, `createTime`, `updateTime` | general rules                                                       |                                                                                                                         |
| (none)                                        | `spec.guide`, `spec.params`, stage `execution` limits and `askUser` | kept from `base`                                                                                                        |

### Plan run and AgentWorkflowRuns (`/hub/agentic/workflowruns`)

One AgentWorkflowRun per application; a plan run is the batch sharing label `konveyor.io/planrun` (`PLAN_RUN_LABEL`,
`toPlanRunBatches`); a run without it is a batch of its own. The client groups and filters (`readBatch`; an unknown
batch is `planRunNotFound`, 404). Read: `toPlanRun`.

| Domain (`PlanRun`)         | Wire                                                                                                 | Notes                                                                                                                                                                                                                                                                                                                  |
| -------------------------- | ---------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                       | label `konveyor.io/planrun`, else `metadata.name`                                                    | `toPlanRunId`                                                                                                                                                                                                                                                                                                          |
| `name`                     | proposed `status.displayName` (`entityDescriptions`)                                                 | else the id                                                                                                                                                                                                                                                                                                            |
| `planId`, `planName`       | `spec.workflowRef`                                                                                   |                                                                                                                                                                                                                                                                                                                        |
| `applications`             | each run's label `konveyor.io/application`, else env `APP_ID`                                        | deduplicated                                                                                                                                                                                                                                                                                                           |
| `status`                   | `aggregateStatus` of the runs' `status.phase`                                                        | `AwaitingApproval` only with `stageApproval`                                                                                                                                                                                                                                                                           |
| `targetBranch`             | env `TARGET_BRANCH`                                                                                  | `""`                                                                                                                                                                                                                                                                                                                   |
| `startedAt`, `completedAt` | earliest `status.startTime` (else `creationTimestamp`), latest `status.completionTime` once terminal |                                                                                                                                                                                                                                                                                                                        |
| `waitingReason`            | the first run's `waitingReason` (Ready False `WorkflowNotReady`)                                     | Pending with no `startTime`                                                                                                                                                                                                                                                                                            |
| `notStarted`               | no run of the batch has a `status.startTime`, and the batch has not ended                            | the plan run page offers Delete (`deletePlanRun`)                                                                                                                                                                                                                                                                      |
| `heldReason`               | the first started run's `heldReason` (`client/src/app/agentic/run-outcome.ts`)                       | not ended: the Ready message other than progress, such as `WorkflowNotReady` (the controller holds a started run whose plan is not Ready) or `AgentRunCreationFailed`; "On hold: ..." on the run page, the stage page (while its application is at the stage), the plan runs list, the Migration tab and the inventory |
| `failureReason`            | the first failed run's `workflowRunFailureReason`                                                    | Failed only, never for `StageFailed`: `WorkflowNotFound` (plan deleted), `AgentRunDeleted`, `InvalidParams`; the failure alert shows it, without the repository advice, when no stage gives a reason                                                                                                                   |
| `stageRuns`                | `status.stages[]` of the first run reporting them                                                    | else the workflow's `spec.stages`                                                                                                                                                                                                                                                                                      |
| `skills`                   | proposed `status.skills` (`runSkills`)                                                               | the first run's stage groups plus every run's `everyStage`                                                                                                                                                                                                                                                             |
| `excludedSkills`           | proposed `spec.skills.exclude[].ref` (`skillExclusions`)                                             | named from the snapshot                                                                                                                                                                                                                                                                                                |
| `targetProfiles`           | proposed `spec.targetProfile`, `spec.archetype` (`targetProfilePlans`)                               | `null` is no profile                                                                                                                                                                                                                                                                                                   |

Start (`startApplicationMigrations`): `toPlanRunGroups` picks each application's plan, then `toWorkflowRunCreate`
writes one run per application (name, labels and env as in section 2; optional `spec.gateway` and `spec.params`;
proposed fields only while on). Approve (`approveStageRun`): `stageDecision` for each run of the batch whose stage
awaits one (`stageApproval`). The Migration tab's decision (`resolveApplicationMigrationRequest`) posts `stageDecision`
to that application's own latest run only, and its copy says it applies to this application; the tab reads the plan
run as that application lives it (`planRunForApplication`: its own run status, its part of each stage, its own
reasons).

### Stage run and its AgentRun (`StageRun`, `StageAgentRun`)

| Domain                                                        | Wire                                                                      | Notes                                                                                                                                                                         |
| ------------------------------------------------------------- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `StageRun.stageId`, `name`                                    | stage `name`; proposed stage `displayName`                                | name else `stageId`                                                                                                                                                           |
| `StageRun.agent`, `instructions`, `requiresApproval`, `order` | snapshot `agentRef`, `instructions`, `execution.mode`, index + 1          |                                                                                                                                                                               |
| `StageRun.status`                                             | `aggregateStatus` of the stage `phase` in each run                        | `AwaitingApproval` from proposed `awaitingDecision` (`stageApproval` only); a part still Running in a run that ended (its plan deleted mid-stage) reads the run's end         |
| `StageRun.awaitingSince`, `approvedAt`                        | proposed `awaitingDecision.since`, `approvedAt` (`stageApproval`)         | earliest `since`                                                                                                                                                              |
| `StageRun.startedAt`, `completedAt`                           | proposed stage `startTime`, `completionTime`                              | else the stage AgentRuns' (`withStageAgentRuns`), the end once every application that ran the stage has one                                                                   |
| `StageRun.applicationStatuses`                                | each run's stage `phase`, the run's own end (`status.phase` terminal)     | one per application, in run order: its own part of the stage; a part still Pending in an ended run did not run it (reads Not run, counts in no duration or context reading)   |
| `StageRun.starting`                                           | a stage `phase` Pending with an `agentRunName`, in a run not ended        | the controller has created the AgentRun, which waits for its sandbox or its Agent: the stage page says the stage is starting, and the run is at that stage                    |
| `StageRun.output`                                             | not on the wire                                                           | the first failed `StageAgentRun.failureReason`                                                                                                                                |
| `StageRun.commits`                                            | proposed stage `commits[]` (`runResults`)                                 | each with its application when several                                                                                                                                        |
| `StageAgentRun.name`                                          | `status.stages[].agentRunName`                                            | one GET each (`getPlanRunAgentRuns`); a 404 is left out                                                                                                                       |
| `phase`                                                       | stage status (with `AwaitingApproval`)                                    | else AgentRun `status.phase`; the AgentRun's own end while the stage still reads Pending or Running (a run held because its plan is not Ready, or whose plan was deleted)     |
| `podName`, `containers`                                       | `status.sandboxName`; `AGENT_RUN_CONTAINERS` (`skill-loader`, `agent`)    |                                                                                                                                                                               |
| `startedAt`, `completedAt`                                    | `status.startTime`, `status.completionTime`                               |                                                                                                                                                                               |
| `failureReason`                                               | `runFailureReason` (`client/src/app/agentic/run-outcome.ts`)              | Failed only: `terminationData.stopReason`, else the explanatory condition; a benign stop reason (`cancelled`, `end_turn`), there or in the condition's JSON, gives none       |
| `waitingReason`                                               | `waitingReason` (`client/src/app/agentic/run-outcome.ts`)                 | Pending only: the `Succeeded=Unknown` message, such as `PodNotRunning` "Waiting for sandbox pod ... to run (unschedulable: ...)"; shown in the stage page's Agent run section |
| `verification`                                                | `Verified` condition; `terminationData.verification` `reason`, `commit`   | `runVerification`: none until the run ended; `passed` only for True `VerificationPassed`, an unknown reason `unknown`. Never changes the phase. The Verification fact         |
| `liveMessages`                                                | proposed `status.stages[].sessionMessages` (`agentRunTranscript`)         |                                                                                                                                                                               |
| `usage`                                                       | proposed `status.usage` when present, else `status.terminationData.usage` | `toAgentRunUsage`; `maxTurns` from `spec.execution.maxTurns`; context size and model else from the Gateway; a zero context is not a reading                                   |
| logs                                                          | route `agentRunLogs`                                                      | `getAgentRunLog`: byte offset, `X-Log-Source` (`saved` is complete), whole UTF-8 characters only                                                                              |
| transcript                                                    | route `agentRunTranscript`                                                | `getAgentRunTranscript`: NDJSON `{ t, frame }` or `{ gap }` lines; an unknown `X-Transcript-Status` reads `incomplete`; `parseRecordedTranscript`, `foldTranscript`           |
| live session                                                  | ACP WebSocket `/hub/agentic/agentruns/:name/acp`                          | `getAgenticAcpUrl`, nonce from `mintAcpNonce`; folded by the same `TranscriptFolder`                                                                                          |

### Application migration view (`ApplicationMigrationView`)

With `applicationMigrations` on, the route of that name answers `ApplicationMigrationResource[]`
(`toApplicationMigrationMap`). Off, the view is composed on the client (`toApplicationMigrations`) from every
workflow run, the migration paths (`targetProfilePlans`), the workflows, the Agents and the Hub applications.

| Domain                                               | Composed from                                                                                                                                                                                                                                                        | Notes                                        |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `configured`                                         | a migration path of the application with a `workflow`                                                                                                                                                                                                                | `true` while the paths are not read          |
| `targetProfile`, `archetype`, `plan`                 | the only path with a `workflow` (the default path)                                                                                                                                                                                                                   | absent with none or several                  |
| `migrationPaths`                                     | the application's `MigrationPathResource`s                                                                                                                                                                                                                           | `targetProfilePlans` only                    |
| `planRun`, `planRunPlan`                             | the latest run (by `status.startTime`, else `creationTimestamp`): `toPlanRunId`; `spec.workflowRef`                                                                                                                                                                  |                                              |
| `runPhase`, `currentStage`, `stages`, `intervention` | the latest run's `status.phase` and `status.stages[]`                                                                                                                                                                                                                | `AwaitingApproval` only with `stageApproval` |
| `startedAt`, `updatedAt`                             | the latest run's start; `status.completionTime`, else the start                                                                                                                                                                                                      |                                              |
| `waitingReason`, `heldReason`, `failureReason`       | the latest run's `waitingReason`, `heldReason`, `workflowRunFailureReason` (as `PlanRun`'s)                                                                                                                                                                          | composed only; proposed for the aggregate    |
| `preflight`, `preflightReason`                       | client checks in order: `notConfigured`, `inProgress` (with the latest run's `waitingReason` while it waits to start), `noRepository`, `unsupportedRepository` and `noCredential` (`applicationRunBlocker`, with `/hub/identities`), the default plan's `runBlocker` | worded by the caller                         |
| `action`, `skills`, `result`                         | the aggregate only                                                                                                                                                                                                                                                   | absent when composed                         |

## 9. Mock and test infrastructure

The development mock (MSW) answers the routes the Hub serves, in the Hub's wire format and with its semantics, so
the dev server, the jest page tests and the e2e suite run the production REST functions and adapters. App code never
imports from `client/src/mocks/`; the mock world (scenario, stage) is chosen in the mock layer, and MSW is not in
production bundles.

### Running it

| Command                                                             | What answers                                                         |
| ------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `MOCK=stub AUTH_REQUIRED=false npm run start:dev`                   | Everything from the mock; no Hub needed; every capability on         |
| `AGENTIC_ENABLED=true MOCK=stub=agentic-proposed npm run start:dev` | A real Hub, with only the proposed routes faked; every capability on |
| `MOCK=stub=agentic,agentic-proposed.pass npm run start:dev`         | The agentic API from the mock; the rest of the Hub passes through    |

Groups (`client/src/mocks/stub-new-work/index.ts`): `agentic` is the Hub's CRD routes, `agentic-proposed` the
proposed routes, `dev-support` the non-agentic Hub endpoints the mock data needs (identities, tags, tasks, settings).

**Mock world.** A scenario plus the active stage, kept in sessionStorage (`konveyor.mock.agentic.world`). In the
browser, open any page with `?mockWorld=<name>&mockStage=<n>`; `<name>` is a scenario (`initial`,
`partialConfiguration`, `configured`, `preflightBlocked`, `queued`, `running`, `actionRequired`, `failed`,
`completed`), `loading` (reads wait 10 s) or `apiError` (reads answer 503). Roles come from the masquerade presets
(development only), which match the Hub seed for the agentic scopes.

### Modules (`client/src/mocks/stub-new-work/agentic/`)

| Module                                           | Role                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `crd/hub-resource.ts`                            | One Hub collection with the Hub's semantics: list items carry `kind`, one object does not; 201 and 204; strict decoding (400); AlreadyExists and Invalid as 500; spec-only PUT; DELETE 204, also unknown or referenced; strict decoding also of workflow stage items; per-kind kept spec fields; its header lists where it still differs from the Hub |
| `crd/config-codec.ts`, `crd/execution-codec.ts`  | The mock's records as CRD resources and back, through `agentic/adapters/inverse.ts` and `execution-inverse.ts` (the mock and the jest stubs only; app code never writes through them)                                                                                                                                                                 |
| `crd/handlers.ts`                                | `agenticHandlers({ hub, proposed })`: the two groups, proposed first                                                                                                                                                                                                                                                                                  |
| `proposed-handlers.ts`                           | Every route of `PROPOSED_AGENTIC_PATHS`                                                                                                                                                                                                                                                                                                               |
| `catalog.ts`, `execution.ts`, `observability.ts` | Configuration plane; plans, runs and stage progress; logs and transcripts                                                                                                                                                                                                                                                                             |
| `db.ts`, `fixtures.ts`, `portfolio.ts`           | The records, their seed, the 13 portfolio applications                                                                                                                                                                                                                                                                                                |
| `skill-resolution.ts`                            | The proposed per-stage skill resolution                                                                                                                                                                                                                                                                                                               |
| `mock-world.ts`                                  | The world in sessionStorage and the `?mockWorld` query                                                                                                                                                                                                                                                                                                |

### Tests

- **Jest page tests** stub the agentic API through `client/src/app/test-config/agentic-stubs/` (`stubAgentic`,
  `stubAgenticError`, `stubAgenticPending`, `recordAgenticWrites`; `fixture-graph.ts`, `hub-handlers.ts`). New page
  tests should assert Hub-level writes in REST tests rather than grow `config-writes.ts`. Capabilities:
  `withCapabilities()` (section 4).
- **REST tests** (`client/src/app/api/rest/agentic/*.test.ts`) run against Hub fixtures
  (`client/src/app/api/rest/agentic/__fixtures__/hub-server.ts`); the adapter tests include the controller round
  trip (section 8).
- **e2e** (`e2e/`, Playwright against the mock): `npm run test:e2e:mock`, typecheck `npm run test:e2e:mock:typecheck`.
  Folders `config-plane`, `execution-plane`, `navigation` and `data-layer` (the Hub routes the UI calls, query
  behaviour, polling, invalidation). `gotoWorld` (`e2e/support/mock-world.ts`) sets the world before the page loads.
  See `e2e/README.md`.

## 10. Contract drift and upstream work to track

**Contract.** `client/src/app/api/agentic/contract.ts` matches the controller types at `38046470`, the version the
Hub's `go.mod` pins (controller `main` has the same schema). Refresh it when the Hub moves its pin, not when the
controller moves: the Hub decodes with its pinned types. Fields to add as their PRs land:

| Field                                           | Controller                  | Capability                           |
| ----------------------------------------------- | --------------------------- | ------------------------------------ |
| The push record in `status.terminationData`     | #349 (issue #129)           | `runResults`                         |
| Cost and `maxCost` enforcement                  | #352                        | none: read when present              |
| Run artifact persistence (logs, transcripts)    | #353 (ADR 0024, issue #341) | `agentRunLogs`, `agentRunTranscript` |
| `status.usage` on AgentRun and AgentWorkflowRun | #282 (ADR 0021, issue #192) | none: read when present              |
| Assembled skills on `AgentRun.status`           | issue #172                  | `runSkills`                          |
| Attended stage (ask a human before planning)    | #348 (ADR 0023)             | `stageApproval`                      |

Also open on the controller, worth a look when they land: #355 (SSH source repositories, which the no-repository
preflight may need to accept), #356 (a user env var replaces a controller-set one), #357 (a failed init container on
the run's Succeeded condition, which `runFailureReason` reads), #358 (a Gateway probed again after an unreachable
endpoint). #346 proposes a second ADR 0024 (agent learnings); cite the run artifact ADR by PR number.

**Harness and the target branch.** The harness refuses a `TARGET_BRANCH` equal to the application's
`repository.branch`, but it clones the repository's default branch (remote HEAD), not the application's source branch,
and creates the target branch from it. When the application names no branch, it accepts a target branch equal to the
default branch and pushes the agent's commits onto it. Follow-up for the UI: reject a target branch equal to the
source branch when the source branch is unknown (for example, against the repository's default branch, once the Hub
reports it).

**Hub and operator.** hub#1186 (merged) added the managed filter the lists use. hub#1116 (open) is the design for
steer authorization (`AGENTIC_STEER_ENABLED`, off). hub#1138 (closed) would have rejected writes to operator defaults.
konveyor/operator#596 (merged) makes the agentic controller an opt-in operand.

**Upstream UI.** This branch replaces the dev-preview agentic console of konveyor/tackle2-ui#3546; its real-backend
client is kept in `client/src/app/api/agentic/` and `client/src/app/api/rest/agent-runs.ts`. Open upstream PRs that
touch those files need a merge here when they land:

| PR              | What                                                                                                                                         | Files here                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| tackle2-ui#3737 | Keep the catalog to Hub-managed Agents and workflows                                                                                         | `client/src/app/api/rest/agent-runs.ts` (this branch already filters) |
| tackle2-ui#3717 | The harness's Verified condition on agent runs. The pinned controller already sets `Verified` on every AgentRun whose agent container exited | `client/src/app/api/agentic/contract.ts` (`VERIFIED_CONDITION`)       |
| tackle2-ui#3738 | ACP reconnect prompts, tool arguments, usage display                                                                                         | `client/src/app/api/agentic/acp.ts`, `api/agentic/contract.ts`        |
| tackle2-ui#3718 | Environment variables in the create-run dialogs                                                                                              | `client/src/app/api/agentic/contract.ts`, `api/rest/agent-runs.ts`    |
| tackle2-ui#3710 | Offer the previous target branch on a re-run                                                                                                 | upstream console pages only                                           |

On tackle2-ui#3717: the pinned controller already serves the `Verified` condition, and this branch already reads it
(`runVerification`, section 8) and shows it on the stage and test run pages.

## 11. Upstream PR split

Upstream gets this work as a series of PRs. The generic fixes come first and the agentic UI last. Each PR is cut from
`upstream/main` and keeps upstream's copy and defaults. The first five change nothing agentic, and each stands on its
own.

| #   | PR                                     | Contents                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Notes                                                                                                                                                                                                                                                                                                                                       |
| --- | -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Generic component fixes                | Escape in an open select closes only the select, not the modal; `EmptyTextMessage` subtle color (lost in the PF6 migration); `MultiSelect` shows a selected value whose options load later, `isDisabled`, `lockedValues`, named inputs and popper props, filter menu maximum height; `NoDataEmptyState` optional actions; `BreadCrumbPath` ancestors only; drawers focus their title; table controls: row menus and links work with Enter and Space, and keys from a control inside a row stay with it; no empty button group in read-only row menus | One PR or a short series. Each is a separate commit on this branch; recheck each against `upstream/main` when cutting                                                                                                                                                                                                                       |
| 2   | Task details live refresh              | Task details refresh while the task runs and keep the reader's place; the Refresh control is named "Refresh"                                                                                                                                                                                                                                                                                                                                                                                                                                         | Cut and ready (3 commits, 15 files), title `Task details: refresh while the task runs and keep the reader's place` (after the feature prefix upstream's PR check requires). It carries `queries/polling.ts` and `test-config/fake-monaco-editor.tsx`. The `ariaLabel` and `tooltip` props on `RefreshControl` and `LanguageToggle` stay out |
| 3   | Polling stops while a query is errored | `useFetchApplications`, `useFetchApplicationById` and `useFetchArchetypeById` stop polling while a query that never loaded is errored, and resume once it has data (about 20 upstream pages)                                                                                                                                                                                                                                                                                                                                                         | Before this, those pages flipped between loading and error                                                                                                                                                                                                                                                                                  |
| 4   | Application details page               | One action menu shared by the inventory and the details page; the details page with its six upstream tabs; dialogs from the row kebab and Actions menu return focus to the toggle                                                                                                                                                                                                                                                                                                                                                                    | Four design changes, each its own commit so a maintainer can drop it: fewer default columns (Name, Analysis); a details page in place of the row drawer; a `PageHeader` with breadcrumbs; a name for Manage columns. Whether upstream takes the page in place of the drawer is open                                                         |
| 5   | Target profiles page                   | The archetype target profiles page split, with plan-free copy                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Cut without `use-agentic-target-profiles.tsx`, `target-profile-plans-tab.tsx` and Manage skills. Upstream's own target profile i18n keys are repointed or deleted, not shipped next to the new ones                                                                                                                                         |
| 6   | The agentic series                     | In order: capability map, gated routes and restored upstream files; the mock layer and test stubs; the data layer; navigation from history state and shared page patterns; the configuration plane on the Hub, then Agents, Models, Plans and Skills; the execution plane on the Hub; fewer reads; plan run pages, the run dialog, agent run logs and transcript; agent run views laid out with CSS; this document                                                                                                                                   | The fork's PRs in the fork's order and titles, minus what PRs 1 to 5 carry and the fork-only files below. The breadcrumb hook ships under one name, `useBreadcrumbs`                                                                                                                                                                        |

Also for upstream, outside the series:

- **An accessibility PR:**
  - `srText="SR Link"` on two admin NavExpandables;
  - duplicate pagination landmark names;
  - the Review `dl` structure;
  - Issues and Insights tabs that point at unmounted panels;
  - `HookFormPFTextInput` sets `aria-describedby` only when it has `helperText`;
  - "Create new" against `aria-label="Create Application"` (WCAG 2.5.3).
- **Issues to file:**
  - the name cell's middle `Truncate` makes Chromium read "Customer Manage ment";
  - the hard-coded English cancel toasts;
  - pages built on `OverflowActionMenu` drop focus when a menu item opens a modal;
  - the Hub GET caching of section 2 (an optional UI PR could send `no-cache` on every Hub GET);
  - PatternFly: react-log-viewer's scroll container cannot take keyboard focus, and its `LogViewer` does not measure
    again when its container changes size (the UI keeps one `ResizeObserver` for it); chatbot `ToolResponse` cannot
    show a truncated toggle title's full text; chatbot `Message` (the content column of the message grid); chatbot
    `MessageBox` has no compact variant for narrow screens.

### Replacing the dev-preview console

- **Upstream today:** the dev-preview console of #3546 sits behind the same `AGENTIC_ENABLED` flag (default `false`).
  It has:
  - pages under `client/src/app/pages/` (`agent-runs/`, `agents/`, `gateways/`, `skills/`, `workflows/`,
    `workflow-runs/`);
  - a live chat panel with steering (`AGENTIC_STEER_ENABLED`);
  - the inventory's Run agent workflow actions (`pages/applications/agent-run-modal/`) and the archetype agent-run
    modal.
- **What the series deletes:** those pages, their queries
  (`queries/{agent-runs,agentic-catalog,agents,skills,workflow-runs,workflows}.ts`), `components/AgenticFetchError.tsx`
  (whose error state the series keeps as `components/agentic-fetch-error.tsx`), `hooks/useEffectiveSourceCredential.ts`,
  and `docs/agentic-run-parameters.md` (#3572), which documents the console's run forms.
- **What it keeps and builds on:** the real-backend client: `api/agentic/contract.ts`, `api/agentic/acp.ts` and
  `api/rest/agent-runs.ts`.
- **Default installs see no change.** The flag and its default stay the same.
- **What the series drops:** steering a live run. Only the stage run page opens a live session, for approvals.
- **Open upstream PRs** on the kept files (#3737, #3717, #3738, #3718; section 10) each need a merge into the series
  when they land. #3710 touches only the console pages the series deletes.

### Fork-only files

These stay in the fork and are left out of every upstream PR:

- the fork's notes in `CLAUDE.md` and `AGENTS.md` (the branch section and the "Product context" section), and the
  "Agentic migration UI (this fork)" section of `README.md`;
- the `MOCK`-derived `AGENTIC_ENABLED` default of the dev server (`client/config/rspack.dev.mts`);
- the task details breadcrumb to the application details page, which goes with PR 4, not with PR 2 (upstream still
  has the drawer and `?activeItem=`).

Upstream decides on:

- the mock Playwright suite: `e2e/**`, `playwright.config.cjs`, the `test:e2e:mock` and `test:e2e:mock:typecheck`
  scripts, and the `@playwright/test` dev dependency;
- the adapter fixtures copied from the controller (`client/src/app/agentic/adapters/__fixtures__/`).

## 12. Real-Hub behaviour differences

With `MOCK=stub`, every capability is on and the mock shows every surface. On today's Hub, every capability is off
but the derived `liveApprovals`.
The mock answers in the Hub's wire format and with the Hub's semantics (section 9), so the error and naming behaviour
below is the same in both. "Checked" means checked on a local Hub at the commits named at the top of this document.
Section 3 lists every key. The table shows what a user notices first.

### What a user sees

| Screen                                                      | On today's Hub                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Why                                                                                                                                                                                                                                                                                 |
| ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Administration                                              | No Providers page, route or navigation entry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | No Provider resource (`providers`)                                                                                                                                                                                                                                                  |
| Models                                                      | The provider is read-only (named from a fixed catalog), as the endpoint and credential that must match it are set on the Gateway, and the model id is free text. No Set as default and no Default label. No Create model, and an edit keeps `spec.credentialRef`. The unreachable-model alert says the endpoint and credential are set on the Hub's Gateway and to ask a Hub administrator to check them                                                                                                                                                   | No Provider resource, no default store, and no API that turns a Hub identity into a Secret (`providers`, `defaultModel`, `modelCredentials`)                                                                                                                                        |
| Agents                                                      | The three Agents the controller ships show Model "None" and are read-only. Test agent disables Start and asks a Hub administrator to set a model. Plans that use them say the stage Agent has no Model, and the run dialog marks those applications Blocked, with that reason. On every Agent's Runs tab, Started and Duration are left out while no stage reports a time                                                                                                                                                                                  | A run's Model comes from the stage Agent, no default Model applies, and a test run cannot name one (section 2)                                                                                                                                                                      |
| Forms                                                       | A taken name or an invalid value shows on the field it names                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | The Hub sends AlreadyExists and Invalid as 500 with the Kubernetes message (section 2)                                                                                                                                                                                              |
| Migration plans                                             | No Target profiles column, and no Target profiles or Applications fact on the plan page. No Skills by stage section, no wizard Skills step or Excluded skills line. Delete is held only while the plan has runs. Run migration plan (row menu, plan page, Runs tab) is disabled with "The applications of this migration plan are not reported. To run it, select applications in the Application inventory and choose Run migration plan."                                                                                                                | A plan has no applications of its own until a target profile can reference it (`targetProfilePlans`); no skills resolve (`planSkillResolve`)                                                                                                                                        |
| Plan form                                                   | The checkbox reads "Require approval for each action": the agent asks for approval before each action in the stage, on the stage page while it runs; with nobody on that page each action is denied at once (the harness denies when no viewer is attached), and a request no one answers in time is denied                                                                                                                                                                                                                                                | No durable approvals (`stageApproval`, section 6A)                                                                                                                                                                                                                                  |
| Application inventory and Run migration plan                | The Migration column and the preflight are composed on the client, for example "The application has no source repository." The run dialog offers one plan for all applications, with no Target profile column, no skills review. It blocks a plan whose stage Agent has no Model, naming the plan and the Agent. A start creates one workflow run per application, goes on past an application the Hub refuses, and names each refused one with the Hub's reason                                                                                           | No aggregate (`applicationMigrations`), no target profile plans, no skills resolve or exclusions (`planSkillResolve`, `skillExclusions`); runs are created one at a time                                                                                                            |
| Plan runs and stage runs                                    | A run shows its id (the plan's resource name, cut to 40 characters, and a time-based suffix). A run created outside the UI shows as a plan run of its own application. The stage page shows the controller's failure reason and only its Details and YAML tabs; "Review stage" opens Details. No Awaiting approval filter and no Approve or Reject. No stage Commits section and no plan run Commits fact; run skills are not shown. Stages an ended run never started read "Not run"                                                                      | No run display names (`entityDescriptions`); the UI groups runs by the label `konveyor.io/planrun` (section 6D); no logs or transcripts on the Hub (`agentRunLogs`, `agentRunTranscript`); no durable approvals, commits or run skills (`stageApproval`, `runResults`, `runSkills`) |
| Stage run and test run pages, verification                  | Once an agent run ended, the stage page's Agent run section leads with a Verification fact, and the test run page has one: the controller's verdict on the commit the run pushed, with the harness's reason. Only a measured pass reads Passed, so a Succeeded stage may read Failed, Incomplete or Not run there                                                                                                                                                                                                                                          | The controller sets `Verified` on every AgentRun whose agent container exited, and never changes the phase for it (agentic-controller#302)                                                                                                                                          |
| Stage run page, live approvals                              | While the run is live and someone has the stage page open, the oldest pending request of the stage's applications offers Approve for that one action (`allow_once`), naming its application in a run on several. There is no Reject, and only this page attaches to the session; the plan run page links to it. With nobody attached, the agent's requests are denied. A lost session shows "Live session lost", and after a timeout "Agent requests denied", each with Reconnect. A question from the agent shows as a warning: the page cannot answer it | Each attachment opens a connection in the run's pod, and nothing outside the session records a request or its answer                                                                                                                                                                |
| Test runs                                                   | Facts (with the target branch and, for a failed run, its reason): no Transcript section and no Added skills                                                                                                                                                                                                                                                                                                                                                                                                                                                | `agentRunTranscript`, `agentTestRunAddedSkills`                                                                                                                                                                                                                                     |
| Application tabs                                            | Migration tab without Approve and Reject or a Target profile fact; its Migration plan fact names the latest run's plan, and its Stages read each end and the failure reason from the run's AgentRuns; no Skills tab                                                                                                                                                                                                                                                                                                                                        | No plan of its own (`targetProfilePlans`); `stageApproval`, `hubScopeSkills`                                                                                                                                                                                                        |
| Archetype drawer                                            | Details has no Skills fact. The Target profiles tab has upstream's table (generators, analysis profile) and description                                                                                                                                                                                                                                                                                                                                                                                                                                    | The Hub serves those, not a plan per target profile, and keeps no archetype skills (`hubScopeSkills`)                                                                                                                                                                               |
| Archetype target profiles page                              | Name, Generators, Analysis profile and the row actions, like upstream: no Migration plan or Skills column, no Assign plan and no Manage skills                                                                                                                                                                                                                                                                                                                                                                                                             | `targetProfilePlans` (and permission to read plans), `hubScopeSkills`                                                                                                                                                                                                               |
| Any agentic URL, for a user without the agentic read scopes | The user lands on the application inventory, as with any route the user cannot read                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Upstream's `RouteWrapper`. Not checked on a real Hub, which runs with auth off                                                                                                                                                                                                      |

### Hub behaviour behind it

Section 2 ("Conventions the UI relies on" and "Hub behaviour the UI works around") and design questions C and E give
the Hub behaviour behind these rows: GET caching, names that cannot change, errors as 500, the managed filter, deletes
without reference checks, and plans with runs.

### Not checked on a real Hub

- The operator install with `spec.agentic_enabled`.
- Auth: the test Hub runs with auth off. The scope redirect and the per-role actions are covered by the mock roles,
  which follow the Hub seed, and by the unit tests.
- That an ACP nonce works only once: the live approvals were checked with auth off.
- Archetype and target profile skills (`hubScopeSkills`), which the Hub does not keep.
- The run dialog's Model check and its partial-start message (unit tests only; the start's refusal of a Model-less
  plan was checked).
