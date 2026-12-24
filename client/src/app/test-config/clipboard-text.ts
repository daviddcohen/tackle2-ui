/**
 * The text user-event's clipboard holds. Its own `readText` reads through
 * jsdom's FileReader, which refuses the Node Blob the Jest environment has.
 */
export const clipboardText = async (): Promise<string> => {
  const [item] = await navigator.clipboard.read();
  return (await item.getType("text/plain")).text();
};
