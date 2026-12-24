/**
 * Finds two elements that the Chatbot renders without a ref, for their
 * tooltips: the toggle button of a tool call and the time of a message
 * (patternfly/chatbot#938).
 */
import timestampStyles from "@patternfly/react-styles/css/components/Timestamp/timestamp";

export const toggleButtonOf = (content: Element | null): HTMLElement | null =>
  content?.closest<HTMLElement>("button") ?? null;

export const messageTimestampOf = (
  message: Element | null
): HTMLElement | null =>
  message?.querySelector<HTMLElement>(`.${timestampStyles.timestamp}`) ?? null;
