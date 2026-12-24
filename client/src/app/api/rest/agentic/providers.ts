import axios from "axios";

import {
  AvailableModel,
  EntityId,
  Provider,
  ProviderRequest,
  WithId,
} from "../../../agentic";
import { toProvider, toProviderSpec } from "../../../agentic/adapters";
import { toNewResourceName } from "../../../agentic/resource-names";
import type { ProviderModel, ProviderResource } from "../../agentic/proposed";

import { readProviders } from "./lists";
import { PROPOSED_AGENTIC_PATHS as P, pathOf } from "./paths";

const providerPath = (providerId: EntityId) =>
  pathOf(P.provider, { name: providerId });

export const getProviders = async () => (await readProviders()).map(toProvider);

export const createProvider = async (request: ProviderRequest) =>
  toProvider(
    await axios
      .post<ProviderResource>(P.providers, {
        metadata: { name: toNewResourceName(request.name) },
        spec: toProviderSpec(request),
      })
      .then(({ data }) => data)
  );

export const updateProvider = async ({
  id: providerId,
  ...request
}: WithId<ProviderRequest>): Promise<Provider> => {
  const saved: ProviderResource = {
    metadata: { name: providerId },
    spec: toProviderSpec(request),
  };
  await axios.put<void>(providerPath(providerId), saved);
  return toProvider(saved);
};

export const deleteProvider = (providerId: EntityId) =>
  axios.delete<void>(providerPath(providerId)).then(() => undefined);

export const getAvailableModels = (
  providerId: EntityId
): Promise<AvailableModel[]> =>
  axios
    .get<ProviderModel[]>(pathOf(P.providerModels, { name: providerId }))
    .then(({ data }) =>
      data.map(({ id, displayName, contextWindow }) => ({
        id,
        displayName,
        ...(contextWindow != null ? { contextWindow } : {}),
      }))
    );
