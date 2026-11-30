import {
  type CapabilityKey,
  type ProposedCapabilities,
  capabilities,
} from "@app/agentic/capabilities";

// App code reads the map as readonly; tests write through this view.
const writable: ProposedCapabilities = capabilities;

// The proposed keys are the plain values; derived entries are getters.
const proposedKeys = Object.entries(
  Object.getOwnPropertyDescriptors(capabilities)
)
  .filter(([, descriptor]) => "value" in descriptor)
  .map(([key]) => key as CapabilityKey);

/**
 * Switches every capability on, as against the development mock. setupTests
 * calls it before the test modules load and again before each test, so
 * every test starts with every capability on.
 */
export const resetCapabilities = () => {
  for (const key of proposedKeys) {
    writable[key] = true;
  }
};

/**
 * Overrides capabilities for the current test, for example
 * `withCapabilities({ providers: false })` to see the real-Hub state of a
 * feature. Call it in the test or in a `beforeEach`; the next test starts
 * with every capability on again. Route tables are built at module load, so
 * they do not see overrides; the sidebar reads capabilities in render.
 */
export const withCapabilities = (overrides: Partial<ProposedCapabilities>) => {
  Object.assign(writable, overrides);
};

/**
 * Switches every proposed capability off for the current test: what a Hub
 * serves today.
 */
export const withoutCapabilities = () => {
  for (const key of proposedKeys) {
    writable[key] = false;
  }
};
