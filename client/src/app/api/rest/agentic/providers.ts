import axios from "axios";

import {
  AvailableModel,
  EntityId,
  Provider,
  ProviderRequest,
  WithId,
} from "../../../agentic";

import { AGENTIC_ENDPOINTS, id } from "./paths";

const { providers: PROVIDERS } = AGENTIC_ENDPOINTS;

// ---------------------------------------------------------------------------
// Providers and available models. Real backend: missing. There is no Provider
// resource; `Gateway.spec.provider` is a free string.
// ---------------------------------------------------------------------------

export const getProviders = () =>
  axios.get<Provider[]>(PROVIDERS).then(({ data }) => data);

export const createProvider = (request: ProviderRequest) =>
  axios.post<Provider>(PROVIDERS, request).then(({ data }) => data);

export const updateProvider = ({
  id: providerId,
  ...request
}: WithId<ProviderRequest>) =>
  axios
    .put<void>(`${PROVIDERS}/${id(providerId)}`, request)
    .then(() => undefined);

export const deleteProvider = (providerId: EntityId) =>
  axios.delete<void>(`${PROVIDERS}/${id(providerId)}`).then(() => undefined);

export const getAvailableModels = (providerId: EntityId) =>
  axios
    .get<AvailableModel[]>(`${PROVIDERS}/${id(providerId)}/available-models`)
    .then(({ data }) => data);
