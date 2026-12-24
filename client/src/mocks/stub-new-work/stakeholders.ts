import { type HttpHandler, HttpResponse, http } from "msw/http";

import type { Stakeholder } from "@app/api/models";
import { hub } from "@app/api/rest";

/**
 * Stub handlers for the Hub's stakeholders:
 *   https://github.com/konveyor/tackle2-hub/blob/main/internal/api/stakeholder.go
 */
const handlers: HttpHandler[] = [
  http.get(hub`/stakeholders`, () => HttpResponse.json(mockStakeholders)),

  http.get(hub`/stakeholders/:id`, ({ params }) => {
    const id = Number(params.id);
    const stakeholder = mockStakeholders.find((item) => item.id === id);
    return stakeholder != null
      ? HttpResponse.json(stakeholder)
      : HttpResponse.json({ error: "Stakeholder not found" }, { status: 404 });
  }),
];

export const mockStakeholders: Stakeholder[] = [
  {
    id: 1,
    name: "Alex Rivera",
    email: "alex.rivera@example.com",
    jobFunction: { id: 1, name: "Business Analyst" },
    stakeholderGroups: [],
  },
  {
    id: 2,
    name: "Priya Shah",
    email: "priya.shah@example.com",
    jobFunction: { id: 2, name: "Developer" },
    stakeholderGroups: [],
  },
  {
    id: 3,
    name: "Morgan Lee",
    email: "morgan.lee@example.com",
    jobFunction: { id: 3, name: "Architect" },
    stakeholderGroups: [],
  },
];

export default handlers;
