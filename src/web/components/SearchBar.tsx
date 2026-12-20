import { useState } from "preact/hooks";
import { useApp } from "../state/appContext.tsx";

const SEARCH_TIPS: [string, string][] = [
  ["red box", "names, contents and tags, by words and by meaning"],
  ["in:closet", 'definitely inside anything named like "closet"'],
  ["in?:closet", "…including maybe-here (?) placements"],
  ["tag:paragliding|hiking", "has any of these tags (| means or)"],
  ['tag:"clothes: shoes"', "quote values with spaces"],
  ["kind:category", "place, item or category (EEL)"],
  ["prep1=true", "a column equals a value (also !=)"],
  ["has:uncertain", "has:photo · contents · notes · issues · uncertain · spread"],
  ["-tag:body", "a leading minus negates any qualifier"],
];

/** The search bar is shared by every view, so a filter carries over between table and tree. */
export function SearchBar() {
  const { query, setQuery, search } = useApp();
  const [showTips, setShowTips] = useState(false);
  const hitCount = search.result?.hits.length;

  return (
    <div class="search">
      <input
        type="search"
        placeholder="Search…  (/ to focus)"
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
      {showTips && !query && (
        <div class="search-tips">
          {SEARCH_TIPS.map(([example, description]) => (
            <button key={example} class="tip" onPointerDown={() => setQuery(example)}>
              <code>{example}</code> <span>{description}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
