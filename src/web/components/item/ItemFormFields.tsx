import type { FieldValue, ItemKind } from "../../../shared/domain/item.ts";
import { useApp } from "../../state/appContext.tsx";
import { KIND_LABELS, parseFieldInput } from "../../lib/itemDisplay.ts";
import { PlacementInput } from "./PlacementInput.tsx";

/** The editable part of an item, shared by the item drawer, the new item dialog and proposal editing. */
export interface ItemDraft {
  name: string;
  kind: ItemKind;
  tagsText: string;
  volume: string;
  matter: string;
  contents: string;
  notes: string;
  fields: Record<string, FieldValue>;
}

export const TAG_SEPARATOR = ";";

export function parseTags(tagsText: string): string[] {
  return tagsText
    .split(TAG_SEPARATOR)
    .map((tag) => tag.trim())
    .filter(Boolean);
}

interface ItemFormFieldsProps {
  draft: ItemDraft;
  onChange: (draft: ItemDraft) => void;
  selfId?: number;
}

export function ItemFormFields({ draft, onChange, selfId }: ItemFormFieldsProps) {
  const { store } = useApp();
  const fields = store.snapshot?.fields ?? [];
  const tags = store.snapshot?.tags ?? [];
  const update = (changes: Partial<ItemDraft>) => onChange({ ...draft, ...changes });

  return (
    <div class="item-form">
      <label class="form-row">
        Name
        <input
          value={draft.name}
          onInput={(event) => update({ name: (event.target as HTMLInputElement).value })}
        />
      </label>

      <label class="form-row">
        Kind
        <select
          value={draft.kind}
          onChange={(event) =>
            update({ kind: (event.target as HTMLSelectElement).value as ItemKind })
          }
        >
          {(Object.keys(KIND_LABELS) as ItemKind[]).map((kind) => (
            <option key={kind} value={kind}>
              {KIND_LABELS[kind]}
            </option>
          ))}
        </select>
      </label>

      <PlacementInput
        label="Where it is (volume parents)"
        hint="376 · 376? maybe · [a, b] spread · + stragglers"
        value={draft.volume}
        onChange={(volume) => update({ volume })}
        selfId={selfId}
      />
      <PlacementInput
        label="Part of (matter parents)"
        hint="only for physical parts of a whole"
        value={draft.matter}
        onChange={(matter) => update({ matter })}
        selfId={selfId}
      />

      <label class="form-row">
        Tags <span class="hint">separate with ;</span>
        <input
          list="known-tags"
          value={draft.tagsText}
          onInput={(event) => update({ tagsText: (event.target as HTMLInputElement).value })}
        />
        <datalist id="known-tags">
          {tags.map((tag) => (
            <option key={tag.name} value={appendTagSuggestion(draft.tagsText, tag.name)} />
          ))}
        </datalist>
      </label>

      <label class="form-row">
        Probably contains
        <input
          value={draft.contents}
          onInput={(event) => update({ contents: (event.target as HTMLInputElement).value })}
        />
      </label>

      <label class="form-row">
        Notes
        <textarea
          rows={2}
          value={draft.notes}
          onInput={(event) => update({ notes: (event.target as HTMLTextAreaElement).value })}
        />
      </label>

      {fields.length > 0 && (
        <div class="field-grid">
          {fields.map((field) => (
            <label key={field.key} class={field.type === "boolean" ? "inline-check" : "form-row"}>
              {field.type === "boolean" ? (
                <>
                  <input
                    type="checkbox"
                    checked={draft.fields[field.key] === true}
                    onChange={(event) =>
                      update({
                        fields: {
                          ...draft.fields,
                          [field.key]: (event.target as HTMLInputElement).checked,
                        },
                      })
                    }
                  />{" "}
                  {field.label}
                </>
              ) : (
                <>
                  {field.label}
                  <input
                    value={String(draft.fields[field.key] ?? "")}
                    onInput={(event) =>
                      update({
                        fields: {
                          ...draft.fields,
                          [field.key]: parseFieldInput(
                            field,
                            (event.target as HTMLInputElement).value,
                          ),
                        },
                      })
                    }
                  />
                </>
              )}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

/** Datalist options complete the last tag being typed while keeping earlier ones. */
function appendTagSuggestion(tagsText: string, tagName: string): string {
  const existing = parseTags(tagsText);
  const typingNew = tagsText.trim() === "" || tagsText.trim().endsWith(TAG_SEPARATOR);
  const kept = typingNew ? existing : existing.slice(0, -1);
  return [...kept, tagName].join(`${TAG_SEPARATOR} `);
}
