/**
 * Skill helpers shared by the skills pages, the agent designer and the run
 * surfaces. The frontmatter checks mirror upstream agentic-controller
 * `api/skill/frontmatter.go` (fences, allowed fields, limits, trimming); the
 * YAML header is read with js-yaml.
 */

import * as yaml from "js-yaml";

import type { Condition, SkillCardSpec } from "@app/api/agentic/contract";
import {
  RESOURCE_NAME_PATTERN,
  SKILL_RESOLVABLE_CONDITION,
} from "@app/api/agentic/contract";

// ------------------------------------------------------------- conditions

/** The `Ready` condition of a SkillCard / SkillCollection / Agent, if any. */
export function readyCondition(
  conditions?: Condition[]
): Condition | undefined {
  return conditions?.find((c) => c.type === "Ready");
}

/**
 * The `Resolvable` condition of an image SkillCard, if any. Absent on older
 * controllers and on non-image cards (see SKILL_RESOLVABLE_CONDITION).
 */
export function resolvableCondition(
  conditions?: Condition[]
): Condition | undefined {
  return conditions?.find((c) => c.type === SKILL_RESOLVABLE_CONDITION);
}

// ----------------------------------------------------------------- source

/** Which of the exactly-one-of source fields a SkillCard spec sets. */
export type SkillSourceKind = "image" | "source" | "inline";

export function skillSourceKind(
  spec: SkillCardSpec
): SkillSourceKind | undefined {
  if (spec.image) return "image";
  if (spec.source) return "source";
  if (spec.inline) return "inline";
  return undefined;
}

// ------------------------------------------------------------- spec limits

/**
 * Agent Skills naming rule: lowercase letters, digits and single hyphens, no
 * leading/trailing hyphen. Length (≤ 64 code points) is checked separately.
 */
const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SKILL_NAME_MAX_LENGTH = 64;
export const SKILL_DESCRIPTION_MAX_LENGTH = 1024;

/** Markdown or text: the files a skill's content is loaded from. */
export const SKILL_FILE_TYPES = {
  "text/markdown": [".md", ".markdown"],
  "text/plain": [".txt"],
};

/** Each run copies the content into a ConfigMap, which Kubernetes limits to 1 MiB. */
export const MAX_SKILL_FILE_BYTES = 1024 * 1024;

/** The spec's closed set of top-level frontmatter keys. */
export const SKILL_FRONTMATTER_ALLOWED_FIELDS: readonly string[] = [
  "name",
  "description",
  "license",
  "compatibility",
  "metadata",
  "allowed-tools",
];

/** Code points, not UTF-16 units: the spec (and the controller) count characters. */
const charCount = (s: string): number => Array.from(s).length;

// ------------------------------------------------------------ frontmatter

interface SkillFrontmatter {
  name?: string;
  description?: string;
  /** Top-level keys outside the spec's allowed set, sorted. */
  extra: string[];
}

type ParsedSkillMarkdown =
  | { ok: true; frontmatter: SkillFrontmatter; body: string }
  | { ok: false; error: "noFrontmatter" | "unterminatedFrontmatter" }
  /** `line` is the SKILL.md line (1-based) where the YAML stops parsing. */
  | { ok: false; error: "invalidYaml"; line: number };

const FENCE = "---";
const BOM = "\uFEFF";

/** A fence line is exactly `---`; trailing spaces/tabs/CR are tolerated. */
const isFence = (line: string): boolean =>
  line.replace(/[ \t\r]+$/, "") === FENCE;

type FrontmatterSplit =
  | { kind: "ok"; yaml: string; body: string }
  | { kind: "noFrontmatter" | "unterminatedFrontmatter" };

/**
 * Cut the `---` ... `---` header off a SKILL.md. The opening fence must be the
 * very first line (after an optional BOM); the closing fence is the next line
 * that is only `---`, so a `---` inside a quoted value does not end the block.
 */
function splitFrontmatter(md: string): FrontmatterSplit {
  const content = md.startsWith(BOM) ? md.slice(BOM.length) : md;
  const nl = content.indexOf("\n");
  if (nl < 0 || !isFence(content.slice(0, nl)))
    return { kind: "noFrontmatter" };
  const lines = content.slice(nl + 1).split("\n");
  const close = lines.findIndex(isFence);
  if (close < 0) return { kind: "unterminatedFrontmatter" };
  return {
    kind: "ok",
    yaml: lines.slice(0, close).join("\n"),
    // Drop the whole closing-fence line, then any blank lines before the body.
    body: lines
      .slice(close + 1)
      .join("\n")
      .replace(/^[\r\n]+/, ""),
  };
}

/** The opening fence is line 1, so the header's first line is line 2. */
const FIRST_HEADER_LINE = 2;

/**
 * Load the YAML header as a mapping. An empty header is an empty mapping; a
 * header that does not parse, or whose root is not a mapping, is an error at
 * a SKILL.md line, as the controller's Parse fails on it. The core schema
 * keeps dates and other tagged values as plain strings.
 */
function loadYamlMapping(
  header: string
): { ok: true; values: Record<string, unknown> } | { ok: false; line: number } {
  let doc: unknown;
  try {
    doc = yaml.load(header, { schema: yaml.CORE_SCHEMA });
  } catch (err) {
    const mark = (err as yaml.YAMLException).mark;
    return { ok: false, line: FIRST_HEADER_LINE + (mark?.line ?? 0) };
  }
  if (doc == null) return { ok: true, values: {} };
  if (typeof doc !== "object" || Array.isArray(doc))
    return { ok: false, line: FIRST_HEADER_LINE };
  return { ok: true, values: doc as Record<string, unknown> };
}

/**
 * A scalar frontmatter value as the text the controller reads into a string
 * field, trimmed; undefined when absent, empty, null or not a scalar.
 */
const scalarText = (value: unknown): string | undefined => {
  if (
    typeof value !== "string" &&
    typeof value !== "number" &&
    typeof value !== "boolean"
  )
    return undefined;
  const text = String(value).trim();
  return text === "" ? undefined : text;
};

/**
 * Parse a SKILL.md into its frontmatter (name, description, unexpected keys)
 * and body. Name and description are trimmed, as the controller does: a
 * folded scalar keeps a trailing newline that must not reach the agent's
 * skill listing.
 */
export function parseSkillFrontmatter(md: string): ParsedSkillMarkdown {
  const split = splitFrontmatter(md);
  if (split.kind !== "ok") return { ok: false, error: split.kind };
  const loaded = loadYamlMapping(split.yaml);
  if (!loaded.ok) return { ok: false, error: "invalidYaml", line: loaded.line };
  const { values } = loaded;
  return {
    ok: true,
    frontmatter: {
      name: scalarText(values.name),
      description: scalarText(values.description),
      extra: Object.keys(values)
        .filter((k) => !SKILL_FRONTMATTER_ALLOWED_FIELDS.includes(k))
        .sort(),
    },
    body: split.body,
  };
}

/** The resource name a new inline skill takes from its frontmatter, if it is a valid one. */
export function frontmatterResourceName(md: string): string | undefined {
  const parsed = parseSkillFrontmatter(md);
  const name = parsed.ok ? parsed.frontmatter.name : undefined;
  return name != null && RESOURCE_NAME_PATTERN.test(name) ? name : undefined;
}

/** Markdown without its YAML header; content with no (or unclosed) header is returned unchanged. */
export function skillBody(md: string): string {
  const split = splitFrontmatter(md);
  return split.kind === "ok" ? split.body : md;
}

// ------------------------------------------------------------- validation

/** Issue codes render as `t(\`agentic.skills.validation.${code}\`, params)`. */
type SkillValidationCode =
  | "noFrontmatter"
  | "unterminatedFrontmatter"
  | "invalidYamlAt"
  | "noName"
  | "noDescription"
  | "descriptionTooLong"
  | "nameInvalid"
  | "nameTooLong"
  | "unexpectedFields";

interface SkillValidationIssue {
  code: SkillValidationCode;
  params?: Record<string, string | number>;
}

/**
 * The controller's checks (upstream `Frontmatter.Validate` + `ValidName`),
 * reported all at once instead of first-failure. Each one would make the
 * controller mark the card InvalidSkillContent.
 */
export function validateSkillMarkdown(md: string): SkillValidationIssue[] {
  const parsed = parseSkillFrontmatter(md);
  if (!parsed.ok)
    return parsed.error === "invalidYaml"
      ? [{ code: "invalidYamlAt", params: { line: parsed.line } }]
      : [{ code: parsed.error }];

  const errors: SkillValidationIssue[] = [];
  const { name, description, extra } = parsed.frontmatter;

  if (!name) errors.push({ code: "noName" });
  if (!description) errors.push({ code: "noDescription" });
  else if (charCount(description) > SKILL_DESCRIPTION_MAX_LENGTH)
    errors.push({
      code: "descriptionTooLong",
      params: { count: charCount(description) },
    });
  if (name) {
    if (charCount(name) > SKILL_NAME_MAX_LENGTH)
      errors.push({ code: "nameTooLong", params: { count: charCount(name) } });
    if (!SKILL_NAME_PATTERN.test(name))
      errors.push({ code: "nameInvalid", params: { name } });
  }
  if (extra.length > 0)
    errors.push({
      code: "unexpectedFields",
      params: { fields: extra.join(", ") },
    });
  return errors;
}

// --------------------------------------------------------- inline content

/** The controller refuses such content; a save adds the block (`withSkillFrontmatter`). */
export function lacksFrontmatter(md: string): boolean {
  return splitFrontmatter(md).kind === "noFrontmatter";
}

/** The first reason the controller would refuse the content once it is saved. */
export function inlineSkillContentError(
  md: string
): SkillValidationIssue | undefined {
  const content = md.trim();
  if (splitFrontmatter(content).kind === "noFrontmatter") return undefined;
  return validateSkillMarkdown(content)[0];
}

/**
 * The body, when the frontmatter only repeats the skill's own name and
 * description. The form then edits just the body and the save writes the
 * frontmatter again, so the description agents read follows the Description.
 */
export function ownedFrontmatterBody(
  md: string,
  expected: { name: string; description: string }
): string | undefined {
  const split = splitFrontmatter(md);
  if (split.kind !== "ok") return undefined;
  const loaded = loadYamlMapping(split.yaml);
  if (!loaded.ok) return undefined;
  const { values } = loaded;
  const hasComment = split.yaml
    .split("\n")
    .some((line) => line.trim().startsWith("#"));
  const body = split.body.trim();
  const isOwned =
    !hasComment &&
    Object.keys(values).length === 2 &&
    (scalarText(values.name) ?? "") === expected.name.trim() &&
    (scalarText(values.description) ?? "") === expected.description.trim() &&
    // The save adds the block only to content that starts without one.
    body !== "" &&
    splitFrontmatter(body).kind === "noFrontmatter";
  return isOwned ? body : undefined;
}

/**
 * Adds the frontmatter the controller requires to content that has none. The
 * values are quoted, so that YAML never reads one as a number or a boolean.
 */
export function withSkillFrontmatter(
  md: string,
  frontmatter: { name: string; description: string }
): string {
  if (splitFrontmatter(md).kind !== "noFrontmatter") return md;
  return [
    FENCE,
    `name: ${JSON.stringify(frontmatter.name.trim())}`,
    `description: ${JSON.stringify(frontmatter.description.trim())}`,
    FENCE,
    "",
    md,
  ].join("\n");
}
