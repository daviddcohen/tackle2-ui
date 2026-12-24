import { Agent, ModelProjection } from "@app/agentic";
import { useFetchAgents, useFetchModels } from "@app/queries/agentic";

export interface LoadedAgentsAndModels {
  /** Undefined while the agents load or after that failed. */
  agents: Agent[] | undefined;
  /** Undefined while the models load or after that failed. */
  models: ModelProjection[] | undefined;
  isLoadingAgents: boolean;
  isLoading: boolean;
  agentsFetchError: unknown;
  refetchAgents: () => Promise<{ isError: boolean }>;
}

/**
 * A list that is loading or failed is undefined and never empty, so that no
 * stage seems to lack its agent. A failed refresh keeps the list read before.
 */
export const useLoadedAgentsAndModels = (): LoadedAgentsAndModels => {
  const {
    agents,
    isLoading: isLoadingAgents,
    fetchError: agentsError,
    isRefetchError: isAgentsRefreshError,
    refetch: refetchAgents,
  } = useFetchAgents();
  const {
    models,
    isLoading: isLoadingModels,
    fetchError: modelsError,
    isRefetchError: isModelsRefreshError,
  } = useFetchModels();
  const agentsFetchError = isAgentsRefreshError ? null : agentsError;
  const modelsFetchError = isModelsRefreshError ? null : modelsError;
  return {
    agents: isLoadingAgents || agentsFetchError != null ? undefined : agents,
    models: isLoadingModels || modelsFetchError != null ? undefined : models,
    isLoadingAgents,
    isLoading: isLoadingAgents || isLoadingModels,
    agentsFetchError,
    refetchAgents,
  };
};
