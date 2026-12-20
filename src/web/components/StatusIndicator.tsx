import { useState } from "preact/hooks";
import { api } from "../api/apiClient.ts";
import { useApp } from "../state/appContext.tsx";

/** Save state of the backing store plus rule issues; click to reload from storage. */
export function StatusIndicator() {
  const { store, notify, setQuery } = useApp();
  const [reloading, setReloading] = useState(false);
  const snapshot = store.snapshot;
  if (!snapshot) return null;

  const { storage } = snapshot;
  const errorCount = snapshot.issues.filter((issue) => issue.severity === "error").length;
  const saveState = storage.lastError ? "error" : storage.pendingWrites > 0 ? "saving" : "saved";
  const saveLabel = { error: "Save failed", saving: "Saving…", saved: "Saved" }[saveState];

  const reload = async () => {
    setReloading(true);
    try {
      await api.reload();
      await store.refresh();
      notify("Reloaded from storage", "success");
    } catch (error) {
      notify((error as Error).message, "error");
    } finally {
      setReloading(false);
    }
  };

  return (
    <div class="status">
      {errorCount > 0 && (
        <button
          class="badge error"
          title="Items breaking the inventory rules"
          onClick={() => setQuery("has:issues")}
        >
          {errorCount} issue{errorCount === 1 ? "" : "s"}
        </button>
      )}
      <button
        class={`badge ${saveState}`}
        title={`${storage.description}${storage.lastError ? `\n${storage.lastError}` : ""}\nClick to reload from storage`}
        onClick={reload}
        disabled={reloading}
      >
        {reloading ? "Reloading…" : saveLabel}
      </button>
    </div>
  );
}
