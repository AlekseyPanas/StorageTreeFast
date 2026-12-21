import { useState } from "preact/hooks";
import type { ItemView } from "../../../shared/api/contracts.ts";
import type { FieldDefinition } from "../../../shared/domain/item.ts";
import type { InventoryOperation } from "../../../shared/domain/operations.ts";
import { FieldCell } from "../../components/FieldCell.tsx";
import { FindHighlight } from "../../components/FindHighlight.tsx";
import { matchesFind } from "../../lib/find.ts";
import { KIND_ICONS, fieldValueOf } from "../../lib/itemDisplay.ts";
import { groupAt, type ListEntry } from "../../lib/grouping.ts";
import type { NewItem } from "../../../shared/domain/operations.ts";
import { GroupBar } from "./GroupBar.tsx";
import { useApp } from "../../state/appContext.tsx";
import { type SingleLineColumns, TEXT_COLUMNS } from "./columnText.ts";
import type { ColumnId, useColumnWidths } from "./columnWidths.ts";
import type { SortKey, SortOrder } from "./sortItems.ts";

type ColumnWidths = ReturnType<typeof useColumnWidths>;

interface ItemsTableProps {
  entries: ListEntry[];
  /** Rows currently shown (after search), for column progress and bulk actions. */
  rows: ItemView[];
  allItems: ItemView[];
  fields: FieldDefinition[];
  columns: ColumnId[];
  widths: ColumnWidths;
  sort: SortOrder;
  onSort: (key: SortKey) => void;
  /** Items are grouped by section, so the section chips would only repeat the group bars. */
  hideSections: boolean;
  singleLine: SingleLineColumns;
  onToggleGroup: (path: string) => void;
  onAddToGroup: (draft: Partial<NewItem>) => void;
}

const COLUMN_LABELS: Record<string, string> = {
  name: "Name",
  placement: "Placement",
  tags: "Tags",
};

/**
 * One line per item so many fit on screen; full text is in each cell's tooltip and
 * the item drawer. Columns are resized by dragging the edge of their header.
 */
export function ItemsTable(props: ItemsTableProps) {
  const { columns, widths, fields } = props;
  const { openItem } = useApp();
  const fieldsByColumn = new Map(fields.map((field) => [`field:${field.key}`, field]));
  const tableWidth = columns.reduce((total, column) => total + widths.widthOf(column), 0);
  // Cut columns are styled through classes on the table, e.g. "single-line-name".
  const singleLineClasses = TEXT_COLUMNS.filter((column) => props.singleLine.isSingleLine(column))
    .map((column) => ` single-line-${column}`)
    .join("");

  return (
    <table class={`items-table${singleLineClasses}`} style={{ width: `${tableWidth}px` }}>
      <colgroup>
        {columns.map((column) => (
          <col key={column} style={{ width: `${widths.widthOf(column)}px` }} />
        ))}
      </colgroup>
      <thead>
        <tr>
          {columns.map((column) => {
            const field = fieldsByColumn.get(column);
            return (
              <th key={column} class={field ? "field-header" : "sortable"}>
                {field ? (
                  <FieldHeader
                    field={field}
                    rows={props.rows}
                    allItems={props.allItems}
                    onSort={() => props.onSort(`field:${field.key}`)}
                  />
                ) : (
                  <span class="header-label" onClick={() => props.onSort(sortKeyOf(column))}>
                    {COLUMN_LABELS[column] ?? "#"}
                    {props.sort.key === sortKeyOf(column) && (props.sort.ascending ? " ▲" : " ▼")}
                  </span>
                )}
                {TEXT_COLUMNS.includes(column) && (
                  <SingleLineToggle column={column} singleLine={props.singleLine} />
                )}
                <ColumnResizer column={column} widths={widths} />
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {props.entries.map((entry) =>
          entry.type === "divider" ? (
            <tr
              key={`divider:${entry.path}`}
              class="group-divider"
              style={{ "--depth": entry.depth }}
              onClick={() => props.onToggleGroup(entry.path)}
            >
              <td colSpan={columns.length}>
                <GroupBar entry={entry} onAdd={() => props.onAddToGroup(entry.draft)} />
              </td>
            </tr>
          ) : (
            <ItemRow
              key={`${entry.path}:${entry.item.id}`}
              item={entry.item}
              columns={columns}
              fieldsByColumn={fieldsByColumn}
              hideSections={props.hideSections}
              groupTag={groupAt(entry.path, "tag")}
              onOpen={() => openItem(entry.item.id)}
            />
          ),
        )}
      </tbody>
    </table>
  );
}

function sortKeyOf(column: ColumnId): SortKey {
  return column === "tags" ? "relevance" : column;
}

/** Switches a text column between its full text and a single line cut with "…". */
function SingleLineToggle(props: { column: ColumnId; singleLine: SingleLineColumns }) {
  const isSingleLine = props.singleLine.isSingleLine(props.column);
  const label = COLUMN_LABELS[props.column] ?? props.column;
  return (
    <button
      class={`single-line-toggle${isSingleLine ? " active" : ""}`}
      onClick={(event) => {
        event.stopPropagation();
        props.singleLine.toggle(props.column);
      }}
      aria-pressed={isSingleLine}
      aria-label={isSingleLine ? `Show full ${label}` : `Cut ${label} to one line`}
      title={
        isSingleLine
          ? "Showing one line (…). Click to show the full text"
          : "Showing the full text. Click to cut to one line"
      }
    >
      {isSingleLine ? "⋯" : "¶"}
    </button>
  );
}

/** Drag handle on the right edge of a header; the width is saved when the drag ends. */
function ColumnResizer({ column, widths }: { column: ColumnId; widths: ColumnWidths }) {
  const startDrag = (event: PointerEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget as HTMLElement;
    const startX = event.clientX;
    const startWidth = widths.widthOf(column);
    handle.setPointerCapture(event.pointerId);
    const widthAt = (moveEvent: PointerEvent) => startWidth + moveEvent.clientX - startX;
    const onMove = (moveEvent: PointerEvent) => widths.resize(column, widthAt(moveEvent), false);
    const onUp = (upEvent: PointerEvent) => {
      widths.resize(column, widthAt(upEvent), true);
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
  };
  return (
    <span
      class="column-resizer"
      onPointerDown={startDrag}
      onClick={(event) => event.stopPropagation()}
      onDblClick={() => widths.reset()}
      title="Drag to resize · double-click to reset all widths"
    />
  );
}

function ItemRow(props: {
  item: ItemView;
  columns: ColumnId[];
  fieldsByColumn: Map<string, FieldDefinition>;
  hideSections: boolean;
  /** The tag this row is grouped under, not repeated in its Tags cell. */
  groupTag: string | null;
  onOpen: () => void;
}) {
  const { item } = props;
  const { findNeedle } = useApp();
  return (
    <tr
      class={`item-row kind-${item.kind}`}
      data-find-match={matchesFind(item, findNeedle) || undefined}
      onClick={props.onOpen}
    >
      {props.columns.map((column) => {
        const field = props.fieldsByColumn.get(column);
        if (field)
          return (
            <td key={column} class="field-cell" onClick={(event) => event.stopPropagation()}>
              <FieldCell item={item} field={field} />
            </td>
          );
        return (
          <ItemCell
            key={column}
            item={item}
            column={column}
            hideSections={props.hideSections}
            groupTag={props.groupTag}
          />
        );
      })}
    </tr>
  );
}

function ItemCell(props: {
  item: ItemView;
  column: ColumnId;
  hideSections: boolean;
  groupTag: string | null;
}) {
  const { item, column } = props;
  if (column === "name") {
    return (
      <td
        class="name-cell"
        title={item.contents ? `${item.name}\ncontains: ${item.contents}` : item.name}
      >
        <span class="kind-icon">{KIND_ICONS[item.kind]}</span>
        <span class="item-name">
          <FindHighlight text={item.name} />
        </span>
        {item.photos.length > 0 && <span class="photo-mark"> 📷</span>}
        {item.contents && (
          <span class="item-contents">
            {" · "}
            <FindHighlight text={item.contents} />
          </span>
        )}
      </td>
    );
  }
  if (column === "placement") {
    const partOf = item.matterLabel ? ` · part of ${item.matterLabel}` : "";
    return (
      <td class="placement-cell" title={`${item.volumeLabel}${partOf}`}>
        {item.volumeLabel}
        {partOf && <span class="subtle">{partOf}</span>}
      </td>
    );
  }
  if (column === "tags") {
    const sections = props.hideSections ? [] : item.sections;
    const tags = item.tags.filter((tag) => tag !== props.groupTag);
    const labels = [...sections, ...tags];
    return (
      <td class="tags-cell" title={labels.join("\n")}>
        {sections.map((section) => (
          <span key={`section:${section}`} class="tag section-tag">
            {section}
          </span>
        ))}
        {tags.map((tag) => (
          <span key={tag} class="tag">
            {tag}
          </span>
        ))}
      </td>
    );
  }
  return <td class="id-cell">{item.id}</td>;
}

interface FieldHeaderProps {
  field: FieldDefinition;
  rows: ItemView[];
  allItems: ItemView[];
  onSort: () => void;
}

/** Compact column header; progress and bulk actions (e.g. clearing every "packed" mark) are in its menu. */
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

  const isBoolean = field.type === "boolean";
  return (
    <>
      <span
        class="header-label"
        onClick={() => setOpen(!open)}
        title={`${field.label}${isBoolean ? ` · ${checkedShown}/${rows.length} checked` : ""}\nSearch with ${field.key}=…`}
      >
        {field.label}
      </span>
      {open && (
        <div class="menu">
          <p class="menu-title">
            {field.label}
            {isBoolean && ` · ${checkedShown} of ${rows.length} shown checked`}
          </p>
          <button
            onClick={() => {
              setOpen(false);
              onSort();
            }}
          >
            Sort by this column
          </button>
          {isBoolean && (
            <button onClick={() => setValue(rows, true)}>Check all shown ({rows.length})</button>
          )}
          {isBoolean && <button onClick={() => setValue(rows, false)}>Uncheck all shown</button>}
          {isBoolean && (
            <button onClick={() => setValue(allItems, false)}>Reset: uncheck every item</button>
          )}
          <button class="danger" onClick={deleteColumn}>
            Delete column
          </button>
        </div>
      )}
    </>
  );
}
