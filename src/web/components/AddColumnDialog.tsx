import { useState } from "preact/hooks";
import type { FieldType, FieldValue } from "../../shared/domain/item.ts";
import { useApp } from "../state/appContext.tsx";
import { Modal } from "./Modal.tsx";

/** Adds a custom column; every existing item gets the default value right away. */
export function AddColumnDialog({ onClose }: { onClose: () => void }) {
  const { store, notify } = useApp();
  const [label, setLabel] = useState("");
  const [fieldType, setFieldType] = useState<FieldType>("boolean");
  const [defaultText, setDefaultText] = useState("false");
  const [error, setError] = useState<string | null>(null);

  const key = toFieldKey(label);

  const submit = async () => {
    const result = await store.apply([
      {
        type: "create_field",
        key,
        label: label.trim(),
        fieldType,
        defaultValue: parseDefault(fieldType, defaultText),
      },
    ]);
    if (result) setError(result);
    else {
      notify(`Added column ${label}`, "success");
      onClose();
    }
  };

  return (
    <Modal
      title="Add a column"
      onClose={onClose}
      footer={
        <button class="primary" disabled={!key} onClick={submit}>
          Add column
        </button>
      }
    >
      <label class="form-row">
        Name
        <input
          value={label}
          placeholder="e.g. Packed for Mexico"
          onInput={(event) => setLabel((event.target as HTMLInputElement).value)}
          autoFocus
        />
      </label>
      {key && (
        <p class="hint">
          Search with <code>{key}=true</code>
        </p>
      )}
      <label class="form-row">
        Type
        <select
          value={fieldType}
          onChange={(event) => {
            const nextType = (event.target as HTMLSelectElement).value as FieldType;
            setFieldType(nextType);
            setDefaultText(nextType === "boolean" ? "false" : "");
          }}
        >
          <option value="boolean">Checkbox</option>
          <option value="text">Text</option>
          <option value="number">Number</option>
        </select>
      </label>
      <label class="form-row">
        Default for all items
        {fieldType === "boolean" ? (
          <select
            value={defaultText}
            onChange={(event) => setDefaultText((event.target as HTMLSelectElement).value)}
          >
            <option value="false">Unchecked</option>
            <option value="true">Checked</option>
          </select>
        ) : (
          <input
            value={defaultText}
            onInput={(event) => setDefaultText((event.target as HTMLInputElement).value)}
          />
        )}
      </label>
      {error && <p class="error-text">{error}</p>}
    </Modal>
  );
}

/** "Packed for Mexico" -> "packedForMexico" */
function toFieldKey(label: string): string {
  const words = label
    .trim()
    .replace(/[^a-zA-Z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const key = words
    .map((word, index) =>
      index === 0 ? word.toLowerCase() : word[0]?.toUpperCase() + word.slice(1).toLowerCase(),
    )
    .join("");
  return /^[a-zA-Z]/.test(key) ? key : "";
}

function parseDefault(fieldType: FieldType, text: string): FieldValue {
  if (fieldType === "boolean") return text === "true";
  if (fieldType === "number") return text.trim() === "" ? null : Number(text);
  return text;
}
