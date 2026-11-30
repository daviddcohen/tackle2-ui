import axios from "axios";

import {
  EntityId,
  ModelProjection,
  ModelRequest,
  WithId,
} from "../../../agentic";

import { AGENTIC_ENDPOINTS, id } from "./paths";

const { models: MODELS } = AGENTIC_ENDPOINTS;

// ---------------------------------------------------------------------------
// Models. Real backend: exists for reads, update and delete; create is
// partial. `/hub/agentic/gateways` (Gateway CRD): `model` maps to
// `spec.model.name`, `credential` to `spec.credentialRef` (a k8s Secret, not
// a Hub identity; the CRD also requires `spec.model.contextWindow`, which the
// form lacks), verification to the Ready condition (`toVerificationStatus`).
// The organization default (`isOrganizationDefault`, PUT `/default`) is
// missing.
// ---------------------------------------------------------------------------

export const getModels = () =>
  axios.get<ModelProjection[]>(MODELS).then(({ data }) => data);

export const getModelById = (modelId: EntityId) =>
  axios
    .get<ModelProjection>(`${MODELS}/${id(modelId)}`)
    .then(({ data }) => data);

export const createModel = (request: ModelRequest) =>
  axios.post<ModelProjection>(MODELS, request).then(({ data }) => data);

export const updateModel = ({
  id: modelId,
  ...request
}: WithId<ModelRequest>) =>
  axios.put<void>(`${MODELS}/${id(modelId)}`, request).then(() => undefined);

export const setDefaultModel = (modelId: EntityId) =>
  axios
    .put<ModelProjection>(`${MODELS}/${id(modelId)}/default`)
    .then(({ data }) => data);

export const deleteModel = (modelId: EntityId) =>
  axios.delete<void>(`${MODELS}/${id(modelId)}`).then(() => undefined);
