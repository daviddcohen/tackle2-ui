/**
 * Names made from a `generateName` prefix, as the Kubernetes API server
 * makes them (`k8s.io/apiserver/pkg/storage/names`): the prefix cut to 58
 * characters, then 5 random characters from an alphabet without vowels
 * (so no word is spelled) and without the digits and letters that are
 * easy to confuse.
 */

/** The characters the API server adds to a `generateName` prefix. */
export const GENERATED_NAME_ALPHABET = "bcdfghjklmnpqrstvwxz2456789";

/** The longest prefix the API server keeps. */
export const GENERATE_NAME_MAX_PREFIX = 58;

/** How many characters the API server adds. */
export const GENERATED_SUFFIX_LENGTH = 5;

/** How many names the API server tries before it answers AlreadyExists. */
const GENERATE_NAME_ATTEMPTS = 8;

/**
 * A name from `prefix`: the prefix cut to 58 characters and 5 characters
 * from `random`, tried again while `exists` says the name is taken, as the
 * API server does (8 times); undefined when every one was taken.
 */
export const generateResourceName = (
  prefix: string,
  exists: (name: string) => boolean,
  random: () => number = Math.random
): string | undefined => {
  const head = prefix.slice(0, GENERATE_NAME_MAX_PREFIX);
  for (let attempt = 0; attempt < GENERATE_NAME_ATTEMPTS; attempt++) {
    const suffix = Array.from(
      { length: GENERATED_SUFFIX_LENGTH },
      () =>
        GENERATED_NAME_ALPHABET[
          Math.floor(random() * GENERATED_NAME_ALPHABET.length)
        ]
    ).join("");
    const name = `${head}${suffix}`;
    if (!exists(name)) return name;
  }
  return undefined;
};
