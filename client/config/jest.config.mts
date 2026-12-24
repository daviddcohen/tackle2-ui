import { createRequire } from "node:module";
import { dirname } from "node:path";

import type { JestConfigWithTsJest } from "ts-jest";

// For a detailed explanation regarding each configuration property, visit:
// https://jestjs.io/docs/en/configuration.html

const config: JestConfigWithTsJest = {
  // Automatically clear mock calls and instances between every test
  clearMocks: true,

  // Indicates whether the coverage information should be collected while executing the test
  collectCoverage: false,

  // The directory where Jest should output its coverage files
  coverageDirectory: "coverage",

  // Stub out resources and provide handling for tsconfig.json paths
  moduleNameMapper: {
    // stub out files that don't matter for tests
    "\\.(css|less)$": "<rootDir>/__mocks__/styleMock.js",
    "\\.(jpg|jpeg|png|gif|eot|otf|webp|svg|ttf|woff|woff2|mp4|webm|wav|mp3|m4a|aac|oga)$":
      "<rootDir>/__mocks__/fileMock.js",
    "@patternfly/react-icons": "<rootDir>/__mocks__/named-components-stub.js",
    "@patternfly/react-icons/dist/esm/icons/":
      "<rootDir>/__mocks__/fileMock.js",
    // deep imports of PF internals (ControlledFormFieldGroupExpandable): use the CommonJS build
    "^@patternfly/react-core/dist/esm/(.*)$":
      "@patternfly/react-core/dist/js/$1",
    // the log viewer's class names (run observability): the CommonJS build
    "^@patternfly/react-log-viewer/dist/esm/(.*)$":
      "@patternfly/react-log-viewer/dist/js/$1",

    // other mocks
    "^react-i18next-actual$": dirname(
      createRequire(import.meta.url).resolve("react-i18next/package.json")
    ),
    "react-i18next": "<rootDir>/__mocks__/react-i18next.js",
    "^react-router$": "<rootDir>/__mocks__/react-router.js",
    "^react-router-actual$": dirname(
      createRequire(import.meta.url).resolve("react-router/package.json")
    ),

    // match the paths in tsconfig.json
    "^@app/(.*)": "<rootDir>/src/app/$1",
    "^@mocks/(.*)$": "<rootDir>/src/mocks/$1",
  },

  // A list of paths to directories that Jest should use to search for files
  roots: ["<rootDir>/src"],

  // MSW answers through Node sockets, which need process.nextTick: a test on
  // fake timers leaves it real, so its requests are still answered
  fakeTimers: { doNotFake: ["nextTick"] },

  // MSW 3 leaves the native handle of each mocked socket open, which keeps the
  // test file's window in memory: replace a worker that has grown past this
  workerIdleMemoryLimit: "1GB",

  // A test that fills in a whole dialog can take longer than the default 5
  // seconds on a busy machine
  testTimeout: 30000,

  // The test environment that will be used for testing
  testEnvironment: "jest-fixed-jsdom",

  // The pattern or patterns Jest uses to find test files
  testMatch: ["<rootDir>/src/**/*.{test,spec}.{js,jsx,ts,tsx}"],

  // Process js/jsx/mjs/mjsx/ts/tsx/mts/mtsx with `ts-jest`
  transform: {
    "^.+\\.xsd$": "<rootDir>/__mocks__/raw-loader.js",
    "^.+\\.[cm]?[jt]sx?$": "<rootDir>/config/esm-transformer.cjs",
  },
  transformIgnorePatterns: [
    // process esm only modules (unist-util-*: PatternFly Chatbot's Message)
    "node_modules/(?!(react-error-boundary|lodash-es|unist-util-[a-z-]+|msw|@mswjs|@msw|@open-draft|until-async|rettime|outvariant|headers-polyfill|is-node-process|cookie|tough-cookie)/)",
  ],

  // Code to set up the testing framework before each test file in the suite is executed
  setupFilesAfterEnv: ["<rootDir>/src/app/test-config/setupTests.ts"],
};

export default config;
