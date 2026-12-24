/**
 * Many reads need the same lists for display names. Reads of one list at the
 * same time share a request; only `finalRead` keeps an answer.
 */
import axios, { isAxiosError } from "axios";

import type { ProviderResource, SkillAttachment } from "../../agentic/proposed";
import * as hub from "../agent-runs";

import { HUB_AGENTIC_PATHS as H, PROPOSED_AGENTIC_PATHS as P } from "./paths";

const inFlight = new Map<string, Promise<unknown>>();

/** `key` must be the whole request, path and query. */
export const sharedList = <T>(key: string, load: () => Promise<T>) => {
  const pending = inFlight.get(key) as Promise<T> | undefined;
  if (pending != null) return pending;
  const request = load().finally(() => {
    if (inFlight.get(key) === request) inFlight.delete(key);
  });
  inFlight.set(key, request);
  return request;
};

const MAX_FINAL_READS = 1000;

const finalReads = new Map<string, unknown>();

/**
 * Keeps an answer that cannot change any more, such as an agent run that ended.
 */
export const finalRead = async <T>(
  key: string,
  load: () => Promise<T>,
  isFinal: (value: T) => boolean
): Promise<T> => {
  if (finalReads.has(key)) return finalReads.get(key) as T;
  const value = await load();
  if (isFinal(value)) {
    finalReads.set(key, value);
    if (finalReads.size > MAX_FINAL_READS) {
      finalReads.delete(finalReads.keys().next().value as string);
    }
  }
  return value;
};

/**
 * Undefined when it cannot be read: the page then shows ids instead of failing.
 */
export const joinedList = <T>(read: () => Promise<T>) =>
  read().catch((): T | undefined => undefined);

/** A read that began before a write can answer with what the write replaced. */
export const resetSharedLists = () => {
  inFlight.clear();
  finalReads.clear();
};

export const readAgents = () =>
  sharedList(`${H.agents}?filter=managed:true`, hub.getAgents);

/**
 * Also the agents the Agents list leaves out (kubectl, GitOps), for delete
 * checks, usage and the stages of plans.
 */
export const readAllAgents = () => sharedList(H.agents, hub.getAllAgents);

export const readSkillCards = () => sharedList(H.skills, hub.getSkillCards);

export const readSkillCollections = () =>
  sharedList(H.skillCollections, hub.getSkillCollections);

export const readGateways = () => sharedList(H.gateways, hub.getGateways);

export const readProviders = () =>
  sharedList(P.providers, () =>
    axios.get<ProviderResource[]>(P.providers).then(({ data }) => data)
  );

export const readSkillAttachments = () =>
  sharedList(P.skillAttachments, () =>
    axios.get<SkillAttachment[]>(P.skillAttachments).then(({ data }) => data)
  );

/** The setting answers 404 while no default is set. */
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
