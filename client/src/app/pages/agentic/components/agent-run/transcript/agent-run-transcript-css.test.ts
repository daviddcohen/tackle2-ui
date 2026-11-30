import * as fs from "node:fs";
import * as path from "node:path";

import avatarStyles from "@patternfly/react-styles/css/components/Avatar/avatar";
import buttonStyles from "@patternfly/react-styles/css/components/Button/button";
import expandableSectionStyles from "@patternfly/react-styles/css/components/ExpandableSection/expandable-section";
import timestampStyles from "@patternfly/react-styles/css/components/Timestamp/timestamp";

import { TRANSCRIPT_CLASS } from "./transcript-items";

/**
 * agent-run-transcript.css is plain CSS, so it names PatternFly's classes as
 * literals where the components use style modules. This keeps the two the
 * same: a PatternFly or Chatbot bump that renames a class fails here instead
 * of silently dropping a rule.
 */
const css = fs.readFileSync(
  path.join(__dirname, "agent-run-transcript.css"),
  "utf8"
);
const classesIn = (text: string) =>
  new Set(
    Array.from(
      text.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/\.([a-zA-Z][\w-]*)/g),
      (match) => match[1]
    )
  );

const chatbotCss = fs.readFileSync(
  path.join(
    path.dirname(require.resolve("@patternfly/chatbot")),
    "../css/main.css"
  ),
  "utf8"
);

/** The PatternFly classes the rules name, as the style modules have them. */
const PATTERNFLY_CLASSES = new Set([
  avatarStyles.avatar,
  avatarStyles.modifiers.sm,
  avatarStyles.modifiers.md,
  avatarStyles.modifiers.lg,
  avatarStyles.modifiers.xl,
  // ExpandableSection builds its toggle's class from the module's block.
  `${expandableSectionStyles.expandableSection}__toggle`,
  buttonStyles.button,
  buttonStyles.buttonText,
  timestampStyles.timestamp,
]);

describe("agent-run-transcript.css", () => {
  const used = Array.from(classesIn(css));

  it("scopes its rules to the transcript", () => {
    expect(used).toContain(TRANSCRIPT_CLASS);
  });

  it("names PatternFly classes as the style modules do", () => {
    const patternfly = used.filter(
      (name) => name.startsWith("pf-v") || name.startsWith("pf-m-")
    );
    expect(patternfly.length).toBeGreaterThan(0);
    patternfly.forEach((name) => expect(PATTERNFLY_CLASSES).toContain(name));
  });

  it("names Chatbot classes the Chatbot's own CSS defines", () => {
    // The Chatbot has no style modules; its stylesheet is the reference.
    const chatbot = used.filter((name) => name.startsWith("pf-chatbot"));
    const defined = classesIn(chatbotCss);
    expect(chatbot.length).toBeGreaterThan(0);
    chatbot.forEach((name) => expect(defined).toContain(name));
  });

  it("names no other class", () => {
    expect(
      used.filter(
        (name) =>
          !name.startsWith("pf-v") &&
          !name.startsWith("pf-m-") &&
          !name.startsWith("pf-chatbot") &&
          !name.startsWith(TRANSCRIPT_CLASS)
      )
    ).toEqual([]);
  });
});
