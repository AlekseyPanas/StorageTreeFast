import { useEffect, useState } from "preact/hooks";
import type { ItemView } from "../../../shared/api/contracts.ts";
import type { ItemChanges } from "../../../shared/domain/operations.ts";
import { api } from "../../api/apiClient.ts";
import { useApp } from "../../state/appContext.tsx";
import { KIND_ICONS } from "../../lib/itemDisplay.ts";
import { Modal } from "../Modal.tsx";
import { PhotoButton } from "../PhotoButton.tsx";
import { ItemPicker } from "./ItemPicker.tsx";
import { type ItemDraft, ItemFormFields, parseTags, TAG_SEPARATOR } from "./ItemFormFields.tsx";

export function draftFromItem(item: ItemView): ItemDraft {
  return {
    name: item.name,
    kind: item.kind,
    tagsText: item.tags.join(`${TAG_SEPARATOR} `),
    sections: [...item.sections],
    volume: item.volume,
    matter: item.matter,
    contents: item.contents,
    notes: item.notes,
    fields: { ...item.fields },
  };
}

/**
 * What the user changed in the form, compared with the form as it was opened.
 * Comparing against the opening state (not the live item) means a change made
 * elsewhere meanwhile, like ticking a checkbox in the table, is not overwritten.
 */
function changesBetween(baseline: ItemDraft, draft: ItemDraft): ItemChanges {
  const changes: ItemChanges = {};
  if (draft.name !== baseline.name) changes.name = draft.name;
  if (draft.kind !== baseline.kind) changes.kind = draft.kind;
  if (draft.tagsText !== baseline.tagsText) changes.tags = parseTags(draft.tagsText);
  if (draft.sections.join("\n") !== baseline.sections.join("\n")) changes.sections = draft.sections;
  if (draft.volume !== baseline.volume) changes.volume = draft.volume;
  if (draft.matter !== baseline.matter) changes.matter = draft.matter;
  if (draft.contents !== baseline.contents) changes.contents = draft.contents;
  if (draft.notes !== baseline.notes) changes.notes = draft.notes;
  const changedFields = Object.entries(draft.fields).filter(
    ([key, value]) => baseline.fields[key] !== value,
  );
  if (changedFields.length > 0) changes.fields = Object.fromEntries(changedFields);
  return changes;
}

export function ItemDrawer({ itemId }: { itemId: number }) {
  const { store, openItem, notify, startNewItem, seedComposer } = useApp();
  const item = store.itemsById.get(itemId);
  const [baseline, setBaseline] = useState<ItemDraft | null>(item ? draftFromItem(item) : null);
  const [draft, setDraft] = useState<ItemDraft | null>(baseline);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const changes = baseline && draft ? changesBetween(baseline, draft) : {};
  const isDirty = Object.keys(changes).length > 0;

  const resetFrom = (current: ItemView | undefined) => {
    const fresh = current ? draftFromItem(current) : null;
    setBaseline(fresh);
    setDraft(fresh);
  };

  // Switching items resets the form; outside changes refresh it as long as nothing is being edited.
  useEffect(() => {
    resetFrom(store.itemsById.get(itemId));
    setError(null);
    setDeleting(false);
  }, [itemId]);
  useEffect(() => {
    if (!isDirty) resetFrom(item);
  }, [item]);

  if (!item || !draft) return null;
  const close = () => openItem(null);

  const save = async () => {
    const result = await store.apply([{ type: "update_item", itemId: item.id, changes }]);
    if (result) setError(result);
    else {
      setError(null);
      resetFrom(store.itemsById.get(item.id) ?? item);
      notify(`Saved ${draft.name}`, "success");
    }
  };

  const askWhatsInside = (photoIds: string[]) =>
    seedComposer({
      photoIds,
      mention: { itemId: item.id, label: item.name },
      text: "Here's what is inside ",
    });

  const attachPhotos = async (photoIds: string[]) => {
    const result = await store.apply(
      photoIds.map((photoId) => ({ type: "attach_photo", itemId: item.id, photoId })),
    );
    notify(result ?? "Photo attached", result ? "error" : "success");
  };

  const children = (store.snapshot?.items ?? []).filter((candidate) =>
    candidate.parents.some((link) => link.parentId === item.id),
  );
  const issues = (store.snapshot?.issues ?? []).filter((issue) => issue.itemId === item.id);

  return (
    <Modal
      title={`${KIND_ICONS[item.kind]} ${item.name}`}
      onClose={close}
      variant="drawer"
      footer={
        <>
          <button class="danger subtle-button" onClick={() => setDeleting(!deleting)}>
            Delete…
          </button>
          <span class="spacer" />
          <button onClick={() => resetFrom(item)} disabled={!isDirty}>
            Revert
          </button>
          <button class="primary" onClick={save} disabled={!isDirty}>
            Save
          </button>
        </>
      }
    >
      <p class="muted">
        #{item.id} · {item.volumeLabel ? `in ${item.volumeLabel}` : "top level"}
      </p>
      {item.kind !== "category" && store.snapshot?.assistant.available && (
        <PhotoButton
          label="📷 What's inside? (photo → assistant)"
          onUploaded={askWhatsInside}
          className="whats-inside"
        />
      )}
      {issues.map((issue) => (
        <p key={issue.message} class={issue.severity === "error" ? "error-text" : "warning-text"}>
          {issue.severity === "error" ? "⚠" : "ℹ"} {issue.message}
        </p>
      ))}
      {error && <p class="error-text">{error}</p>}
      {deleting && <DeletePanel item={item} hasChildren={children.length > 0} onDone={close} />}

      <ItemFormFields draft={draft} onChange={setDraft} selfId={item.id} />

      <section class="drawer-section">
        <h3>Photos</h3>
        <div class="photo-strip">
          {item.photos.map((photoId) => (
            <a key={photoId} href={api.photoUrl(photoId)} target="_blank" rel="noreferrer">
              {photoId.startsWith("http") ? (
                <span class="legacy-photo">Drive photo ↗</span>
              ) : (
                <img src={api.photoUrl(photoId)} alt="" loading="lazy" />
              )}
            </a>
          ))}
          <PhotoButton label="📷 Add photo" onUploaded={attachPhotos} className="photo-add" />
        </div>
      </section>

      <section class="drawer-section">
        <h3>
          Inside ({children.length})
          {item.kind !== "category" && (
            <button class="link-button" onClick={() => startNewItem({ volume: String(item.id) })}>
              + add inside
            </button>
          )}
        </h3>
        <ul class="child-list">
          {children.map((child) => {
            const link = child.parents.find((candidate) => candidate.parentId === item.id);
            return (
              <li key={child.id}>
                <button class="link-button" onClick={() => openItem(child.id)}>
                  {KIND_ICONS[child.kind]} {child.name}
                </button>
                {link?.uncertain && <span class="edge-tag uncertain">?</span>}
                {link?.relation === "matter" && <span class="edge-tag matter">part</span>}
                {link?.spread && <span class="edge-tag spread">spread</span>}
              </li>
            );
          })}
        </ul>
      </section>
    </Modal>
  );
}

function DeletePanel({
  item,
  hasChildren,
  onDone,
}: {
  item: ItemView;
  hasChildren: boolean;
  onDone: () => void;
}) {
  const { store, notify } = useApp();
  const [target, setTarget] = useState<ItemView | null>(null);

  const confirmDelete = async () => {
    const result = await store.apply([
      { type: "delete_item", itemId: item.id, reparentChildrenTo: target?.id ?? null },
    ]);
    if (result) notify(result, "error");
    else {
      notify(`Deleted ${item.name}`, "success");
      onDone();
    }
  };

  return (
    <div class="delete-panel">
      <p>
        Delete <strong>{item.name}</strong>? Its history stays in the History tab.
      </p>
      {hasChildren && (
        <>
          <p>Things inside it need a new home:</p>
          {target ? (
            <p>
              Move them to <strong>{target.name}</strong>{" "}
              <button class="link-button" onClick={() => setTarget(null)}>
                change
              </button>
            </p>
          ) : (
            <ItemPicker placeholder="Move contents to…" onPick={setTarget} excludeIds={[item.id]} />
          )}
        </>
      )}
      <button class="danger" disabled={hasChildren && !target} onClick={confirmDelete}>
        Delete
      </button>
    </div>
  );
}
