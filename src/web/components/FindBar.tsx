import { useEffect, useRef, useState } from "preact/hooks";
import { useApp } from "../state/appContext.tsx";

/** Views mark each matching row, tile or tree line with this attribute. */
const MATCH_SELECTOR = ".main-view [data-find-match]";
const CURRENT_CLASS = "find-current";

/**
 * Find within the shown items, like Ctrl+F: it counts the marked matches, jumps to the
 * first one when the text changes, and cycles with ‹ › (or Enter / Shift+Enter).
 * Between jumps the user scrolls freely. Matches are read from the page in display
 * order, so the same box works for the table, the tiles and the tree.
 */
export function FindBar() {
  const { findQuery, setFindQuery, findNeedle, activeTab } = useApp();
  const [count, setCount] = useState(0);
  const [index, setIndex] = useState(0);
  const indexRef = useRef(0);
  indexRef.current = index;

  // New text (or another view): wait for the views to mark matches, then jump to the first.
  useEffect(() => {
    setIndex(0);
    if (!findNeedle) {
      setCount(0);
      markCurrent(null);
      return;
    }
    const frame = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const matches = matchElements();
        setCount(matches.length);
        markCurrent(matches[0] ?? null, true);
      }),
    );
    return () => cancelAnimationFrame(frame);
  }, [findNeedle, activeTab]);

  useMatchesChanged(Boolean(findNeedle), () => {
    const matches = matchElements();
    setCount(matches.length);
    const clamped = Math.min(indexRef.current, Math.max(matches.length - 1, 0));
    setIndex(clamped);
    markCurrent(matches[clamped] ?? null);
  });

  const moveBy = (step: number) => {
    const matches = matchElements();
    if (matches.length === 0) return;
    // The ref, not state: quick repeated presses must each see the previous step.
    const next = (indexRef.current + step + matches.length) % matches.length;
    indexRef.current = next;
    setIndex(next);
    markCurrent(matches[next] ?? null, true);
  };

  return (
    <div class="find">
      <input
        type="search"
        class="find-input"
        placeholder={`Find…  (${isMac() ? "⌘" : "Ctrl+"}F)`}
        aria-label="Find among the shown items"
        enterkeyhint="search"
        value={findQuery}
        onInput={(event) => setFindQuery((event.target as HTMLInputElement).value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            moveBy(event.shiftKey ? -1 : 1);
          }
          if (event.key === "Escape") setFindQuery("");
        }}
      />
      {findNeedle && (
        <span class="find-controls">
          <span class={`find-count${count === 0 ? " none" : ""}`}>
            {count === 0 ? "0" : `${index + 1} / ${count}`}
          </span>
          <button onClick={() => moveBy(-1)} disabled={count === 0} aria-label="Previous match">
            ‹
          </button>
          <button onClick={() => moveBy(1)} disabled={count === 0} aria-label="Next match">
            ›
          </button>
        </span>
      )}
    </div>
  );
}

function matchElements(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(MATCH_SELECTOR)];
}

/** Highlights the current match; with `scroll`, brings it to the middle of the view. */
function markCurrent(element: HTMLElement | null, scroll = false): void {
  for (const previous of document.querySelectorAll(`.${CURRENT_CLASS}`))
    previous.classList.remove(CURRENT_CLASS);
  if (!element) return;
  element.classList.add(CURRENT_CLASS);
  if (scroll) element.scrollIntoView({ block: "center" });
}

/** Re-counts when the shown items change (edits, filter, expanding), without jumping. */
function useMatchesChanged(active: boolean, onChange: () => void): void {
  const callback = useRef(onChange);
  callback.current = onChange;
  useEffect(() => {
    const container = document.querySelector(".workspace");
    if (!active || !container) return;
    let frame = 0;
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => callback.current());
    });
    observer.observe(container, {
      subtree: true,
      childList: true,
      attributeFilter: ["data-find-match"],
    });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [active]);
}

function isMac(): boolean {
  return /Mac|iPhone|iPad/.test(navigator.platform);
}
