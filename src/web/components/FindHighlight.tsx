import { splitByNeedle } from "../lib/find.ts";
import { useApp } from "../state/appContext.tsx";

/** Text with the current Find matches marked. */
export function FindHighlight({ text }: { text: string }) {
  const { findNeedle } = useApp();
  if (!findNeedle) return <>{text}</>;
  return (
    <>
      {splitByNeedle(text, findNeedle).map((part, index) =>
        part.match ? (
          <mark key={index} class="find-mark">
            {part.text}
          </mark>
        ) : (
          part.text
        ),
      )}
    </>
  );
}
