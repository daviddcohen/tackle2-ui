import axios from "axios";

import {
  AvailableModel,
  EntityId,
  ProviderRequest,
  WithId,
} from "../../../agentic";
import { toProvider, toProviderSpec } from "../../../agentic/adapters";
import { toNewResourceName } from "../../../agentic/resource-names";
import type { ProviderModel, ProviderResource } from "../../agentic/proposed";

import { FieldPaths, hubCall } from "./errors";
import { readProviders } from "./lists";
import { PROPOSED_AGENTIC_PATHS as P, pathOf } from "./paths";

// ---------------------------------------------------------------------------
// Providers and their models (`providers`, proposed). A Provider is a
// konveyor.io-style resource at `/hub/agentic/providers[/:name]` with the
// semantics of every agentic resource; `spec.displayName` holds its name.
// ---------------------------------------------------------------------------

const PROVIDER_FIELDS: FieldPaths = {
  "spec.displayName": "name",
  "spec.description": "description",
  "spec.type": "providerType",
  "spec.endpoint": "endpoint",
  "spec.identity": "credential",
};

const providerPath = (providerId: EntityId) =>
  pathOf(P.provider, { name: providerId });

export const getProviders = async () =>
  (await hubCall(readProviders)).map(toProvider);

export const createProvider = async (request: ProviderRequest) =>
  toProvider(
    await hubCall(
      () =>
        axios
          .post<ProviderResource>(P.providers, {
            metadata: { name: toNewResourceName(request.name) },
            spec: toProviderSpec(request),
          })
          .then(({ data }) => data),
      PROVIDER_FIELDS
    )
  );

export const updateProvider = ({
  id: providerId,
  ...request
}: WithId<ProviderRequest>) =>
  hubCall(
    () =>
      axios
        .put<void>(providerPath(providerId), {
          metadata: { name: providerId },
          spec: toProviderSpec(request),
        })
        .then(() => undefined),
    PROVIDER_FIELDS
  );

export const deleteProvider = (providerId: EntityId) =>
  hubCall(() =>
    axios.delete<void>(providerPath(providerId)).then(() => undefined)
  );

/** The models the Provider's endpoint offers. */
export const getAvailableModels = (
  providerId: EntityId
): Promise<AvailableModel[]> =>
  hubCall(() =>
    axios
      .get<ProviderModel[]>(pathOf(P.providerModels, { name: providerId }))
      .then(({ data }) =>
        data.map(({ id, displayName }) => ({ id, displayName }))
      )
  );
