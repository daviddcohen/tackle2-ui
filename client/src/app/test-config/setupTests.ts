// init @testing-library
import { TextEncoder } from "node:util";

import type { ReactNode } from "react";
import "@testing-library/jest-dom";
import { configure } from "@testing-library/react";

import { server } from "@mocks/server";

// initialize libraries like is done in ../../index.tsx
import "@app/dayjs";
import "@app/yup";

import { resetCapabilities } from "./capabilities";

// React Router initializes a TextEncoder when the module loads; jsdom lacks it.
globalThis.TextEncoder = TextEncoder;

// On a busy machine a page can take longer than the default 1 second to show
// what a test waits for.
configure({ reactStrictMode: true, asyncUtilTimeout: 5000 });

// Every agentic capability is on, as against the development mock; a test
// sees the real-Hub state of a feature with `withCapabilities()`.
resetCapabilities();
beforeEach(() => resetCapabilities());

// Mock the auth module so tests don't need a real OIDC provider.
// useAuth returns a fully-authenticated state with allScopesGranted: true by default
// so all scope gates pass. Override per-test with jest.spyOn(authModule, "useAuth").mockReturnValue(...)
jest.mock("@app/auth", () => {
  const actual = jest.requireActual("@app/auth");
  return {
    ...actual,
    useAuth: () => ({
      isLoaded: true,
      isAuthenticated: true,
      username: "test-user",
      scopes: new Set<string>(),
      allScopesGranted: true,
      signIn: jest.fn(),
      signOut: jest.fn(),
      manageAccount: jest.fn(),
    }),
  };
});

// Also mock react-oidc-context so any component that calls useAuth from
// react-oidc-context directly doesn't blow up without a provider.
jest.mock("react-oidc-context", () => ({
  useAuth: () => ({
    isLoading: false,
    isAuthenticated: true,
    user: null,
    error: undefined,
    signinRedirect: jest.fn(),
    signoutRedirect: jest.fn(),
  }),
  // useAutoSignin is called inside AuthReadyGate; no-op in tests.
  useAutoSignin: () => ({
    isLoading: false,
    isAuthenticated: true,
    error: undefined,
  }),
  // hasAuthParams checks the URL for OIDC callback params; always false in tests.
  hasAuthParams: () => false,
  AuthProvider: ({ children }: { children: ReactNode }) => children,
}));

// PatternFly Chatbot's messages load their Markdown renderer on demand, and
// it is built on ESM-only packages (react-markdown, remark, rehype) that Jest
// does not transform. Only that module is replaced (by its resolved path:
// the package's exports map hides it from a package path), with a stand-in
// that shows the Markdown source (chatbot-markdown-renderer.tsx).
jest.mock(
  jest
    .requireActual<typeof import("node:path")>("node:path")
    .join(
      jest
        .requireActual<typeof import("node:path")>("node:path")
        .dirname(require.resolve("@patternfly/chatbot")),
      "MarkdownContent/MarkdownRenderer.js"
    ),
  () => jest.requireActual("@app/test-config/chatbot-markdown-renderer")
);

jest.mock("react-router", () => ({
  ...jest.requireActual("react-router"),
  useLocation: () => ({
    pathname: "localhost:3000/example/path",
  }),
}));

beforeAll(() => server.listen());
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

// Uncomment the following to see request logging in the console:

// server.events.on("request:start", ({ request }) => {
//   console.log(`Handling a request to ${request.url}`);
// });

// server.events.on("request:match", ({ request }) => {
//   console.log(`Request to ${request.url} was matched with a handler`);
// });

server.events.on("request:unhandled", ({ request }) => {
  console.warn(`Request to ${request.url} was not handled`);
});
