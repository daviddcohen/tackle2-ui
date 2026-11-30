/** Writes no test expected, reported when the test ends. */
const unexpected: string[] = [];

/** Notes a write the test did not expect: `<group>.<op> <payload>`. */
export const reportUnexpected = (name: string, payload: unknown) => {
  unexpected.push(`${name} ${JSON.stringify(payload)}`);
};

/**
 * Throws when the app sent a write the test did not expect, naming each one,
 * and forgets them. Runs after each test, so such a write fails the test.
 */
export const assertNoUnexpectedAgenticWrites = () => {
  const writes = unexpected.splice(0);
  if (writes.length > 0) {
    throw new Error(
      `Unexpected agentic writes (not expected by recordAgenticWrites):\n${writes.join("\n")}`
    );
  }
};

if (typeof afterEach === "function") {
  afterEach(assertNoUnexpectedAgenticWrites);
}
