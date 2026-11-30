/**
 * The parts of PatternFly Chatbot's DOM the transcript reads, in one place.
 *
 * Two tooltips need an element the chatbot renders but gives no ref to: the
 * toggle button of a tool call (ExpandableSection inside `ToolResponse`) and
 * the time of a message (the Timestamp inside `Message`, which takes no
 * props; patternfly/chatbot#938). Both are found from an element of ours
 * inside them, and are null until the chatbot has rendered them. Class names
 * come from PatternFly's style modules, never from string literals.
 */
import timestampStyles from "@patternfly/react-styles/css/components/Timestamp/timestamp";

/** The button that holds `content`: a toggle's own content is inside it. */
export const toggleButtonOf = (content: Element | null): HTMLElement | null =>
  content?.closest<HTMLElement>("button") ?? null;

/** The Timestamp that `Message` renders inside `message`. */
export const messageTimestampOf = (
  message: Element | null
): HTMLElement | null =>
  message?.querySelector<HTMLElement>(`.${timestampStyles.timestamp}`) ?? null;
