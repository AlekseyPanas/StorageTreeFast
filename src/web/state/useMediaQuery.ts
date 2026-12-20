import { useEffect, useState } from "preact/hooks";

export const NARROW_SCREEN_QUERY = "(max-width: 900px)";

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** Phones and tablets: Enter should insert a newline rather than send. */
export const IS_TOUCH_DEVICE =
  typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
