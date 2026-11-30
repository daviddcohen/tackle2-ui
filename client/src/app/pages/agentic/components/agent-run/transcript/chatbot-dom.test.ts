import timestampStyles from "@patternfly/react-styles/css/components/Timestamp/timestamp";

import { messageTimestampOf, toggleButtonOf } from "./chatbot-dom";

/** Markup in the shape the chatbot renders, from the same style module. */
const fixture = (html: string) => {
  const root = document.createElement("div");
  root.innerHTML = html;
  return root;
};

describe("chatbot DOM helpers", () => {
  it("find the toggle button around a toggle's content", () => {
    const root = fixture(
      `<button id="toggle"><span><span id="title">Read pom.xml</span></span></button>`
    );
    expect(toggleButtonOf(root.querySelector("#title"))?.id).toBe("toggle");
    expect(toggleButtonOf(root)).toBeNull();
    expect(toggleButtonOf(null)).toBeNull();
  });

  it("find the timestamp inside a message", () => {
    const root = fixture(
      `<section><span class="${timestampStyles.timestamp}" id="time">10:00</span></section>`
    );
    expect(messageTimestampOf(root.querySelector("section"))?.id).toBe("time");
    expect(messageTimestampOf(fixture("<section></section>"))).toBeNull();
    expect(messageTimestampOf(null)).toBeNull();
  });
});
