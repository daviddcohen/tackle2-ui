/* global require, module */

// React Router with the app's setting in every test. App.tsx opts out of the
// router's default, which wraps each change of location in a React transition:
// React then renders it later than other updates, so a page that navigates
// away stays mounted and refetches, for example the item it just deleted.
// A test can still pass `useTransitions` itself.
// `jest.requireActual("react-router")` returns this module too, as the Jest
// config maps the name to it.
const { createElement } = require("react");
const actual = require("react-router-actual");

const withAppSetting = (Router) => {
  const TestRouter = (props) =>
    createElement(Router, { useTransitions: false, ...props });
  TestRouter.displayName = Router.name;
  return TestRouter;
};

module.exports = {
  ...actual,
  BrowserRouter: withAppSetting(actual.BrowserRouter),
  MemoryRouter: withAppSetting(actual.MemoryRouter),
};
