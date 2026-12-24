import { deleteAgent, deleteSkill } from "@app/api/rest/agentic";
import { server } from "@mocks/server";

import {
  assertNoUnexpectedAgenticWrites,
  defaultReply,
  recordAgenticWrites,
} from ".";

// The page tests rest on this: in a group the test records, a write it did not
// expect fails the test.
it("fails a write the test did not expect and names it when the test ends", async () => {
  const agents = recordAgenticWrites(server, "agents", {
    delete: defaultReply,
  });
  recordAgenticWrites(server, "skills", { update: defaultReply });

  await deleteAgent("7");
  expect(agents.delete).toEqual(["7"]);
  expect(() => assertNoUnexpectedAgenticWrites()).not.toThrow();

  await expect(deleteSkill("8")).rejects.toMatchObject({
    response: { status: 500 },
  });
  expect(() => assertNoUnexpectedAgenticWrites()).toThrow(/skills\.delete "8"/);
  // Reported once: the check after this test passes.
  expect(() => assertNoUnexpectedAgenticWrites()).not.toThrow();
});
