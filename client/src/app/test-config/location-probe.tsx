import * as React from "react";
import {
  type Location,
  type NavigationType,
  useLocation,
  useNavigationType,
} from "react-router-dom";

/**
 * A component that renders nothing and records the router's current location
 * and how it was reached, for tests that assert where a navigation went. Tests
 * that use it unmock react-router-dom, whose `useLocation` setupTests stubs.
 */
export const createLocationProbe = () => {
  const recorded: { location?: Location; action?: NavigationType } = {};
  const LocationProbe: React.FC = () => {
    const location = useLocation();
    const action = useNavigationType();
    React.useEffect(() => {
      recorded.location = location;
      recorded.action = action;
    }, [location, action]);
    return null;
  };
  return {
    LocationProbe,
    location: () => {
      if (recorded.location == null) {
        throw new Error("LocationProbe has not rendered");
      }
      return recorded.location;
    },
    action: () => recorded.action,
  };
};
