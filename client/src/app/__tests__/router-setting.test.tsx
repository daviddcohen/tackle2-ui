import { useContext } from "react";
import { MemoryRouter, UNSAFE_NavigationContext } from "react-router";

import { render } from "@app/test-config/test-utils";

import App from "../App";

const mockAppRouter = jest.fn((_props: { useTransitions?: boolean }) => null);
jest.mock("react-router", () => ({
  ...jest.requireActual("react-router"),
  BrowserRouter: (props: { useTransitions?: boolean }) => mockAppRouter(props),
}));

// The tests' routers take the setting from __mocks__/react-router.js: if the
// app's changes, that file has to follow.
it("runs the tests' routers with the app's transition setting", () => {
  render(<App />);
  const [{ useTransitions: ofApp }] = mockAppRouter.mock.calls[0];

  const recordOfTests = jest.fn();
  const Probe = () => {
    recordOfTests(useContext(UNSAFE_NavigationContext).useTransitions);
    return null;
  };
  render(
    <MemoryRouter>
      <Probe />
    </MemoryRouter>
  );

  expect(ofApp).toBe(false);
  expect(recordOfTests).toHaveBeenLastCalledWith(ofApp);
});
