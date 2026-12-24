import axios from "axios";
import { HttpResponse, http } from "msw/http";

import { server } from "@mocks/server";

// The app installs it at its start (`index.tsx`).
import "./fresh-reads";
import { HUB_AGENTIC_PATHS as H, PROPOSED_AGENTIC_PATHS as P } from "./paths";

// Else the browser may answer the read after a save from its cache.
it("asks the Hub itself on every agentic read the app sends", async () => {
  const sent: (string | null)[] = [];
  const read = [H.gateways, P.defaultGateway];
  server.use(
    ...read.map((path) =>
      http.get(path, ({ request }) => {
        sent.push(request.headers.get("cache-control"));
        return HttpResponse.json([]);
      })
    )
  );
  for (const path of read) await axios.get(path);
  expect(sent).toEqual(["no-cache", "no-cache"]);
});
