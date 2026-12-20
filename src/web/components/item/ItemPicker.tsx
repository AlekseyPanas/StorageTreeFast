import { useEffect, useState } from "preact/hooks";
import type { ItemView } from "../../../shared/api/contracts.ts";
import { api } from "../../api/apiClient.ts";
import { useApp } from "../../state/appContext.tsx";
import { KIND_ICONS, pathLabel } from "../../lib/itemDisplay.ts";

const RESULT_LIMIT = 8;

interface ItemPickerProps {
  placeholder: string;
  onPick: (item: ItemView) => void;
  /** Ids that should not be offered (e.g. the item itself). */
  excludeIds?: number[];
  autoFocus?: boolean;
}

/** Type-ahead item search using the same hybrid search as the search bar. */
export function ItemPicker({ placeholder, onPick, excludeIds = [], autoFocus }: ItemPickerProps) {
  const { store } = useApp();
  const [text, setText] = useState("");
  const [results, setResults] = useState<ItemView[]>([]);

  useEffect(() => {
    if (!text.trim()) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const response = await api.search(text);
      if (cancelled) return;
      const items = response.hits
        .map((hit) => store.itemsById.get(hit.itemId))
        .filter((item): item is ItemView => item !== undefined && !excludeIds.includes(item.id));
      setResults(items.slice(0, RESULT_LIMIT));
    }, 180);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [text]);

  return (
    <div class="picker">
      <input
        value={text}
        placeholder={placeholder}
        autoFocus={autoFocus}
        onInput={(event) => setText((event.target as HTMLInputElement).value)}
      />
      {results.length > 0 && (
        <ul class="picker-results">
          {results.map((item) => (
            <li key={item.id}>
              <button
                onPointerDown={(event) => {
                  event.preventDefault();
                  onPick(item);
                  setText("");
                }}
              >
                <span>
                  {KIND_ICONS[item.kind]} {item.name}
                </span>
                <span class="subtle">{pathLabel(item)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
