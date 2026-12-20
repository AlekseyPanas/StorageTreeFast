import { useState } from "preact/hooks";
import { formatPlacement, tryParsePlacement } from "../../../shared/domain/placementSyntax.ts";
import { useApp } from "../../state/appContext.tsx";
import { ItemPicker } from "./ItemPicker.tsx";

interface PlacementInputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  selfId?: number;
  hint: string;
}

/**
 * Edits a placement expression. Shows the expression with names as you type
 * and flags syntax errors; the picker appends a parent without remembering ids.
 */
export function PlacementInput({ label, value, onChange, selfId, hint }: PlacementInputProps) {
  const { store } = useApp();
  const [picking, setPicking] = useState(false);
  const [maybe, setMaybe] = useState(false);

  const parsed = tryParsePlacement(value);
  const preview = parsed.expression
    ? formatPlacement(
        parsed.expression,
        (itemId) => store.itemsById.get(itemId)?.name ?? `⚠ unknown #${itemId}`,
      )
    : null;

  const append = (itemId: number) => {
    const reference = `${itemId}${maybe ? "?" : ""}`;
    onChange(value.trim() ? `${value.trim()}, ${reference}` : reference);
    setPicking(false);
  };

  return (
    <div class="form-row placement-input">
      <span class="label-row">
        {label}
        <span class="hint">{hint}</span>
      </span>
      <div class="input-with-button">
        <input
          value={value}
          onInput={(event) => onChange((event.target as HTMLInputElement).value)}
          placeholder="e.g. 376, 678?"
        />
        <button type="button" onClick={() => setPicking(!picking)}>
          + Pick
        </button>
      </div>
      {parsed.error ? (
        <div class="error-text">{parsed.error.message}</div>
      ) : (
        preview && <div class="placement-preview">{preview}</div>
      )}
      {picking && (
        <div class="pick-panel">
          <ItemPicker
            placeholder="Search for a parent…"
            onPick={(item) => append(item.id)}
            excludeIds={selfId === undefined ? [] : [selfId]}
            autoFocus
          />
          <label class="inline-check">
            <input
              type="checkbox"
              checked={maybe}
              onChange={(event) => setMaybe((event.target as HTMLInputElement).checked)}
            />{" "}
            only maybe (adds “?”)
          </label>
        </div>
      )}
    </div>
  );
}
