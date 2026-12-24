import { useCallback, useState } from "react";

/**
 * The state of a dialog with a form: `[value, setValue, formKey]`, where
 * `value` is null while closed. React Hook Form reads its default values only
 * on mount, and a closing dialog stays mounted for a moment. Use `formKey` as
 * the form's key, so every opening mounts a new form.
 */
export const useFormModalState = <T>(): [
  T | null,
  (next: T | null) => void,
  number,
] => {
  const [value, setValue] = useState<T | null>(null);
  const [formKey, setFormKey] = useState(0);
  const set = useCallback((next: T | null) => {
    if (next !== null) setFormKey((key) => key + 1);
    setValue(next);
  }, []);
  return [value, set, formKey];
};
