/**
 * What the agentic CRDs refuse of a `spec`, one function per kind, from the
 * markers in konveyor/agentic-controller `api/v1alpha1/*_types.go`. Each
 * returns the causes in the API server's words, which `hubResourceHandlers`
 * answers as the Kubernetes Invalid error the Hub passes on (a 500).
 *
 * The Hub decodes a body into Go types and writes it on from those, so a
 * string that is missing arrives empty, and an empty optional field does
 * not arrive at all: `source: ""` is no source.
 *
 * Not checked, as no client of this mock writes them: the patterns of
 * `gitConfig` and `maxCost`, an AgentRun's `gitConfig` with one of its two
 * fields, a value twice in `tags` or `tiers`, `fileMounts` and the seconds
 * of a run.
 */
import { MockHttpError } from "../db";

type Fields = Record<string, unknown>;

/** The decoder's refusal of a JSON value of another type, less Go's names. */
const wrongType = (path: string, value: unknown, type: string) =>
  new MockHttpError(
    400,
    `json: cannot unmarshal ${Array.isArray(value) ? "array" : typeof value} into Go struct field ${path} of type ${type}`
  );

const text = (path: string, value: unknown): string => {
  if (value == null) return "";
  if (typeof value !== "string") throw wrongType(path, value, "string");
  return value;
};

const fields = (path: string, value: unknown): Fields => {
  if (value == null) return {};
  if (typeof value !== "object" || Array.isArray(value)) {
    throw wrongType(path, value, "object");
  }
  return value as Fields;
};

/** The items of a list, each with its path. */
const items = (path: string, value: unknown): [string, Fields][] => {
  if (value == null) return [];
  if (!Array.isArray(value)) throw wrongType(path, value, "array");
  return value.map((item: unknown, index) => {
    const itemPath = `${path}[${index}]`;
    return [itemPath, fields(itemPath, item)];
  });
};

/** How many of `names` have a value. */
const countSet = (path: string, spec: Fields, names: string[]) =>
  names.filter((name) => text(`${path}.${name}`, spec[name]) !== "").length;

const rule = (isBroken: boolean, path: string, detail: string) =>
  isBroken ? [`${path}: Invalid value: ${detail}`] : [];

const minLength = (path: string, value: unknown) =>
  rule(
    text(path, value) === "",
    path,
    `"": ${path} in body should be at least 1 chars long`
  );

const minimum = (path: string, value: unknown, min: number) => {
  if (value != null && typeof value !== "number") {
    throw wrongType(path, value, "int");
  }
  const number = value ?? 0;
  return rule(
    number < min,
    path,
    `${number}: ${path} in body should be greater than or equal to ${min}`
  );
};

const pattern = (path: string, value: unknown, regex: RegExp) =>
  rule(
    !regex.test(text(path, value)),
    path,
    `"${text(path, value)}": ${path} in body should match '${regex.source}'`
  );

const oneOf = (path: string, value: unknown, allowed: string[]) => {
  const given = text(path, value);
  return given === "" || allowed.includes(given)
    ? []
    : [
        `${path}: Unsupported value: "${given}": supported values: ${allowed.map((name) => `"${name}"`).join(", ")}`,
      ];
};

/** A list the CRD keys by `key`: the key is required and named once. */
const keyedList = (
  path: string,
  value: unknown,
  key: string,
  itemCauses: (path: string, item: Fields) => string[] = () => []
): string[] => {
  const entries = items(path, value);
  const keys = entries.map(([itemPath, item]) =>
    text(`${itemPath}.${key}`, item[key])
  );
  return entries.flatMap(([itemPath, item], index) => [
    ...minLength(`${itemPath}.${key}`, item[key]),
    ...itemCauses(itemPath, item),
    ...(keys.indexOf(keys[index]) < index
      ? [
          `${itemPath}: Duplicate value: ${JSON.stringify({ [key]: keys[index] })}`,
        ]
      : []),
  ]);
};

/**
 * The schema's causes, then those of the CRD's CEL rules. The API server
 * leaves the rules out, and says so, while a value is missing, of no known
 * option or too long.
 */
const withRules = (schema: string[], rules: string[]) =>
  schema.some((cause) =>
    /: (Required value|Unsupported value|Too long)/.test(cause)
  )
    ? [
        ...schema,
        "<nil>: Invalid value: null: some validation rules were not checked because the object was invalid; correct the existing errors to complete validation",
      ]
    : [...schema, ...rules];

const SKILL_TYPES = ["skill", "rule"];

export const skillCardCauses = (spec: Fields): string[] =>
  withRules(
    oneOf("spec.type", spec.type, SKILL_TYPES),
    rule(
      countSet("spec", spec, ["image", "source", "inline"]) !== 1,
      "spec",
      "exactly one of image, source, or inline must be set"
    )
  );

export const skillCollectionCauses = (spec: Fields): string[] => {
  const entries = items("spec.skills", spec.skills);
  return withRules(
    [
      ...oneOf("spec.type", spec.type, SKILL_TYPES),
      ...keyedList("spec.skills", spec.skills, "name", (path, entry) =>
        oneOf(`${path}.type`, entry.type, SKILL_TYPES)
      ),
    ],
    [
      ...rule(
        (text("spec.image", spec.image) !== "") === entries.length > 0,
        "spec",
        "set either image or skills, not both"
      ),
      ...entries.flatMap(([path, entry]) =>
        rule(
          countSet(path, entry, ["skillCardRef", "image", "source"]) !== 1,
          path,
          "exactly one of skillCardRef, image, or source must be set"
        )
      ),
    ]
  );
};

/**
 * `isFilled`: the Hub fills the connection (provider, endpoint and
 * credential) from a Provider before it writes, as proposed.
 */
export const gatewayCauses = (spec: Fields, isFilled: boolean): string[] => {
  const model = fields("spec.model", spec.model);
  const credentialRef = fields("spec.credentialRef", spec.credentialRef);
  return [
    ...(isFilled
      ? []
      : [
          ...minLength("spec.provider", spec.provider),
          ...minLength("spec.endpoint", spec.endpoint),
          ...minLength(
            "spec.credentialRef.secretName",
            credentialRef.secretName
          ),
        ]),
    ...minLength("spec.model.name", model.name),
    ...minimum("spec.model.contextWindow", model.contextWindow, 1),
  ];
};

/** `params` as an Agent or a workflow declares them. */
const paramCauses = (value: unknown) =>
  keyedList("spec.params", value, "name", (path, param) => [
    ...(text(`${path}.name`, param.name) !== ""
      ? pattern(`${path}.name`, param.name, /^[a-zA-Z_][a-zA-Z0-9_]*$/)
      : []),
    ...oneOf(`${path}.type`, param.type, ["string", "number", "boolean"]),
  ]);

const paramRuleCauses = (value: unknown) =>
  items("spec.params", value).flatMap(([path, param]) =>
    rule(
      param.required === true && text(`${path}.default`, param.default) !== "",
      path,
      "a parameter with a default value cannot be required"
    )
  );

const executionCauses = (path: string, value: unknown) => {
  const execution = fields(path, value);
  return [
    ...oneOf(`${path}.mode`, execution.mode, ["auto", "approve"]),
    ...(execution.maxTurns != null
      ? minimum(`${path}.maxTurns`, execution.maxTurns, 1)
      : []),
  ];
};

export const agentCauses = (spec: Fields): string[] =>
  withRules(
    [
      ...minLength("spec.image", spec.image),
      ...keyedList("spec.gateways", spec.gateways, "ref"),
      ...keyedList("spec.skillCards", spec.skillCards, "ref"),
      ...keyedList("spec.skillCollections", spec.skillCollections, "ref"),
      ...paramCauses(spec.params),
      ...executionCauses("spec.execution", spec.execution),
    ],
    [
      ...paramRuleCauses(spec.params),
      ...rule(
        spec.gitConfig != null &&
          countSet("spec.gitConfig", fields("spec.gitConfig", spec.gitConfig), [
            "userName",
            "userEmail",
          ]) !== 2,
        "spec.gitConfig",
        "userName and userEmail must both be set"
      ),
    ]
  );

/** A stage name is a label value on its AgentRun. */
const STAGE_NAME_MAX = 63;

export const workflowCauses = (spec: Fields): string[] =>
  withRules(
    [
      ...(spec.stages == null
        ? ["spec.stages: Required value"]
        : rule(
            items("spec.stages", spec.stages).length === 0,
            "spec.stages",
            "0: spec.stages in body should have at least 1 items"
          )),
      ...keyedList("spec.stages", spec.stages, "name", (path, stage) => {
        const name = text(`${path}.name`, stage.name);
        return [
          ...(name.length > STAGE_NAME_MAX
            ? [
                `${path}.name: Too long: may not be more than ${STAGE_NAME_MAX} bytes`,
              ]
            : []),
          ...(name !== ""
            ? pattern(`${path}.name`, name, /^[a-z0-9]([a-z0-9\-.]*[a-z0-9])?$/)
            : []),
          ...minLength(`${path}.agentRef`, stage.agentRef),
          ...executionCauses(`${path}.execution`, stage.execution),
        ];
      }),
      ...paramCauses(spec.params),
    ],
    paramRuleCauses(spec.params)
  );

export const workflowRunCauses = (spec: Fields): string[] => [
  ...minLength("spec.workflowRef", spec.workflowRef),
  ...keyedList("spec.params", spec.params, "name"),
];

export const agentRunCauses = (spec: Fields): string[] =>
  withRules(
    [
      ...minLength("spec.agentRef", spec.agentRef),
      ...keyedList("spec.params", spec.params, "name"),
      ...executionCauses("spec.execution", spec.execution),
      // Proposed (`agentTestRunAddedSkills`): no CRD keys it yet, so a card
      // named twice is taken.
      ...items("spec.skillCards", spec.skillCards).flatMap(([path, card]) =>
        minLength(`${path}.ref`, card.ref)
      ),
    ],
    []
  );
