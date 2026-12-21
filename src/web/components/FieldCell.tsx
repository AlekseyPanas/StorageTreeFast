import { useState } from "preact/hooks";
import type { ItemView } from "../../shared/api/contracts.ts";
import type { FieldDefinition, FieldValue } from "../../shared/domain/item.ts";
import { useApp } from "../state/appContext.tsx";
import { fieldValueOf, formatFieldValue, parseFieldInput } from "../lib/itemDisplay.ts";

/**
 * Editable cell for a custom column: a checkbox for booleans, inline text otherwise.
 * `caption` labels the checkbox where there is no column header (the tile view).
 */
export function FieldCell(props: { item: ItemView; field: FieldDefinition; caption?: string }) {
  const { item, field, caption } = props;
  const { store, notify } = useApp();
  const savedValue = fieldValueOf(item, field);
  const [editing, setEditing] = useState(false);
  // Shown immediately while the save is in flight, so ticking feels instant on slow Wi-Fi.
  const [optimisticValue, setOptimisticValue] = useState<FieldValue | undefined>(undefined);
  const value = optimisticValue === undefined ? savedValue : optimisticValue;

  const save = async (nextValue: FieldValue) => {
    setOptimisticValue(nextValue);
    const error = await store.apply([
      { type: "update_item", itemId: item.id, changes: { fields: { [field.key]: nextValue } } },
    ]);
    setOptimisticValue(undefined);
    if (error) notify(error, "error");
  };

  if (field.type === "boolean") {
    // The whole cell is the touch target, not just the small checkbox.
    return (
      <label class="checkbox-hit-area" aria-label={`${field.label} for ${item.name}`}>
        <input
          type="checkbox"
          class="field-checkbox"
          checked={value === true}
          onChange={(event) => void save((event.target as HTMLInputElement).checked)}
        />
        {caption && <span class="field-caption">{caption}</span>}
      </label>
    );
  }

  if (!editing) {
    return (
      <button class="field-text" onClick={() => setEditing(true)}>
        {formatFieldValue(value) || <span class="muted">—</span>}
      </button>
    );
  }

  return (
    <input
      class="field-input"
      autoFocus
      defaultValue={value === null ? "" : String(value)}
      onBlur={(event) => {
        setEditing(false);
        const nextValue = parseFieldInput(field, (event.target as HTMLInputElement).value);
        if (nextValue !== value) void save(nextValue);
      }}
      onKeyDown={(event) => {
        if (event.key === "Enter") (event.target as HTMLInputElement).blur();
        if (event.key === "Escape") setEditing(false);
      }}
    />
  );
}
