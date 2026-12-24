import { Application } from "@app/api/models";

/**
 * The mock inventory: 13 of the fixture applications (one or more per
 * archetype), plus any application created during the session. Every
 * application that appears in a seeded plan run is part of it. In the
 * configured world, start 7 has only Batch Settlement (14), so that Branch
 * Operations (13) is free to start.
 */
export const PORTFOLIO_APPLICATION_IDS: readonly number[] = [
  1, 2, 3, 4, 5, 7, 8, 12, 13, 14, 15, 16, 18,
];

/** Applications created in the session get ids >= 1000 (see applications.ts). */
const FIRST_SESSION_APPLICATION_ID = 1000;

/**
 * Whether the inventory shows the application. The other fixture
 * applications exist only as records, so no read lists them: not the
 * inventory, an archetype's members or a skill's attachments.
 */
export const isInPortfolio = (applicationId: number) =>
  PORTFOLIO_APPLICATION_IDS.includes(applicationId) ||
  applicationId >= FIRST_SESSION_APPLICATION_ID;

export const selectPortfolio = <T extends Application>(
  applications: T[]
): T[] => applications.filter(({ id }) => isInPortfolio(id));
