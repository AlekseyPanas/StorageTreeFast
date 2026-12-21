import { createContext, type ComponentChildren } from "preact";
import { useCallback, useContext, useMemo, useState } from "preact/hooks";
import type { NewItem } from "../../shared/domain/operations.ts";
import { findNeedle } from "../lib/find.ts";
import { NARROW_SCREEN_QUERY } from "./useMediaQuery.ts";
import {
  type InventoryStore,
  type SearchState,
  useInventoryStore,
  useSearch,
} from "./inventoryStore.ts";

export type ToastTone = "info" | "error" | "success";

export type AppTab = "table" | "tree" | "assistant" | "requests" | "history";

/** Prefills the chat composer, e.g. from "What's inside?" on an item. */
export interface ComposerSeed {
  photoIds: string[];
  mention: { itemId: number; label: string } | null;
  text: string;
}

export interface Toast {
  id: number;
  text: string;
  tone: ToastTone;
}

export interface AppContextValue {
  store: InventoryStore;
  query: string;
  setQuery: (query: string) => void;
  search: SearchState;
  /** Ids matching the search, or null when nothing is filtered. */
  visibleIds: Set<number> | null;
  /** Find (like Ctrl+F): marks matches among the shown items without hiding anything. */
  findQuery: string;
  setFindQuery: (query: string) => void;
  /** The find text as it is matched (trimmed, lower case); "" when not finding. */
  findNeedle: string;
  selectedItemId: number | null;
  openItem: (itemId: number | null) => void;
  newItemDraft: Partial<NewItem> | null;
  startNewItem: (draft: Partial<NewItem>) => void;
  closeNewItem: () => void;
  toasts: Toast[];
  notify: (text: string, tone?: ToastTone) => void;
  activeTab: AppTab;
  setActiveTab: (tab: AppTab) => void;
  composerSeed: ComposerSeed | null;
  /** Opens the assistant with a prefilled message. */
  seedComposer: (seed: ComposerSeed | null) => void;
}

const AppContext = createContext<AppContextValue | null>(null);
const TOAST_MILLISECONDS = 4500;

export function AppProvider({ children }: { children: ComponentChildren }) {
  const store = useInventoryStore();
  const [query, setQuery] = useState("");
  const [findQuery, setFindQuery] = useState("");
  const search = useSearch(query, store.snapshot?.version);
  const [selectedItemId, openItem] = useState<number | null>(null);
  const [newItemDraft, setNewItemDraft] = useState<Partial<NewItem> | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [activeTab, setActiveTab] = useState<AppTab>("table");
  const [composerSeed, setComposerSeed] = useState<ComposerSeed | null>(null);

  const notify = useCallback((text: string, tone: ToastTone = "info") => {
    const toast = { id: Date.now() + Math.random(), text, tone };
    setToasts((current) => [...current, toast]);
    setTimeout(
      () => setToasts((current) => current.filter((candidate) => candidate.id !== toast.id)),
      TOAST_MILLISECONDS,
    );
  }, []);

  const visibleIds = useMemo(
    () =>
      search.result && query.trim() ? new Set(search.result.hits.map((hit) => hit.itemId)) : null,
    [search.result, query],
  );

  const value: AppContextValue = {
    store,
    query,
    setQuery,
    search,
    visibleIds,
    findQuery,
    setFindQuery,
    findNeedle: findNeedle(findQuery),
    selectedItemId,
    openItem,
    newItemDraft,
    startNewItem: setNewItemDraft,
    closeNewItem: () => setNewItemDraft(null),
    toasts,
    notify,
    activeTab,
    setActiveTab,
    composerSeed,
    seedComposer: (seed) => {
      setComposerSeed(seed);
      if (seed) {
        // On wide screens the assistant is always visible, so the current view stays.
        if (window.matchMedia(NARROW_SCREEN_QUERY).matches) setActiveTab("assistant");
        openItem(null);
      }
    },
  };
  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error("useApp must be used inside AppProvider");
  return value;
}
