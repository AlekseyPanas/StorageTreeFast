import { useMemo, useState } from "preact/hooks";
import type { ItemView } from "../../shared/api/contracts.ts";
import type { FieldDefinition } from "../../shared/domain/item.ts";
import type { InventoryOperation } from "../../shared/domain/operations.ts";
import { AddColumnDialog } from "../components/AddColumnDialog.tsx";
import { FieldCell } from "../components/FieldCell.tsx";
import { useApp } from "../state/appContext.tsx";
import { NARROW_SCREEN_QUERY, useMediaQuery } from "../state/useMediaQuery.ts";
import { KIND_ICONS, fieldValueOf, pathLabel } from "../lib/itemDisplay.ts";

type SortKey = "relevance" | "name" | "location" | "id" | `field:${string}`;

/** Rows rendered at once; more on demand keeps phones responsive. */
const PAGE_SIZE = 200;
const PHONE_FIELD_KEY = "storage-tree:phone-column";

export function TableView() {
  const { store, search, visibleIds, openItem, startNewItem } = useApp();
  const snapshot = store.snapshot;
  const [sortKey, setSortKey] = useState<SortKey>("relevance");
  const [ascending, setAscending] = useState(true);
  const [rowLimit, setRowLimit] = useState(PAGE_SIZE);
  const [addingColumn, setAddingColumn] = useState(false);
  const isNarrow = useMediaQuery(NARROW_SCREEN_QUERY);
  // Phones have room for one checklist column; the choice is remembered.
  const [phoneFieldKey, setPhoneFieldKey] = useState(
    () => localStorage.getItem(PHONE_FIELD_KEY) ?? "",
  );
  const choosePhoneField = (key: string) => {
    setPhoneFieldKey(key);
    localStorage.setItem(PHONE_FIELD_KEY, key);
  };

  const rows = useMemo(() => {
    if (!snapshot) return [];
    const relevanceOrder = new Map(
      search.result?.hits.map((hit, index) => [hit.itemId, index]) ?? [],
    );
    const shown = snapshot.items.filter((item) => visibleIds === null || visibleIds.has(item.id));
    return sortItems(shown, sortKey, ascending, relevanceOrder, snapshot.fields);
  }, [snapshot, visibleIds, search.result, sortKey, ascending]);

  if (!snapshot) return null;
  const fields = isNarrow
    ? snapshot.fields.filter((field) => field.key === phoneFieldKey)
    : snapshot.fields;

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) setAscending(!ascending);
    else {
      setSortKey(key);
      setAscending(true);
    }
  };

  return (
    <div class="table-view">
      <div class="view-toolbar">
        <span class="muted">
          {rows.length} of {snapshot.items.length} items
        </span>
        {isNarrow && snapshot.fields.length > 0 && (
          <select
            class="compact-select"
            value={phoneFieldKey}
            onChange={(event) => choosePhoneField((event.target as HTMLSelectElement).value)}
          >
            <option value="">No checklist column</option>
            {snapshot.fields.map((field) => (
              <option key={field.key} value={field.key}>
                ☑ {field.label}
              </option>
            ))}
          </select>
        )}
        <div class="toolbar-actions">
          <button onClick={() => setAddingColumn(true)}>+ Column</button>
          <button class="primary" onClick={() => startNewItem({})}>
            + Item
          </button>
        </div>
      </div>

      <div class="table-scroll">
        <table class="items-table">
          <thead>
            <tr>
              {fields.map((field) => (
                <FieldHeader
                  key={field.key}
                  field={field}
                  rows={rows}
                  allItems={snapshot.items}
                  onSort={() => toggleSort(`field:${field.key}`)}
                />
              ))}
              <SortHeader
                label="Name"
                sortKey="name"
                current={sortKey}
                ascending={ascending}
                onSort={toggleSort}
              />
              <SortHeader
                label="Location"
                sortKey="location"
                current={sortKey}
                ascending={ascending}
                onSort={toggleSort}
              />
              <th>Placement</th>
              <th>Tags</th>
              <SortHeader
                label="#"
                sortKey="id"
                current={sortKey}
                ascending={ascending}
                onSort={toggleSort}
              />
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, rowLimit).map((item) => (
              <tr key={item.id} onClick={() => openItem(item.id)}>
                {fields.map((field) => (
                  <td
                    key={field.key}
                    class="field-cell"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <FieldCell item={item} field={field} />
                  </td>
                ))}
                <td class="name-cell">
                  <span class="kind-icon" title={item.kind}>
                    {KIND_ICONS[item.kind]}
                  </span>
                  <span class="item-name">{item.name}</span>
                  {item.photos.length > 0 && <span title="Has photos"> 📷</span>}
                  {item.contents && <div class="subtle">contains: {item.contents}</div>}
                </td>
                <td class="path-cell">{pathLabel(item)}</td>
                <td class="placement-cell" title={item.volume}>
                  {item.volumeLabel}
                  {item.matterLabel && <div class="subtle">part of {item.matterLabel}</div>}
                </td>
                <td class="tags-cell">
                  {item.tags.map((tag) => (
                    <span key={tag} class="tag">
                      {tag}
                    </span>
                  ))}
                </td>
                <td class="muted">{item.id}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows.length > rowLimit && (
          <button class="show-more" onClick={() => setRowLimit(rowLimit + PAGE_SIZE)}>
            Show {Math.min(PAGE_SIZE, rows.length - rowLimit)} more
          </button>
        )}
      </div>

      {addingColumn && <AddColumnDialog onClose={() => setAddingColumn(false)} />}
    </div>
  );
}

function SortHeader(props: {
  label: string;
  sortKey: SortKey;
  current: SortKey;
  ascending: boolean;
  onSort: (key: SortKey) => void;
}) {
  return (
    <th class="sortable" onClick={() => props.onSort(props.sortKey)}>
      {props.label}
      {props.current === props.sortKey ? (props.ascending ? " ▲" : " ▼") : ""}
    </th>
  );
}

interface FieldHeaderProps {
  field: FieldDefinition;
  rows: ItemView[];
  allItems: ItemView[];
  onSort: () => void;
}

/** Column header with progress and bulk actions, e.g. clearing every "packed" checkmark after a trip. */
function FieldHeader({ field, rows, allItems, onSort }: FieldHeaderProps) {
  const { store, notify } = useApp();
  const [open, setOpen] = useState(false);
  const checkedShown = rows.filter((item) => fieldValueOf(item, field) === true).length;

  const setValue = async (items: ItemView[], value: boolean) => {
    setOpen(false);
    const operations: InventoryOperation[] = items
      .filter((item) => fieldValueOf(item, field) !== value)
      .map((item) => ({
        type: "update_item",
        itemId: item.id,
        changes: { fields: { [field.key]: value } },
      }));
    if (operations.length === 0) return;
    const error = await store.apply(operations);
    notify(
      error ?? `Set ${field.label} on ${operations.length} items`,
      error ? "error" : "success",
    );
  };

  const deleteColumn = async () => {
    setOpen(false);
    if (!confirm(`Delete the column "${field.label}" and its values on every item?`)) return;
    const error = await store.apply([{ type: "delete_field", key: field.key }]);
    notify(error ?? `Deleted column ${field.label}`, error ? "error" : "success");
  };

  return (
    <th class="field-header">
      <span class="sortable" onClick={onSort} title={`Search with ${field.key}=…`}>
        {field.label}
      </span>
      {field.type === "boolean" && checkedShown > 0 && (
        <span class="field-progress">
          {checkedShown}/{rows.length}
        </span>
      )}
      <button
        class="menu-button"
        onClick={() => setOpen(!open)}
        aria-label={`${field.label} column actions`}
      >
        ▾
      </button>
      {open && (
        <div class="menu">
          {field.type === "boolean" && (
            <button onClick={() => setValue(rows, true)}>Check all shown ({rows.length})</button>
          )}
          {field.type === "boolean" && (
            <button onClick={() => setValue(rows, false)}>Uncheck all shown</button>
          )}
          {field.type === "boolean" && (
            <button onClick={() => setValue(allItems, false)}>Reset: uncheck every item</button>
          )}
          <button class="danger" onClick={deleteColumn}>
            Delete column
          </button>
        </div>
      )}
    </th>
  );
}

function sortItems(
  items: ItemView[],
  sortKey: SortKey,
  ascending: boolean,
  relevanceOrder: Map<number, number>,
  fields: FieldDefinition[],
): ItemView[] {
  const direction = ascending ? 1 : -1;
  const keyOf = (item: ItemView): string | number => {
    if (sortKey === "relevance") return relevanceOrder.get(item.id) ?? Number.MAX_SAFE_INTEGER;
    if (sortKey === "id") return item.id;
    if (sortKey === "location") return pathLabel(item).toLowerCase();
    if (sortKey === "name") return item.name.toLowerCase();
    const field = fields.find((candidate) => `field:${candidate.key}` === sortKey);
    const value = field ? fieldValueOf(item, field) : null;
    return typeof value === "boolean" ? (value ? 0 : 1) : String(value ?? "").toLowerCase();
  };

  // With no search, "relevance" means alphabetical.
  const effectiveKeyOf =
    sortKey === "relevance" && relevanceOrder.size === 0
      ? (item: ItemView) => item.name.toLowerCase()
      : keyOf;
  return [...items].sort((first, second) => {
    const firstKey = effectiveKeyOf(first);
    const secondKey = effectiveKeyOf(second);
    if (firstKey < secondKey) return -direction;
    if (firstKey > secondKey) return direction;
    return 0;
  });
}
