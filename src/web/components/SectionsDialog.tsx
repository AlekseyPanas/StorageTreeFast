import { useState } from "preact/hooks";
import type { InventoryOperation } from "../../shared/domain/operations.ts";
import { useApp } from "../state/appContext.tsx";
import { Modal } from "./Modal.tsx";

/**
 * Lists the sections in table order and lets the user add, rename, reorder and
 * delete them. Deleting a section only takes it off items; the items stay.
 */
export function SectionsDialog({ onClose }: { onClose: () => void }) {
  const { store, notify } = useApp();
  const sections = store.snapshot?.sections ?? [];
  const items = store.snapshot?.items ?? [];
  const [newName, setNewName] = useState("");
  const [error, setError] = useState<string | null>(null);

  const run = async (operation: InventoryOperation, success: string) => {
    const result = await store.apply([operation]);
    setError(result);
    if (!result) notify(success, "success");
    return !result;
  };

  const add = async () => {
    const name = newName.trim();
    if (await run({ type: "create_section", section: { name, description: "" } }, `Added ${name}`))
      setNewName("");
  };
  const rename = (name: string) => {
    const renamed = prompt(`Rename section "${name}" to:`, name)?.trim();
    if (renamed && renamed !== name)
      void run(
        { type: "update_section", name, changes: { name: renamed } },
        `Renamed to ${renamed}`,
      );
  };
  const move = (name: string, position: number) =>
    void run({ type: "update_section", name, changes: {}, position }, `Moved ${name}`);
  const remove = (name: string, count: number) => {
    const question = `Delete the section "${name}"? ${count} item(s) will no longer be listed under it; the items themselves stay.`;
    if (confirm(question)) void run({ type: "delete_section", name }, `Deleted section ${name}`);
  };

  return (
    <Modal title="Sections" onClose={onClose}>
      <p class="hint">
        Sections split the table into segments when "By section" is on. An item can be in several
        sections; set them in the item's details.
      </p>
      <ol class="section-list">
        {sections.map((section, index) => (
          <SectionRow
            key={section.name}
            name={section.name}
            count={items.filter((item) => item.sections.includes(section.name)).length}
            isFirst={index === 0}
            isLast={index === sections.length - 1}
            onMove={(offset) => move(section.name, index + offset)}
            onRename={() => rename(section.name)}
            onDelete={(count) => remove(section.name, count)}
          />
        ))}
      </ol>
      <form
        class="section-add-form"
        onSubmit={(event) => {
          event.preventDefault();
          void add();
        }}
      >
        <input
          value={newName}
          placeholder="New section name"
          onInput={(event) => setNewName((event.target as HTMLInputElement).value)}
        />
        <button class="primary" type="submit" disabled={!newName.trim()}>
          Add
        </button>
      </form>
      {error && <p class="error-text">{error}</p>}
    </Modal>
  );
}

interface SectionRowProps {
  name: string;
  count: number;
  isFirst: boolean;
  isLast: boolean;
  onMove: (offset: number) => void;
  onRename: () => void;
  onDelete: (count: number) => void;
}

function SectionRow(props: SectionRowProps) {
  return (
    <li>
      <span class="section-list-name">{props.name}</span>
      <span class="muted">{props.count}</span>
      <span class="section-list-actions">
        <button
          disabled={props.isFirst}
          onClick={() => props.onMove(-1)}
          aria-label={`Move ${props.name} up`}
        >
          ↑
        </button>
        <button
          disabled={props.isLast}
          onClick={() => props.onMove(1)}
          aria-label={`Move ${props.name} down`}
        >
          ↓
        </button>
        <button onClick={props.onRename}>Rename</button>
        <button class="danger" onClick={() => props.onDelete(props.count)}>
          Delete
        </button>
      </span>
    </li>
  );
}
