/**
 * Removes the escape sequences of a terminal, such as colors and cursor moves.
 */
// In order: colors and cursor moves (CSI), titles and links (OSC), character
// sets, and other sequences of two characters.
export const ANSI =
  // eslint-disable-next-line no-control-regex
  /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[%(-/][0-~]|\u001b[@-Z\\-_]/g;

export const stripAnsi = (text: string) => text.replace(ANSI, "");
