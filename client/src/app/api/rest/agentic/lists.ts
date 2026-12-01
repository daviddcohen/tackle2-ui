/**
 * Shared list reads. Agentic CRDs reference each other by `metadata.name`,
 * so a read that shows a reference's display name also reads the referenced
 * list (an Agent's skills read `/skills`). When a page loads several groups
 * at once, those reads coincide: `sharedList` makes concurrent reads of the
 * same list one request. It keeps nothing once the request settles, and a
 * write forgets the reads in flight (`invalidateAgentic`), so a refetch
 * after a write always asks the Hub again.
 */
import axios, { isAxiosError } from "axios";

import type { ProviderResource, SkillAttachment } from "../../agentic/proposed";
import * as hub from "../agent-runs";

import { HUB_AGENTIC_PATHS as H, PROPOSED_AGENTIC_PATHS as P } from "./paths";

const inFlight = new Map<string, Promise<unknown>>();

/**
 * Reads `key` with `load`, joining a read of the same key that is still in
 * flight. `key` must identify the request completely (path and query).
 */
export const sharedList = <T>(key: string, load: () => Promise<T>) => {
  const pending = inFlight.get(key) as Promise<T> | undefined;
  if (pending != null) return pending;
  const request = load().finally(() => {
    if (inFlight.get(key) === request) inFlight.delete(key);
  });
  inFlight.set(key, request);
  return request;
};

/**
 * A referenced list for display names: undefined when it cannot be read, so
 * a failed join shows reference ids instead of failing the primary read.
 */
export const joinedList = <T>(read: () => Promise<T>) =>
  read().catch((): T | undefined => undefined);

/**
 * Forgets reads in flight, so the next read asks the Hub again. A write
 * calls it before its refetches (a read that began before the write settled
 * can answer with what the write replaced), and tests whose held requests
 * never settle (`stubAgenticPending`) call it so the next test does not join
 * them.
 */
export const resetSharedLists = () => inFlight.clear();

// The lists the configuration groups read and join.

export const readAgents = () =>
  sharedList(`${H.agents}?filter=managed:true`, hub.getAgents);

/**
 * Every Agent, unfiltered, for the checks that must count the Agents the
 * Agents list leaves out (applied with kubectl or GitOps): a Model's usage,
 * Delete check and edit warning (`getAgentModelUses`), and the delete
 * checks and edit warnings of skills and skill collections
 * (`getAgentSkillUses`).
 */
export const readAllAgents = () => sharedList(H.agents, hub.getAllAgents);

export const readSkillCards = () => sharedList(H.skills, hub.getSkillCards);

export const readSkillCollections = () =>
  sharedList(H.skillCollections, hub.getSkillCollections);

export const readGateways = () => sharedList(H.gateways, hub.getGateways);

/** Providers (`providers`). */
export const readProviders = () =>
  sharedList(P.providers, () =>
    axios.get<ProviderResource[]>(P.providers).then(({ data }) => data)
  );

/** Every Hub-scope skill attachment (`hubScopeSkills`). */
export const readSkillAttachments = () =>
  sharedList(P.skillAttachments, () =>
    axios.get<SkillAttachment[]>(P.skillAttachments).then(({ data }) => data)
  );

/**
 * The organization default Gateway's name (`defaultModel`); undefined while
 * none is set (the setting answers 404).
 */
export const readDefaultGateway = () =>
  sharedList(P.defaultGateway, () =>
    axios
      .get<string>(P.defaultGateway)
      .then(({ data }) =>
        typeof data === "string" && data !== "" ? data : undefined
      )
      .catch((error: unknown) => {
        if (isAxiosError(error) && error.response?.status === 404) {
          return undefined;
        }
        throw error;
      })
  );
