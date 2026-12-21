import { useState } from "preact/hooks";

/** State remembered in this browser across visits (e.g. a view preference). */
export function useStoredState(
  storageKey: string,
  initial: string,
): [string, (value: string) => void] {
  const [value, setValue] = useState(() => localStorage.getItem(storageKey) ?? initial);
  const store = (next: string) => {
    setValue(next);
    localStorage.setItem(storageKey, next);
  };
  return [value, store];
}
