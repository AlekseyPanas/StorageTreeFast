import { useState } from "preact/hooks";
import { QUICK_TIPS } from "../lib/searchHelp.ts";
import { useApp } from "../state/appContext.tsx";
import { SearchHelpDialog } from "./SearchHelpDialog.tsx";

/** The search bar is shared by every view, so a filter carries over between table and tree. */
export function SearchBar() {
  const { query, setQuery, search } = useApp();
  const [showTips, setShowTips] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const hitCount = search.result?.hits.length;

  return (
    <div class="search">
      <input
        type="search"
        placeholder="Filter…  (/)"
        enterkeyhint="search"
        value={query}
        onInput={(event) => setQuery((event.target as HTMLInputElement).value)}
        onFocus={() => setShowTips(!query)}
        onBlur={() => setTimeout(() => setShowTips(false), 150)}
        onKeyDown={(event) => event.key === "Escape" && setQuery("")}
      />
      <span class="search-meta">
        {search.searching ? "…" : hitCount !== undefined ? `${hitCount} found` : ""}
        {search.result && !search.result.semanticAvailable && (
          <span class="badge warning" title="Ollama embedding model is not reachable">
            keywords only
          </span>
        )}
      </span>
      <button
        class="icon-button search-help-button"
        onClick={() => setShowHelp(true)}
        aria-label="Search help"
        title="Search help"
      >
        ?
      </button>
      {showTips && !query && (
        <div class="search-tips">
          {QUICK_TIPS.map((tip) => (
            <button key={tip.query} class="tip" onPointerDown={() => setQuery(tip.query)}>
              <code>{tip.query}</code> <span>{tip.meaning}</span>
            </button>
          ))}
          <button class="tip all-help" onPointerDown={() => setShowHelp(true)}>
            All search options…
          </button>
        </div>
      )}
      {showHelp && (
        <SearchHelpDialog
          onClose={() => setShowHelp(false)}
          onTry={(example) => {
            setQuery(example);
            setShowHelp(false);
          }}
        />
      )}
    </div>
  );
}
