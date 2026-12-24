import { HttpResponse, http } from "msw/http";
import type { SetupServer } from "msw/node";

import { hold } from "./held";

/**
 * From now on every read of the list at `path` hangs until the test ends
 * ("slow") or is refused ("failed"). The reads of one object by name, and
 * the writes, stay as stubbed.
 */
export const stopListReads = (
  server: SetupServer,
  path: string,
  how: "slow" | "failed"
) => {
  const { released } = hold();
  server.use(
    http.get(path, async () => {
      // A client error is not retried, so the page shows it at once.
      if (how === "failed") return new HttpResponse(null, { status: 403 });
      await released;
      return undefined;
    })
  );
};
