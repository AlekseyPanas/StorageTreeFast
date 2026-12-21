import { useState } from "preact/hooks";
import type { ItemView } from "../../../shared/api/contracts.ts";
import type { InventoryOperation } from "../../../shared/domain/operations.ts";
import type { Proposal } from "../../../shared/domain/records.ts";
import { api } from "../../api/apiClient.ts";
import { useApp } from "../../state/appContext.tsx";
import { describeOperation } from "../../lib/describeOperation.ts";
import { draftFromItem } from "../item/ItemDrawer.tsx";
import { type ItemDraft, ItemFormFields, parseTags } from "../item/ItemFormFields.tsx";

interface ProposalCardProps {
  proposal: Proposal;
  /** Compact cards appear inline in the chat transcript. */
  compact?: boolean;
}

/** One AI-prepared edit: preview, then accept, edit or discard. */
export function ProposalCard({ proposal, compact = false }: ProposalCardProps) {
  const { store, notify, openItem } = useApp();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<ItemDraft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const description = describeOperation(proposal.operation, (itemId) =>
    store.itemsById.get(itemId),
  );
  const editable =
    proposal.operation.type === "create_item" || proposal.operation.type === "update_item";
  const isPending = proposal.status === "pending";

  const accept = async (operation?: InventoryOperation) => {
    setBusy(true);
    try {
      const result = await api.acceptProposal(proposal.id, operation);
      if (result.errors.length > 0 || result.proposal.status !== "accepted") {
        setError(
          result.proposal.resolutionNote || result.errors.map((issue) => issue.message).join("; "),
        );
      } else {
        setEditing(false);
        await store.refresh();
        notify(`Applied: ${proposal.summary}`, "success");
      }
    } finally {
      setBusy(false);
    }
  };

  const discard = async () => {
    setBusy(true);
    await api.rejectProposal(proposal.id).finally(() => setBusy(false));
  };

  const startEditing = () => {
    setDraft(draftForOperation(proposal.operation, store.itemsById));
    setEditing(true);
  };

  return (
    <article class={`proposal ${proposal.status} ${compact ? "compact" : ""}`}>
      <header>
        <strong>{description.title}</strong>
        {!isPending && <span class={`badge ${proposal.status}`}>{proposal.status}</span>}
        {proposal.originalOperation && <span class="badge">edited</span>}
      </header>
      {!compact && <p class="proposal-summary">{proposal.summary}</p>}
      <ul class="change-lines">
        {description.lines.map((line) => (
          <li key={line.label}>
            <span class="change-label">{line.label}</span>
            {line.before && <del>{line.before}</del>}
            {line.before && " → "}
            <ins>{line.after || "(empty)"}</ins>
          </li>
        ))}
      </ul>
      {description.photoId && (
        <img class="proposal-photo" src={api.photoUrl(description.photoId)} alt="" />
      )}
      {!compact && proposal.reason && <p class="proposal-reason">Why: {proposal.reason}</p>}
      {error && <p class="error-text">{error}</p>}

      {editing && draft && (
        <div class="proposal-editor">
          <ItemFormFields
            draft={draft}
            onChange={setDraft}
            selfId={operationItemId(proposal.operation)}
          />
          <div class="button-row">
            <button onClick={() => setEditing(false)}>Cancel</button>
            <button
              class="primary"
              disabled={busy}
              onClick={() => accept(applyDraft(proposal.operation, draft, store.itemsById))}
            >
              Accept edited
            </button>
          </div>
        </div>
      )}

      {isPending && !editing && (
        <div class="button-row">
          {operationItemId(proposal.operation) !== undefined &&
            proposal.operation.type !== "create_item" && (
              <button
                class="link-button"
                onClick={() => openItem(operationItemId(proposal.operation) as number)}
              >
                view item
              </button>
            )}
          <span class="spacer" />
          <button disabled={busy} onClick={discard}>
            Discard
          </button>
          {editable && (
            <button disabled={busy} onClick={startEditing}>
              Edit
            </button>
          )}
          <button class="primary" disabled={busy} onClick={() => accept()}>
            Accept
          </button>
        </div>
      )}
    </article>
  );
}

function operationItemId(operation: InventoryOperation): number | undefined {
  if (operation.type === "create_item") return operation.item.id;
  if ("itemId" in operation) return operation.itemId;
  return undefined;
}

/** Form state for editing a proposal: the proposed values on top of the item as it is now. */
function draftForOperation(
  operation: InventoryOperation,
  itemsById: Map<number, ItemView>,
): ItemDraft | null {
  if (operation.type === "create_item") {
    const { item } = operation;
    return {
      ...item,
      tagsText: item.tags.join("; "),
      sections: item.sections ?? [],
      fields: { ...item.fields },
    };
  }
  if (operation.type !== "update_item") return null;

  const item = itemsById.get(operation.itemId);
  if (!item) return null;
  const base = draftFromItem(item);
  const { changes } = operation;
  return {
    ...base,
    ...Object.fromEntries(
      Object.entries(changes).filter(([key]) => key !== "fields" && key !== "tags"),
    ),
    tagsText: changes.tags ? changes.tags.join("; ") : base.tagsText,
    fields: { ...base.fields, ...changes.fields },
  };
}

function applyDraft(
  operation: InventoryOperation,
  draft: ItemDraft,
  itemsById: Map<number, ItemView>,
): InventoryOperation {
  const values = {
    name: draft.name,
    kind: draft.kind,
    tags: parseTags(draft.tagsText),
    sections: draft.sections,
    volume: draft.volume,
    matter: draft.matter,
    contents: draft.contents,
    notes: draft.notes,
  };
  if (operation.type === "create_item") {
    return { type: "create_item", item: { ...operation.item, ...values, fields: draft.fields } };
  }
  if (operation.type !== "update_item") return operation;

  // Send only what differs from the item now, so the edit stays a focused change.
  const item = itemsById.get(operation.itemId);
  const changes: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(values)) {
    const current = item?.[key as keyof typeof values];
    if (JSON.stringify(current) !== JSON.stringify(value)) changes[key] = value;
  }
  const changedFields = Object.entries(draft.fields).filter(
    ([key, value]) => item?.fields[key] !== value,
  );
  if (changedFields.length > 0) changes.fields = Object.fromEntries(changedFields);
  return { type: "update_item", itemId: operation.itemId, changes };
}
