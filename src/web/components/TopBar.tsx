import { FindBar } from "./FindBar.tsx";
import { SearchBar } from "./SearchBar.tsx";
import { StatusIndicator } from "./StatusIndicator.tsx";
import { useApp } from "../state/appContext.tsx";

interface TopBarProps {
  isNarrow: boolean;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  onToggleAssistant: () => void;
  onConnect: () => void;
}

/**
 * Brand, search and status. It can be collapsed to a thin strip (together with the
 * tab row on wide screens) to give the content more room; the strip still shows an
 * active search so a filter is never hidden.
 */
export function TopBar(props: TopBarProps) {
  const { query, setQuery, findQuery, setFindQuery } = useApp();

  if (props.collapsed) {
    return (
      <div class="topbar-strip">
        <button
          class="collapse-toggle"
          onClick={() => props.onCollapsedChange(false)}
          aria-label="Show the search and tabs"
          title="Show the search and tabs"
        >
          ▾
        </button>
        {query && (
          <span class="strip-search">
            <button class="link-button" onClick={() => props.onCollapsedChange(false)}>
              🔍 {query}
            </button>
            <button class="link-button" onClick={() => setQuery("")} aria-label="Clear the search">
              ✕
            </button>
          </span>
        )}
        {findQuery && (
          <span class="strip-search">
            <button class="link-button" onClick={() => props.onCollapsedChange(false)}>
              Find: {findQuery}
            </button>
            <button class="link-button" onClick={() => setFindQuery("")} aria-label="Clear find">
              ✕
            </button>
          </span>
        )}
      </div>
    );
  }

  return (
    <header class="topbar">
      <div class="brand">🌳 StorageTree</div>
      <div class="search-row">
        <SearchBar />
        <FindBar />
      </div>
      <div class="topbar-actions">
        <StatusIndicator />
        {!props.isNarrow && (
          <button
            class="icon-button"
            title="Show or hide the assistant"
            onClick={props.onToggleAssistant}
          >
            ✨
          </button>
        )}
        <button class="icon-button" title="Open on your phone" onClick={props.onConnect}>
          📱
        </button>
        <button
          class="icon-button collapse-toggle"
          onClick={() => props.onCollapsedChange(true)}
          aria-label="Hide the search and tabs"
          title="Hide the search and tabs"
        >
          ▴
        </button>
      </div>
    </header>
  );
}
