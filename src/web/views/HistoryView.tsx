import { useCallback, useEffect, useState } from "preact/hooks";
import { SERVER_EVENTS } from "../../shared/api/contracts.ts";
import type { HistoryEntry } from "../../shared/domain/records.ts";
import { api } from "../api/apiClient.ts";
import { useApp } from "../state/appContext.tsx";
import { useServerEvent } from "../state/serverEvents.ts";

const SOURCE_LABELS: Record<HistoryEntry["source"], string> = {
  user: "You",
  "ai-proposal": "AI (approved)",
  migration: "Import",
  system: "System",
};

/** Every change ever applied, newest first. */
const UNDOABLE_TYPES = new Set([
  "create_item",
  "update_item",
  "attach_photo",
  "delete_item",
  "create_field",
]);

export function HistoryView() {
  const { notify } = useApp();
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const load = useCallback(async () => setEntries((await api.history(300)).entries), []);

  useEffect(() => void load(), [load]);
  useServerEvent(SERVER_EVENTS.inventoryChanged, load);

  return (
    <div class="history-view">
      {entries.length === 0 && <p class="empty">No changes yet.</p>}
      <ul class="history-list">
        {entries.map((entry) => (
          <li key={entry.id}>
            <span class="muted">{new Date(entry.timestamp).toLocaleString()}</span>
            <span class={`badge source-${entry.source}`}>{SOURCE_LABELS[entry.source]}</span>
            <span class="history-summary">{entry.summary}</span>
            {UNDOABLE_TYPES.has(entry.operation.type) && (
              <button
                class="link-button"
                onClick={async () => {
                  const result = await api.undo(entry.id);
                  notify(
                    result.ok ? `Undone: ${entry.summary}` : result.message,
                    result.ok ? "success" : "error",
                  );
                }}
              >
                Undo
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
