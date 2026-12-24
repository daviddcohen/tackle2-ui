import * as React from "react";
import { Link, To } from "react-router";

/**
 * `<Trans>` parses names in `values` as markup, so a name goes in as a prop of
 * this component. It is not a child, because `<Trans>` remounts elements with
 * children on every render.
 */
export const TransText: React.FC<{ text?: string }> = ({ text }) => (
  <span>{text}</span>
);

export const TransLink: React.FC<{ to: To; text: string }> = ({ to, text }) => (
  <Link to={to}>{text}</Link>
);
