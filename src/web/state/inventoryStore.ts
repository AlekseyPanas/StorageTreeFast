import { useCallback, useEffect, useMemo, useRef, useState } from "preact/hooks";
import {
  type InventorySnapshot,
  type ItemView,
  SERVER_EVENTS,
  type SearchResponse,
} from "../../shared/api/contracts.ts";
import type { InventoryOperation } from "../../shared/domain/operations.ts";
import { api } from "../api/apiClient.ts";
import { useServerEvent } from "./serverEvents.ts";

export interface InventoryStore {
  snapshot: InventorySnapshot | null;
  itemsById: Map<number, ItemView>;
  loadError: string | null;
  refresh: () => Promise<void>;
  /** Applies operations; resolves to an error message, or null on success. */
  apply: (operations: InventoryOperation[]) => Promise<string | null>;
}

/** Holds the inventory snapshot and keeps it fresh via server events. */
export function useInventoryStore(): InventoryStore {
  const [snapshot, setSnapshot] = useState<InventorySnapshot | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      setSnapshot(await api.state());
      setLoadError(null);
    } catch (error) {
      setLoadError((error as Error).message);
    }
  }, []);

  useEffect(() => void refresh(), [refresh]);

  // Server events only carry a version number; refetch when ours is behind.
  const loadedVersion = useRef<number | null>(null);
  loadedVersion.current = snapshot?.version ?? null;
  const onInventoryChanged = useCallback(
    (payload: { version: number }) => {
      if (loadedVersion.current !== payload.version) void refresh();
    },
    [refresh],
  );
  useServerEvent(SERVER_EVENTS.inventoryChanged, onInventoryChanged);

  // Save progress arrives on its own, so "Saving…" turns into "Saved" without a reload.
  const onStorageStatus = useCallback((status: Partial<InventorySnapshot["storage"]>) => {
    setSnapshot((current) =>
      current ? { ...current, storage: { ...current.storage, ...status } } : current,
    );
  }, []);
  useServerEvent(SERVER_EVENTS.storageStatus, onStorageStatus);

  const apply = useCallback(
    async (operations: InventoryOperation[]) => {
      const result = await api.applyOperations(operations);
      if (!result.ok)
        return result.message || result.errors.map((error) => error.message).join("; ");
      await refresh();
      return null;
    },
    [refresh],
  );

  const itemsById = useMemo(
    () => new Map((snapshot?.items ?? []).map((item) => [item.id, item])),
    [snapshot],
  );
  return { snapshot, itemsById, loadError, refresh, apply };
}

export interface SearchState {
  query: string;
  /** null when the query is empty: everything is visible. */
  result: SearchResponse | null;
  searching: boolean;
}

const SEARCH_DEBOUNCE_MILLISECONDS = 220;

/** Debounced search that ignores responses to outdated queries. Re-runs when the inventory changes. */
export function useSearch(query: string, inventoryVersion: number | undefined): SearchState {
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [searching, setSearching] = useState(false);
  const latestQuery = useRef(query);

  useEffect(() => {
    latestQuery.current = query;
    if (!query.trim()) {
      setResult(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const response = await api.search(query);
        if (latestQuery.current === query) setResult(response);
      } catch {
        // A failed search keeps the previous results; the next keystroke retries.
      } finally {
        if (latestQuery.current === query) setSearching(false);
      }
    }, SEARCH_DEBOUNCE_MILLISECONDS);
    return () => clearTimeout(timer);
  }, [query, inventoryVersion]);

  return { query, result, searching };
}
