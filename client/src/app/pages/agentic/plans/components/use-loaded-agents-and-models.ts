import { Agent, ModelProjection } from "@app/agentic";
import { useFetchAgents, useFetchModels } from "@app/queries/agentic";

export interface LoadedAgentsAndModels {
  /** The agents once loaded; undefined while loading or after an error. */
  agents: Agent[] | undefined;
  /** The models once loaded; undefined while loading or after an error. */
  models: ModelProjection[] | undefined;
  /** The agents query has not answered yet. */
  isLoadingAgents: boolean;
  /** Either query has not answered yet. */
  isLoading: boolean;
}

/**
 * The agents and models the plan surfaces check stages against. A list
 * that is still loading or failed is undefined, never an empty list: a
 * configuration check or a stage's agent must not read "missing" before the
 * list arrived.
 */
export const useLoadedAgentsAndModels = (): LoadedAgentsAndModels => {
  const {
    agents,
    isLoading: isLoadingAgents,
    fetchError: agentsFetchError,
  } = useFetchAgents();
  const {
    models,
    isLoading: isLoadingModels,
    fetchError: modelsFetchError,
  } = useFetchModels();
  return {
    agents: isLoadingAgents || agentsFetchError != null ? undefined : agents,
    models: isLoadingModels || modelsFetchError != null ? undefined : models,
    isLoadingAgents,
    isLoading: isLoadingAgents || isLoadingModels,
  };
};
