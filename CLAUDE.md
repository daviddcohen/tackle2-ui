# tackle2-ui

Konveyor UI -- React + PatternFly frontend for the application modernization platform.

## Context Files

- [AGENTS.md](AGENTS.md) -- Directory structure, review checklist, dependencies
- [ARCHITECTURE.md](ARCHITECTURE.md) -- System design, data flow, deployment
- [CONTRIBUTING.md](CONTRIBUTING.md) -- Coding standards, PR process, testing

Conventions: see [.cursor/rules/tackle2-ui.mdc](.cursor/rules/tackle2-ui.mdc) or [AGENTS.md](AGENTS.md) for the full list.

## Key Rules

- Use `id != null` for ID checks, never truthy (`if (id)`)
- File names use kebab-case
- All user-facing strings go through `react-i18next` (`useTranslation` hook)
- Import order: react -> external -> @patternfly -> @konveyor-ui/@app -> relative

## AI Principles

1. **Think before coding** — state assumptions, ask when uncertain, suggest simpler approaches
2. **Simplicity first** — minimum code that solves the problem, no speculative features or abstractions
3. **Surgical changes** — touch only what the task requires, match existing style, don't refactor uninvited
4. **Goal-driven execution** — define success criteria upfront, verify each step before moving on

## Commands

```bash
npm run start:dev      # Dev server (port 9000) against a real Hub, with port forwarding
AGENTIC_ENABLED=true npm run start:dev            # With the agentic UI, against a real Hub (MOCK unset)
MOCK=stub AUTH_REQUIRED=false npm run start:dev   # Mock mode: mock data, no Hub needed
npm run test           # Unit tests (Jest)
npm run lint           # ESLint
npm run format:check   # Prettier check
```

## Agentic migration (this branch)

This branch adds the agentic migration UI on top of tackle2-ui. It runs against a real Hub's agentic routes: `AGENTIC_ENABLED=true npm run start:dev` with `MOCK` unset. Features the Hub does not serve yet stay off (`capabilities.ts`). An optional mock mode serves the agentic API with MSW for development without a Hub: `MOCK=stub AUTH_REQUIRED=false npm run start:dev` (`AGENTIC_ENABLED` defaults on when `MOCK` stubs the agentic endpoints, and every capability is on). In mock mode, choose the data set with `?mockWorld=<scenario|loading|apiError>&mockStage=<n>` on any page and the role in the masthead's masquerade panel (development bundles only).

- `docs/agentic-handoff.md` -- production readiness and backend hand-off: what works on today's Hub, one row per capability, the proposed contract, RBAC, CRD field mapping, mock and test infrastructure (adapters in `client/src/app/agentic/adapters/`)
- `docs/navigation-context-handoff.md` -- breadcrumb / navigation context contract
- `client/src/app/agentic/capabilities.ts` -- the gate for features ahead of the backend; each key names the backend piece it waits on

End-to-end specs: `npm run test:e2e:mock` (Playwright, `e2e/`).

Context:

- Scope: a configuration plane (agents, skills, models, workflows) and an execution plane (migration runs)
- Upstream ships a dev-preview agentic console from [konveyor/tackle2-ui#3546](https://github.com/konveyor/tackle2-ui/pull/3546); this work redesigns the UI. On this branch the agentic UI replaces that dev-preview console and keeps upstream's contract types and ACP client, in `client/src/app/api/agentic/` and `client/src/app/api/rest/agent-runs.ts`.
- Related repo: [konveyor/agentic-controller](https://github.com/konveyor/agentic-controller) (backend controller)
