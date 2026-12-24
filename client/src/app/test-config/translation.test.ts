import en from "../../../public/locales/en/translation.json";

type Strings = { [key: string]: string | Strings };

const VOID_TAG =
  /<\/?(area|base|br|col|embed|hr|img|input|link|meta|param|source|track|wbr)>/;

const leaves = (node: Strings, prefix = ""): [string, string][] =>
  Object.entries(node).flatMap(([key, value]) =>
    typeof value === "string"
      ? [[`${prefix}${key}`, value] as [string, string]]
      : leaves(value, `${prefix}${key}.`)
  );

it("uses no HTML void element name as a Trans tag", () => {
  // react-i18next renders <link>x</link> as an empty element, then "x".
  const offending = leaves(en as Strings).filter(([, text]) =>
    VOID_TAG.test(text)
  );
  expect(offending).toEqual([]);
});
