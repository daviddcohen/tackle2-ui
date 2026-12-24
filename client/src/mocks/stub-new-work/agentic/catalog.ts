/**
 * Configuration side of the agentic mock server: Skills, Skill collections,
 * Models, Providers, Agents, Plans and Agent test runs.
 *
 * Every write is checked whole before anything changes. A delete does not
 * look at what refers to the resource, as on the Hub, and a reference left
 * behind keeps the name it was stored with. Proposed: deleting a Plan clears
 * it from its target profiles (`deletePlan`).
 */
import {
  Agent,
  AgentParameter,
  AvailableModel,
  EntityId,
  HubSkillAssociationScope,
  MigrationPlan,
  ModelProjection,
  PlanStage,
  Provider,
  ProviderType,
  ResolvePlanSkillsResponse,
  Skill,
  SkillCollection,
  SkillLoadPolicy,
  SkillPlansResponse,
  SkillSourceType,
} from "@app/agentic";
import { PROVIDER_TYPES } from "@app/agentic/adapters";
import { providerCredentialOf } from "@app/api/agentic/proposed";
import { mockIdentities } from "@mocks/stub-new-work/dev-support";

import {
  Body,
  MockHttpError,
  StoredPlan,
  StoredSkill,
  asBody,
  assertExists,
  assertUniqueName,
  badRequest,
  db,
  entityIdOf,
  findApplication,
  findArchetype,
  findHubResourceName,
  findOr404,
  findTargetProfile,
  hubIdOf,
  isSeeded,
  migrationPathsOfPlan,
  nextId,
  notFound,
  nowIso,
  observeVerification,
  optionalArray,
  optionalString,
  requiredArray,
  requiredString,
  resolveAgentRef,
  resolveCollectionRef,
  resolveCredential,
  resolveModelRef,
  resolveProviderRef,
  resolveSkillRef,
  skillAssociations,
  startVerification,
} from "./db";
import { planApplications, planImpact, runsUsingPlan } from "./execution";
import type { MockAgentTestRun } from "./fixtures";
import {
  ResolutionContext,
  excludedSkillIdsOf,
  placementsOf,
  planContextOf,
  resolveSkillsByStage,
  resolvedSkillIds,
  stagesOfPlan,
  targetProfilePickOf,
} from "./skill-resolution";

// ---------------------------------------------------------------------------
// Checks. The Hub's own routes take any name, description and reference, and
// `crd/crd-schema.ts` has the rules of their CRDs. Apart from a blank name or
// model ID, only Providers and the proposed routes and fields are checked here.
// ---------------------------------------------------------------------------

const NAME_MAX = 120;
const DESCRIPTION_MAX = 500;

const name = (body: Body, label: string) => {
  const value = requiredString(body, "name", `${label} name`);
  if (value.length > NAME_MAX) {
    throw badRequest(`${label} name must be at most ${NAME_MAX} characters.`);
  }
  return value;
};

const description = (body: Body, label: string) => {
  const value = optionalString(body, "description") ?? "";
  if (value.length > DESCRIPTION_MAX) {
    throw badRequest(
      `${label} description must be at most ${DESCRIPTION_MAX} characters.`
    );
  }
  return value;
};

/** The ids `values` refer to, each once, whether or not they exist. */
const refIds = (values: unknown[], field: string): EntityId[] => [
  ...new Set(values.map((value) => entityIdOf(value, field))),
];

/** As `refIds`, refusing an id that does not exist. */
const entityIds = (
  values: unknown[],
  field: string,
  items: { id: EntityId }[],
  label: string
): EntityId[] => {
  const ids = refIds(values, field);
  ids.forEach((id) => assertExists(items, id, label));
  return ids;
};

/** A reference by id: what does not exist goes by its id. */
const refTo = (id: EntityId) => ({ id, name: id });

const isValidUrl = (value: string) => {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

// ---------------------------------------------------------------------------
// Skills
// ---------------------------------------------------------------------------

const HUB_SCOPES: HubSkillAssociationScope[] = [
  "archetype",
  "targetProfile",
  "application",
];

export const presentSkill = (skill: StoredSkill): Skill => ({
  ...skill,
  associations: skillAssociations(skill),
});

export const listSkills = () => db.skills.map(presentSkill);

export const getSkill = (id: EntityId) =>
  presentSkill(findOr404(db.skills, id, "Skill"));

const parseSkill = (input: unknown) => {
  const body = asBody(input);
  const sourceType = body.sourceType as SkillSourceType;
  const loadPolicy = body.loadPolicy as SkillLoadPolicy | undefined;
  return {
    name: requiredString(body, "name"),
    description: optionalString(body, "description") ?? "",
    sourceType,
    content:
      sourceType === "inline" ? optionalString(body, "content") : undefined,
    repoUrl: sourceType === "git" ? optionalString(body, "repoUrl") : undefined,
    repoBranch:
      sourceType === "git" ? optionalString(body, "repoBranch") : undefined,
    repoPath:
      sourceType === "git" ? optionalString(body, "repoPath") : undefined,
    imageRef:
      sourceType === "oci" ? optionalString(body, "imageRef") : undefined,
    ...(loadPolicy != null ? { loadPolicy } : {}),
  };
};

export const createSkill = (input: unknown, id = nextId("skills")) => {
  const time = nowIso();
  const skill: StoredSkill = {
    id,
    // Absent means "skill" (the CRD default); reads always carry it.
    loadPolicy: "skill",
    ...parseSkill(input),
    associations: [],
    createTime: time,
    updateTime: time,
  };
  db.skills.push(skill);
  return presentSkill(skill);
};

export const updateSkill = (id: EntityId, input: unknown) => {
  const skill = findOr404(db.skills, id, "Skill");
  Object.assign(skill, parseSkill(input), { updateTime: nowIso() });
};

/** Agents and Skill collections that use the Skill keep their refs. */
export const deleteSkill = (id: EntityId) => {
  findOr404(db.skills, id, "Skill");
  db.skills = db.skills.filter((candidate) => candidate.id !== id);
};

// ---------------------------------------------------------------------------
// Skill collections
// ---------------------------------------------------------------------------

export const presentCollection = (
  collection: SkillCollection
): SkillCollection => ({
  ...collection,
  skills: collection.skills.map(resolveSkillRef),
});

export const listSkillCollections = () =>
  db.skillCollections.map(presentCollection);

export const getSkillCollection = (id: EntityId) =>
  presentCollection(findOr404(db.skillCollections, id, "Skill collection"));

const parseCollection = (input: unknown) => {
  const body = asBody(input);
  return {
    name: requiredString(body, "name"),
    description: optionalString(body, "description") ?? "",
    skills: refIds(requiredArray(body, "skills"), "skills").map((id) =>
      resolveSkillRef(refTo(id))
    ),
    image: optionalString(body, "image"),
    loadPolicy: body.loadPolicy as SkillLoadPolicy | undefined,
  };
};

const dropGeneratedSkills = (collectionId: EntityId) => {
  db.skills = db.skills.filter(
    ({ generatedBy }) => generatedBy !== collectionId
  );
};

/** What the controller does with an image. Every image holds the same three skills. */
const generateSkills = (collection: SkillCollection) => {
  dropGeneratedSkills(collection.id);
  if (collection.image == null) return;
  const time = nowIso();
  collection.skills = ["analyze", "migrate", "verify"].map((repoPath) => {
    const name = `${collection.id}-${repoPath}`;
    db.skills.push({
      id: name,
      name,
      description: "",
      sourceType: "oci",
      imageRef: collection.image,
      repoPath,
      loadPolicy: collection.loadPolicy,
      associations: [],
      generatedBy: collection.id,
      createTime: time,
      updateTime: time,
    });
    return refTo(name);
  });
};

export const createSkillCollection = (
  input: unknown,
  id = nextId("skillCollections")
) => {
  const collection: SkillCollection = {
    id,
    ...parseCollection(input),
  };
  generateSkills(collection);
  db.skillCollections.push(collection);
  return presentCollection(collection);
};

export const updateSkillCollection = (id: EntityId, input: unknown) => {
  const collection = findOr404(db.skillCollections, id, "Skill collection");
  Object.assign(collection, parseCollection(input));
  generateSkills(collection);
};

/** Agents that use the Skill collection keep their refs. */
export const deleteSkillCollection = (id: EntityId) => {
  findOr404(db.skillCollections, id, "Skill collection");
  db.skillCollections = db.skillCollections.filter((c) => c.id !== id);
  dropGeneratedSkills(id);
};

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------

/** The Provider a Model is on; none when its Gateway names only a runtime id. */
const providerOf = (model: ModelProjection) =>
  model.isRuntimeProvider
    ? undefined
    : db.providers.find(({ id }) => id === model.provider.id);

/**
 * Proposed (`providers`): a Model's endpoint comes from its Provider, so a
 * Provider edit reaches its Models.
 */
export const presentModel = (model: ModelProjection): ModelProjection => {
  const provider = providerOf(model);
  return {
    ...observeVerification(
      "models",
      model,
      model.isRuntimeProvider ? model.provider.id : provider?.providerType
    ),
    provider: model.isRuntimeProvider
      ? model.provider
      : resolveProviderRef(model.provider),
    endpoint: provider?.endpoint ?? model.endpoint,
  };
};

/** The runtime provider id a Model's Gateway runs with: its Provider's type. */
export const providerTypeOf = (model: ModelProjection) =>
  providerOf(model)?.providerType;

export const listModels = () => db.models.map(presentModel);

export const getModel = (id: EntityId) =>
  presentModel(findOr404(db.models, id, "Model"));

/** The Gateway's context window: a positive number of tokens, else none. */
const contextWindowOf = (body: Body) =>
  typeof body.contextWindow === "number" && body.contextWindow > 0
    ? body.contextWindow
    : undefined;

/**
 * A Model write. `runtime` is the runtime provider id and endpoint a Gateway
 * on no Provider states itself. A write with neither keeps the Model's.
 */
const parseModel = (
  input: unknown,
  runtime?: { provider: string; endpoint: string }
) => {
  const body = asBody(input);
  const fields = {
    name: requiredString(body, "name"),
    description: optionalString(body, "description") ?? "",
    model: requiredString(body, "model", "Model ID"),
    contextWindow: contextWindowOf(body),
  };
  if (runtime != null) {
    return {
      ...fields,
      provider: refTo(runtime.provider),
      endpoint: runtime.endpoint,
      isRuntimeProvider: true,
    };
  }
  if (body.provider == null) return fields;
  const providerId = entityIdOf(body.provider, "provider");
  // Proposed: the label that names a Provider is checked.
  assertExists(db.providers, providerId, "Provider");
  return {
    ...fields,
    provider: resolveProviderRef(refTo(providerId)),
    // A picked Provider links a Gateway that had only its runtime id.
    isRuntimeProvider: false,
  };
};

export const createModel = (
  input: unknown,
  id = nextId("models"),
  runtime?: { provider: string; endpoint: string }
) => {
  const fields = parseModel(input, runtime);
  if (!("provider" in fields)) throw badRequest("provider is required.");
  const model: ModelProjection = {
    id,
    ...fields,
    verificationStatus: "pending",
    isOrganizationDefault: db.models.length === 0,
  };
  startVerification("models", model);
  db.models.push(model);
  return presentModel(model);
};

/**
 * A Model update, as proposed (`entityDescriptions`): a Gateway is checked
 * again when another Provider (its type, endpoint and credential), model id
 * or context window is saved; a rename or a new description (the proposed
 * `spec.displayName` and `description`) keeps its verification. Without the
 * proposal, the controller checks again on any `spec` change.
 */
export const updateModel = (
  id: EntityId,
  input: unknown,
  runtime?: { provider: string; endpoint: string }
) => {
  const model = findOr404(db.models, id, "Model");
  const fields = parseModel(input, runtime);
  const isRechecked =
    ("provider" in fields &&
      (fields.provider.id !== model.provider.id ||
        fields.isRuntimeProvider !== (model.isRuntimeProvider ?? false))) ||
    ("endpoint" in fields && fields.endpoint !== model.endpoint) ||
    fields.model !== model.model ||
    fields.contextWindow !== model.contextWindow;
  Object.assign(model, fields);
  if (isRechecked) startVerification("models", model);
};

export const setDefaultModel = (id: EntityId) => {
  const model = findOr404(db.models, id, "Model");
  db.models.forEach((candidate) => {
    candidate.isOrganizationDefault = candidate.id === id;
  });
  return presentModel(model);
};

/**
 * Agents that use the Model keep their refs. The organization default goes
 * with it: the default Gateway setting then reads as unset.
 */
export const deleteModel = (id: EntityId) => {
  findOr404(db.models, id, "Model");
  db.models = db.models.filter((candidate) => candidate.id !== id);
};

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

export const presentProvider = (provider: Provider): Provider =>
  observeVerification("providers", provider, provider.providerType);

export const listProviders = () => db.providers.map(presentProvider);

export const getProvider = (id: EntityId) =>
  presentProvider(findOr404(db.providers, id, "Provider"));

const parseProvider = (input: unknown, selfId?: EntityId) => {
  const body = asBody(input);
  const providerName = name(body, "Provider");
  assertUniqueName(db.providers, providerName, "Provider", selfId);
  const providerType = body.providerType as ProviderType;
  // A Provider made outside the UI keeps its own type on a PUT.
  const storedType =
    selfId != null
      ? db.providers.find((candidate) => candidate.id === selfId)?.providerType
      : undefined;
  if (!PROVIDER_TYPES.includes(providerType) && providerType !== storedType) {
    throw badRequest(`type must be one of ${PROVIDER_TYPES.join(", ")}.`);
  }
  const endpoint = requiredString(body, "endpoint", "Endpoint");
  if (!isValidUrl(endpoint)) {
    throw badRequest("endpoint must be an http(s) URL.");
  }
  // The credential's kind follows the type (`PROVIDER_CREDENTIALS`); an API
  // key is required, a cloud credential optional.
  const rule = providerCredentialOf(providerType);
  if (body.credential == null) {
    if (rule.isRequired) {
      throw badRequest(`credential is required for type ${providerType}.`);
    }
  }
  const credential =
    body.credential != null
      ? resolveCredential(hubIdOf(body.credential, "credential"))
      : undefined;
  const credentialKind = mockIdentities.find(
    (identity) => identity.id === credential?.id
  )?.kind;
  if (credentialKind != null && credentialKind !== rule.kind) {
    throw badRequest(
      `credential for type ${providerType} must be of kind ${rule.kind}.`
    );
  }
  return {
    name: providerName,
    description: description(body, "Provider"),
    providerType,
    endpoint,
    credential,
  };
};

export const createProvider = (input: unknown, id = nextId("providers")) => {
  const provider: Provider = {
    id,
    ...parseProvider(input),
    verificationStatus: "pending",
  };
  startVerification("providers", provider);
  db.providers.push(provider);
  return presentProvider(provider);
};

export const updateProvider = (id: EntityId, input: unknown) => {
  const provider = findOr404(db.providers, id, "Provider");
  Object.assign(provider, parseProvider(input, id));
  startVerification("providers", provider);
};

/** Models of the Provider keep their refs. */
export const deleteProvider = (id: EntityId) => {
  findOr404(db.providers, id, "Provider");
  db.providers = db.providers.filter((candidate) => candidate.id !== id);
};

/**
 * Proposed (`providers`): the models the Provider's endpoint lists
 * (`byEndpoint`, else `byType` for its type), sorted by name. An unreachable
 * Provider answers 503.
 */
export const getAvailableModels = (
  id: EntityId,
  byEndpoint: Record<string, AvailableModel[]>,
  byType: Record<ProviderType, AvailableModel[]>
): AvailableModel[] => {
  const provider = presentProvider(findOr404(db.providers, id, "Provider"));
  if (provider.verificationStatus === "unreachable") {
    throw new MockHttpError(
      503,
      provider.statusReason ?? "The provider's endpoint did not answer."
    );
  }
  return [
    ...(byEndpoint[provider.endpoint] ??
      byType[provider.providerType as ProviderType] ??
      []),
  ].sort((a, b) => a.displayName.localeCompare(b.displayName));
};

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

export const presentAgent = (agent: Agent): Agent => ({
  ...agent,
  model: resolveModelRef(agent.model),
  skills: agent.skills.map(resolveSkillRef),
  skillCollections: (agent.skillCollections ?? []).map(resolveCollectionRef),
});

export const listAgents = () => db.agents.map(presentAgent);

export const getAgent = (id: EntityId) =>
  presentAgent(findOr404(db.agents, id, "Agent"));

const parseParameters = (values: unknown[]): AgentParameter[] =>
  values.map((value, index) => {
    const body = asBody(value);
    const parameterName = requiredString(
      body,
      "name",
      `parameters[${index}].name`
    );
    const type = body.type as AgentParameter["type"];
    const defaultValue = optionalString(body, "defaultValue");
    return {
      name: parameterName,
      type,
      description: optionalString(body, "description") ?? "",
      ...(defaultValue != null && defaultValue !== "" ? { defaultValue } : {}),
      ...(body.required === true ? { required: true } : {}),
    };
  });

const parseAgent = (input: unknown) => {
  const body = asBody(input);
  // As on the Hub, an Agent may name no Model (no `spec.gateways`): the
  // controller ships four such Agents.
  const modelId =
    body.model == null || (body.model as { id?: unknown }).id === ""
      ? undefined
      : entityIdOf(body.model, "model");
  const skillIds = refIds(optionalArray(body, "skills"), "skills");
  const collectionIds = refIds(
    optionalArray(body, "skillCollections"),
    "skillCollections"
  );
  const capabilities = optionalArray(body, "capabilities");
  if (!capabilities.every((c): c is string => typeof c === "string")) {
    throw badRequest("capabilities must be strings.");
  }
  return {
    name: requiredString(body, "name"),
    description: optionalString(body, "description") ?? "",
    model:
      modelId != null ? resolveModelRef(refTo(modelId)) : { id: "", name: "" },
    skills: skillIds.map((id) => resolveSkillRef(refTo(id))),
    skillCollections: collectionIds.map((id) =>
      resolveCollectionRef(refTo(id))
    ),
    prompt: optionalString(body, "prompt") ?? "",
    capabilities,
    parameters: parseParameters(optionalArray(body, "parameters")),
  };
};

export const createAgent = (input: unknown, id = nextId("agents")) => {
  const time = nowIso();
  const agent: Agent = {
    id,
    ...parseAgent(input),
    createTime: time,
    updateTime: time,
  };
  db.agents.push(agent);
  return presentAgent(agent);
};

export const updateAgent = (id: EntityId, input: unknown) => {
  const agent = findOr404(db.agents, id, "Agent");
  Object.assign(agent, parseAgent(input), { updateTime: nowIso() });
};

/**
 * Plan stages that use the Agent keep their refs. The Agent's Skill links go
 * with it: they live on the Agent.
 */
export const deleteAgent = (id: EntityId) => {
  findOr404(db.agents, id, "Agent");
  db.agents = db.agents.filter((candidate) => candidate.id !== id);
};

// ---------------------------------------------------------------------------
// Agent test runs (Running for 3 s, then Succeeded)
// ---------------------------------------------------------------------------

const TEST_RUN_MS = 3000;

const presentTestRun = (run: MockAgentTestRun): MockAgentTestRun => {
  if (
    run.phase === "Running" &&
    run.startedAt != null &&
    Date.now() - Date.parse(run.startedAt) >= TEST_RUN_MS
  ) {
    run.phase = "Succeeded";
  }
  return {
    ...run,
    agent: resolveAgentRef(run.agent),
    ...(run.addedSkills != null && {
      addedSkills: run.addedSkills.map(resolveSkillRef),
    }),
  };
};

export const listAgentTestRuns = (agentId?: EntityId | null) =>
  db.agentTestRuns
    .filter((run) => agentId == null || run.agent.id === agentId)
    .map(presentTestRun);

/** One test run by id (its AgentRun name), as the list shows it. */
export const getAgentTestRun = (id: EntityId): MockAgentTestRun | undefined => {
  const run = db.agentTestRuns.find((candidate) => candidate.id === id);
  return run != null ? presentTestRun(run) : undefined;
};

/**
 * Starts a test run; its id is `id` (an AgentRun name), else the next one.
 * It may name no application, or one the mock does not have. The controller
 * fails one whose Agent does not exist before it has a pod.
 */
export const startAgentTestRun = (
  input: unknown,
  id = nextId("agentTestRuns")
) => {
  const body = asBody(input);
  const agentId = body.agentId;
  if (typeof agentId !== "string" || agentId === "") {
    throw badRequest("agentId is required.");
  }
  const { applicationId } = body;
  const agent = db.agents.find((candidate) => candidate.id === agentId);
  // Added for this run only: the Agent keeps its own skills.
  const addedSkillIds = entityIds(
    optionalArray(body, "addedSkills"),
    "addedSkills",
    db.skills,
    "Skill"
  );
  const targetBranch = optionalString(body, "targetBranch");
  const modelId = optionalString(body, "modelId");
  const run: MockAgentTestRun = {
    id,
    agent: resolveAgentRef(refTo(agentId)),
    ...(typeof applicationId === "number" && {
      application: {
        id: applicationId,
        name: findApplication(applicationId)?.name ?? `#${applicationId}`,
      },
    }),
    task: optionalString(body, "task") ?? "",
    createdAt: nowIso(),
    ...(agent != null
      ? { phase: "Running", startedAt: nowIso() }
      : { phase: "Failed", failureReason: `Agent "${agentId}" not found` }),
    ...(modelId != null && { modelId }),
    ...(targetBranch != null && { targetBranch }),
    ...(addedSkillIds.length > 0 && {
      addedSkills: addedSkillIds.map((id) => resolveSkillRef({ id, name: "" })),
    }),
  };
  db.agentTestRuns.push(run);
  return presentTestRun(run);
};

// ---------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------

/**
 * Proposed: PUT /hub/archetypes/:id/targetprofiles/:profile/workflow. Makes
 * the Plan the one this target profile uses (the reference lives on the
 * profile). Only this profile changes: other profiles, of this archetype or
 * another, keep their plans, and several profiles may use one Plan.
 */
export const assignPlanToTargetProfile = (
  archetypeId: number,
  targetProfileId: number,
  input: unknown
) => {
  const body = asBody(input);
  const planId = body.planId;
  if (typeof planId !== "string" || planId === "") {
    throw badRequest("planId is required.");
  }
  const archetype = findArchetype(archetypeId);
  if (!archetype) throw notFound(`Archetype "${archetypeId}" not found.`);
  const profile = archetype.profiles?.find((p) => p.id === targetProfileId);
  if (!profile) {
    throw notFound(
      `Target profile "${targetProfileId}" not found in archetype "${archetype.name}".`
    );
  }
  const selected = db.plans.find((plan) => plan.id === planId);
  if (!selected) throw badRequest(`Plan "${planId}" does not exist.`);
  db.targetProfilePlans[profile.id] = selected.id;
};

/**
 * Proposed: DELETE /hub/archetypes/:id/targetprofiles/:profile/workflow?name=.
 * The target profile no longer uses the named Plan; one that uses another, or
 * none, is not changed. Only this profile changes.
 */
export const unassignPlanFromTargetProfile = (
  archetypeId: number,
  targetProfileId: number,
  planId: EntityId
) => {
  const archetype = findArchetype(archetypeId);
  if (!archetype) throw notFound(`Archetype "${archetypeId}" not found.`);
  if (!archetype.profiles?.some((p) => p.id === targetProfileId)) {
    throw notFound(
      `Target profile "${targetProfileId}" not found in archetype "${archetype.name}".`
    );
  }
  if (db.targetProfilePlans[targetProfileId] === planId) {
    delete db.targetProfilePlans[targetProfileId];
  }
};

/** Excluded Skills that still exist, with current names. */
const presentExcludedSkills = (plan: StoredPlan) => {
  const refs = (plan.excludedSkills ?? [])
    .filter((ref) => db.skills.some((skill) => skill.id === ref.id))
    .map(resolveSkillRef);
  return refs.length > 0 ? { excludedSkills: refs } : {};
};

const withoutExcludedSkills = ({
  excludedSkills: _excludedSkills,
  ...plan
}: StoredPlan) => plan;

/** A saved Plan's preview resolution (no applications). */
const planPreview = (plan: StoredPlan) =>
  resolveSkillsByStage({
    stages: stagesOfPlan(plan),
    context: planContextOf(plan.id),
    excludedSkillIds: excludedSkillIdsOf(plan),
  });

export const presentPlan = (plan: StoredPlan): MigrationPlan => ({
  ...withoutExcludedSkills(plan),
  stages: plan.stages.map((stage) => ({
    ...stage,
    agent: resolveAgentRef(stage.agent),
  })),
  migrationPaths: migrationPathsOfPlan(plan.id),
  ...presentExcludedSkills(plan),
  applicationImpact: {
    matching: planImpact(plan.id),
    applications: planApplications(plan.id),
  },
  runCount: runsUsingPlan(plan.id).length,
});

export const listPlans = () => db.plans.map(presentPlan);

export const getPlan = (id: EntityId) =>
  presentPlan(findOr404(db.plans, id, "Plan"));

/** Ids of the request's `excludedSkills` (shape only), deduplicated. */
const excludedSkillIds = (body: Body): EntityId[] => [
  ...new Set(
    optionalArray(body, "excludedSkills").map((value, index) =>
      entityIdOf(value, `excludedSkills[${index}]`)
    )
  ),
];

const parsePlan = (input: unknown) => {
  const body = asBody(input);
  const stages = requiredArray(body, "stages").map((value, index) => {
    const stage = asBody(value);
    return {
      id: requiredString(stage, "id", `stages[${index}].id`),
      name: requiredString(stage, "name", `stages[${index}].name`),
      agentId: entityIdOf(stage.agent, `stages[${index}].agent`),
      instructions: optionalString(stage, "instructions") ?? "",
      requiresApproval: stage.requiresApproval === true,
    };
  });
  // An id that is not a Skill matches nothing, so it is dropped, as the
  // resolver and the reads do (a skill deleted after the wizard resolved).
  const excludedSkills = excludedSkillIds(body)
    .filter((skillId) => db.skills.some((skill) => skill.id === skillId))
    .map((skillId) => resolveSkillRef({ id: skillId, name: "" }));
  return {
    name: requiredString(body, "name"),
    description: optionalString(body, "description") ?? "",
    stages,
    excludedSkills,
  };
};

/**
 * A stage's id is its workflow stage name, as on the Hub. The CRD refuses a
 * stage without a name, and a name two stages share, before a plan gets here.
 */
const buildStages = (
  parsed: ReturnType<typeof parsePlan>["stages"]
): PlanStage[] =>
  parsed.map((stage, index) => ({
    id: stage.id,
    name: stage.name,
    agent: resolveAgentRef(refTo(stage.agentId)),
    instructions: stage.instructions,
    requiresApproval: stage.requiresApproval,
    order: index + 1,
  }));

/** Creates a Plan; its id is `id` (a workflow name), else the next one. */
export const createPlan = (input: unknown, id = nextId("plans")) => {
  const parsed = parsePlan(input);
  const time = nowIso();
  const plan: StoredPlan = {
    id,
    name: parsed.name,
    description: parsed.description,
    stages: buildStages(parsed.stages),
    ...(parsed.excludedSkills.length > 0
      ? { excludedSkills: parsed.excludedSkills }
      : {}),
    createTime: time,
    updateTime: time,
  };
  db.plans.push(plan);
  return presentPlan(plan);
};

export const updatePlan = (id: EntityId, input: unknown) => {
  const plan = findOr404(db.plans, id, "Plan");
  const parsed = parsePlan(input);
  Object.assign(plan, {
    name: parsed.name,
    description: parsed.description,
    stages: buildStages(parsed.stages),
    updateTime: nowIso(),
  });
  if (parsed.excludedSkills.length > 0) {
    plan.excludedSkills = parsed.excludedSkills;
  } else {
    delete plan.excludedSkills;
  }
};

/**
 * Proposed: POST /hub/agentic/workflows/skills/resolve. The skills each stage
 * of a draft Plan gets; with `applications`, one group per application as
 * well. Unknown ids add nothing, since a draft may name what was deleted.
 */
export const resolvePlanSkills = (
  input: unknown
): ResolvePlanSkillsResponse => {
  const body = asBody(input);
  const stages = requiredArray(body, "stages").map((value, index) => {
    const stage = asBody(value);
    return {
      agentId: entityIdOf(stage.agent, `stages[${index}].agent`),
      // Absent, the stage's group is unnamed: the UI words it by its order.
      name: optionalString(stage, "name") ?? "",
    };
  });
  let context: ResolutionContext = {
    kind: "plan",
    targetProfileIds: [
      ...new Set(
        optionalArray(body, "targetProfiles")
          .map((value, index) => hubIdOf(value, `targetProfiles[${index}]`))
          // A target profile deleted meanwhile adds nothing.
          .filter((id) => findTargetProfile(id) != null)
      ),
    ],
  };
  // An empty list is the same as none: the plan preview.
  const applications = optionalArray(body, "applications");
  if (applications.length > 0) {
    const targetProfileIds = new Map<number, number | null>();
    const applicationIdsSeen = new Set<number>();
    const applicationIds = applications.map((value, index) => {
      const applicationId = hubIdOf(value, `applications[${index}]`);
      // An unknown application adds nothing, so its pick is not checked.
      const application = findApplication(applicationId);
      const pick =
        application != null
          ? targetProfilePickOf(
              asBody(value).targetProfile,
              application,
              `applications[${index}].targetProfile`
            )
          : undefined;
      // A repeated application keeps its first entry's pick.
      if (pick !== undefined && !applicationIdsSeen.has(applicationId)) {
        targetProfileIds.set(applicationId, pick);
      }
      applicationIdsSeen.add(applicationId);
      return applicationId;
    });
    context = { kind: "applications", applicationIds, targetProfileIds };
  }
  const resolution = resolveSkillsByStage({
    stages,
    context,
    excludedSkillIds: new Set(excludedSkillIds(body)),
  });
  return resolution;
};

/**
 * Proposed: GET /hub/agentic/skills/:name/workflows. The saved Plans that use
 * the Skill, and where. `hideSeeded` (the `initial` scenario) treats fixture
 * Skills and Plans as absent, as the list and detail reads do.
 */
export const listSkillPlans = (
  skillId: EntityId,
  { hideSeeded = false }: { hideSeeded?: boolean } = {}
): SkillPlansResponse => {
  const skill = findOr404(db.skills, skillId, "Skill");
  if (hideSeeded && isSeeded("skills", skill.id)) {
    throw notFound("Not found.");
  }
  return {
    plans: db.plans
      .filter((plan) => !(hideSeeded && isSeeded("plans", plan.id)))
      .flatMap((plan) => {
        const resolution = planPreview(plan);
        if (!resolvedSkillIds(resolution).has(skill.id)) return [];
        return [
          {
            plan: { id: plan.id, name: plan.name },
            placements: placementsOf(resolution, skill.id),
          },
        ];
      })
      .sort((a, b) => a.plan.name.localeCompare(b.plan.name)),
  };
};

/**
 * DELETE /hub/agentic/workflows/:name, as the Hub deletes an AgentWorkflow:
 * also while plan runs or target profiles use it. A run keeps the plan id
 * and the name it was stored with. A target profile that used the Plan uses
 * none from then on (proposed: deleting a workflow clears the references to
 * it), so a Plan made later under the same name is not its plan by itself.
 * The plan list and page are what guard the delete
 * (`getPlanDeleteBlocker`).
 */
export const deletePlan = (id: EntityId) => {
  findOr404(db.plans, id, "Plan");
  db.plans = db.plans.filter((candidate) => candidate.id !== id);
  Object.entries(db.targetProfilePlans).forEach(([profileId, planId]) => {
    if (planId === id) delete db.targetProfilePlans[Number(profileId)];
  });
};

// ---------------------------------------------------------------------------
// Skill attachments, changed from the owner's side or from the skill's
// (proposed)
// ---------------------------------------------------------------------------

/**
 * Which Skills a caller can see. The handlers pass the same rule their GET
 * /skills applies (the `initial` scenario hides fixture Skills), so a write
 * can neither reference nor change a Skill that the read does not return.
 */
type SkillVisibility = (skillId: EntityId) => boolean;

/** Makes `skillIds` exactly the visible Skills associated with one Hub entity. */
const replaceHubScopeSkills = (
  scope: HubSkillAssociationScope,
  resourceId: number,
  input: unknown,
  isVisible: SkillVisibility
) => {
  const visibleSkills = db.skills.filter((skill) => isVisible(skill.id));
  const skillIds = entityIds(
    requiredArray(asBody(input), "skills"),
    "skills",
    visibleSkills,
    "Skill"
  );
  const resourceName = findHubResourceName(scope, resourceId) ?? "";
  visibleSkills.forEach((skill) => {
    const has = skill.associations.some(
      (a) => a.scope === scope && a.resource.id === resourceId
    );
    const wants = skillIds.includes(skill.id);
    if (wants && !has) {
      skill.associations.push({
        scope,
        resource: { id: resourceId, name: resourceName },
      });
    } else if (!wants && has) {
      skill.associations = skill.associations.filter(
        (a) => !(a.scope === scope && a.resource.id === resourceId)
      );
    }
  });
};

/** PUT /hub/archetypes/:id/skills */
export const updateArchetypeSkills = (
  archetypeId: number,
  input: unknown,
  isVisible: SkillVisibility
) => {
  if (!findArchetype(archetypeId)) {
    throw notFound(`Archetype "${archetypeId}" not found.`);
  }
  replaceHubScopeSkills("archetype", archetypeId, input, isVisible);
};

/** PUT /hub/archetypes/:id/targetprofiles/:profile/skills */
export const updateTargetProfileSkills = (
  archetypeId: number,
  targetProfileId: number,
  input: unknown,
  isVisible: SkillVisibility
) => {
  const archetype = findArchetype(archetypeId);
  if (!archetype) throw notFound(`Archetype "${archetypeId}" not found.`);
  if (!archetype.profiles?.some((p) => p.id === targetProfileId)) {
    throw notFound(
      `Target profile "${targetProfileId}" not found in archetype "${archetype.name}".`
    );
  }
  replaceHubScopeSkills("targetProfile", targetProfileId, input, isVisible);
};

/** PUT /hub/applications/:id/skills */
export const updateApplicationSkills = (
  applicationId: number,
  input: unknown,
  isVisible: SkillVisibility
) => {
  if (!findApplication(applicationId)) {
    throw notFound(`Application "${applicationId}" not found.`);
  }
  replaceHubScopeSkills("application", applicationId, input, isVisible);
};

/** The `add` or `remove` list of a `SkillAttachmentsPatch`, checked. */
const attachmentRefs = (body: Record<string, unknown>, field: string) => {
  const refs = body[field] ?? [];
  if (!Array.isArray(refs)) throw badRequest(`${field} must be a list.`);
  return refs.map((ref: unknown, index) => {
    const scope =
      ref != null && typeof ref === "object" && "scope" in ref
        ? ref.scope
        : undefined;
    const resource =
      ref != null && typeof ref === "object" && "resource" in ref
        ? ref.resource
        : undefined;
    const id =
      resource != null && typeof resource === "object" && "id" in resource
        ? resource.id
        : undefined;
    if (!HUB_SCOPES.includes(scope as HubSkillAssociationScope)) {
      throw badRequest(`${field}[${index}].scope is not a valid scope.`);
    }
    if (typeof id !== "number" || !Number.isInteger(id)) {
      throw badRequest(`${field}[${index}].resource.id must be a number.`);
    }
    return { scope: scope as HubSkillAssociationScope, id };
  });
};

/**
 * PATCH /hub/agentic/skills/:name/attachments: attaches the visible Skill
 * to `add` and detaches it from `remove`, all or nothing (the whole body is
 * checked first). An `add` already attached, or a `remove` not attached or
 * of an entity that no longer exists, changes nothing; an unknown entity in
 * `add` is a 404.
 */
export const patchSkillAttachments = (skillId: EntityId, input: unknown) => {
  const skill = db.skills.find(({ id }) => id === skillId);
  if (!skill) throw notFound(`Skill "${skillId}" not found.`);
  const body = asBody(input);
  const add = attachmentRefs(body, "add").map((ref) => {
    const name = findHubResourceName(ref.scope, ref.id);
    if (name == null) throw notFound(`${ref.scope} "${ref.id}" not found.`);
    return { ...ref, name };
  });
  const remove = attachmentRefs(body, "remove");
  const matches =
    (ref: { scope: HubSkillAssociationScope; id: number }) =>
    (association: StoredSkill["associations"][number]) =>
      association.scope === ref.scope && association.resource.id === ref.id;
  remove.forEach((ref) => {
    skill.associations = skill.associations.filter((a) => !matches(ref)(a));
  });
  add.forEach((ref) => {
    if (!skill.associations.some(matches(ref))) {
      skill.associations.push({
        scope: ref.scope,
        resource: { id: ref.id, name: ref.name },
      });
    }
  });
};

export { notFound };
