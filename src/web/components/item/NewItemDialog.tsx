import { useState } from "preact/hooks";
import type { NewItem } from "../../../shared/domain/operations.ts";
import { api } from "../../api/apiClient.ts";
import { useApp } from "../../state/appContext.tsx";
import { Modal } from "../Modal.tsx";
import { PhotoButton } from "../PhotoButton.tsx";
import { type ItemDraft, ItemFormFields, parseTags } from "./ItemFormFields.tsx";

export function NewItemDialog({ draft: initial }: { draft: Partial<NewItem> }) {
  const { store, closeNewItem, notify, openItem } = useApp();
  const defaults = Object.fromEntries(
    (store.snapshot?.fields ?? []).map((field) => [field.key, field.defaultValue]),
  );
  const [draft, setDraft] = useState<ItemDraft>({
    name: initial.name ?? "",
    kind: initial.kind ?? "item",
    tagsText: (initial.tags ?? []).join("; "),
    sections: initial.sections ?? [],
    volume: initial.volume ?? "",
    matter: initial.matter ?? "",
    contents: initial.contents ?? "",
    notes: initial.notes ?? "",
    fields: { ...defaults, ...initial.fields },
  });
  const [photoIds, setPhotoIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const create = async (openAfterwards: boolean) => {
    const { itemId } = await api.nextItemId();
    const result = await store.apply([
      {
        type: "create_item",
        item: {
          id: itemId,
          name: draft.name,
          kind: draft.kind,
          tags: parseTags(draft.tagsText),
          sections: draft.sections,
          volume: draft.volume,
          matter: draft.matter,
          contents: draft.contents,
          notes: draft.notes,
          photos: photoIds,
          fields: draft.fields,
        },
      },
    ]);
    if (result) {
      setError(result);
      return;
    }
    notify(`Added ${draft.name}`, "success");
    closeNewItem();
    if (openAfterwards) openItem(itemId);
  };

  return (
    <Modal
      title="New item"
      onClose={closeNewItem}
      footer={
        <>
          <PhotoButton
            label={photoIds.length ? `📷 ${photoIds.length} photo(s)` : "📷 Photo"}
            onUploaded={(ids) => setPhotoIds([...photoIds, ...ids])}
          />
          <span class="spacer" />
          <button onClick={() => create(true)} disabled={!draft.name.trim()}>
            Add &amp; open
          </button>
          <button class="primary" onClick={() => create(false)} disabled={!draft.name.trim()}>
            Add
          </button>
        </>
      }
    >
      {error && <p class="error-text">{error}</p>}
      <ItemFormFields draft={draft} onChange={setDraft} />
    </Modal>
  );
}
