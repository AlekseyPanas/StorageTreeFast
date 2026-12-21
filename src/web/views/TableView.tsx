import type { ComponentChildren } from "preact";
import { useMemo, useState } from "preact/hooks";
import type { ItemView } from "../../shared/api/contracts.ts";
import type { FieldDefinition } from "../../shared/domain/item.ts";
import { AddColumnDialog } from "../components/AddColumnDialog.tsx";
import { SectionsDialog } from "../components/SectionsDialog.tsx";
import { matchesFind } from "../lib/find.ts";
import { arrangeEntries, type ListEntry } from "../lib/grouping.ts";
import { useApp } from "../state/appContext.tsx";
import { NARROW_SCREEN_QUERY, useMediaQuery } from "../state/useMediaQuery.ts";
import { type Arrangement, useArrangement } from "../state/useArrangement.ts";
import { useStoredState } from "../state/useStoredState.ts";
import { ArrangeBar } from "./items/ArrangeBar.tsx";
import { type SingleLineColumns, TEXT_COLUMNS, useSingleLineColumns } from "./items/columnText.ts";
import { type ColumnId, useColumnWidths } from "./items/columnWidths.ts";
import { ItemsTable } from "./items/ItemsTable.tsx";
import { ItemTiles } from "./items/ItemTiles.tsx";
import { type SortKey, sortItems } from "./items/sortItems.ts";

/** Rows rendered at once; more on demand keeps phones responsive. */
const PAGE_SIZE = 300;
const PHONE_FIELD_KEY = "storage-tree:phone-column";
const LAYOUT_KEY = "storage-tree:items-layout";
const SHOW_CHECKLISTS_KEY = "storage-tree:show-checklists";

type Layout = "table" | "tiles";

/** The Items tab: every item (or the search results) as a compact table or as tiles. */
export function TableView() {
  const { store, startNewItem, findNeedle } = useApp();
  const snapshot = store.snapshot;
  const isNarrow = useMediaQuery(NARROW_SCREEN_QUERY);
  const [arrangement, setArrangement] = useArrangement();
  const [rowLimit, setRowLimit] = useState(PAGE_SIZE);
  const [dialog, setDialog] = useState<"column" | "sections" | null>(null);
  const [collapsed, toggleGroup] = useCollapsedGroups();
  const [layout, setLayout] = useStoredState(LAYOUT_KEY, "table");
  // Phones have room for one checklist column (table or tiles); the choice is remembered.
  const [phoneFieldKey, setPhoneFieldKey] = useStoredState(PHONE_FIELD_KEY, "");
  const widths = useColumnWidths(isNarrow ? "narrow" : "wide");
  const singleLine = useSingleLineColumns();
  // Checklist columns (e.g. packing) are only needed sometimes; hiding them declutters.
  const [showChecklists, setShowChecklists] = useStoredState(SHOW_CHECKLISTS_KEY, "1");

  const { rows, entries } = useItemEntries(arrangement, collapsed);

  if (!snapshot) return null;
  const checklistsShown = showChecklists === "1";
  const shownFields = visibleFields(snapshot.fields, checklistsShown, isNarrow, phoneFieldKey);

  const toggleSort = (key: SortKey) => setArrangement(withSortToggled(arrangement, key));
  const shownEntries = entries.slice(
    0,
    Math.max(rowLimit, lastMatchIndex(entries, findNeedle) + 1),
  );

  return (
    <div class="table-view">
      <ItemsToolbar
        shownCount={rows.length}
        totalCount={snapshot.items.length}
        layout={layout as Layout}
        onLayoutChange={setLayout}
        onManageSections={() => setDialog("sections")}
        onAddColumn={() => setDialog("column")}
        onAddItem={() => startNewItem({})}
      >
        <ViewOptions
          fields={snapshot.fields}
          checklistsShown={checklistsShown}
          onChecklistsShownChange={(shown) => setShowChecklists(shown ? "1" : "0")}
          phoneFieldKey={isNarrow ? phoneFieldKey : null}
          onPhoneFieldChange={setPhoneFieldKey}
          singleLine={layout === "tiles" ? singleLine : null}
        />
      </ItemsToolbar>
      <ArrangeBar arrangement={arrangement} fields={snapshot.fields} onChange={setArrangement} />

      <div class="table-scroll">
        {layout === "tiles" ? (
          <ItemTiles
            entries={shownEntries}
            fields={shownFields}
            singleLine={singleLine}
            onToggleGroup={toggleGroup}
            onAddToGroup={startNewItem}
          />
        ) : (
          <ItemsTable
            entries={shownEntries}
            rows={rows}
            allItems={snapshot.items}
            fields={shownFields}
            columns={columnsFor(shownFields, isNarrow)}
            widths={widths}
            sort={arrangement.sort}
            onSort={toggleSort}
            hideSections={arrangement.levels.includes("section")}
            singleLine={singleLine}
            onToggleGroup={toggleGroup}
            onAddToGroup={startNewItem}
          />
        )}
        {entries.length > shownEntries.length && (
          <button class="show-more" onClick={() => setRowLimit(shownEntries.length + PAGE_SIZE)}>
            Show {Math.min(PAGE_SIZE, entries.length - shownEntries.length)} more
          </button>
        )}
      </div>

      {dialog === "column" && <AddColumnDialog onClose={() => setDialog(null)} />}
      {dialog === "sections" && <SectionsDialog onClose={() => setDialog(null)} />}
    </div>
  );
}

/** Rows are shown in pages, but never so few that a Find match is left out. */
function lastMatchIndex(entries: ListEntry[], findNeedle: string): number {
  if (!findNeedle) return -1;
  return entries.findLastIndex(
    (entry) => entry.type === "item" && matchesFind(entry.item, findNeedle),
  );
}

/** Clicking the current sort column flips its direction; another column sorts ascending. */
function withSortToggled(arrangement: Arrangement, key: SortKey): Arrangement {
  const { sort } = arrangement;
  return {
    ...arrangement,
    sort: sort.key === key ? { key, ascending: !sort.ascending } : { key, ascending: true },
  };
}

/** Groups the user folded away, by their path; not remembered across visits. */
function useCollapsedGroups(): [ReadonlySet<string>, (path: string) => void] {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const toggle = (path: string) => {
    const next = new Set(collapsed);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    setCollapsed(next);
  };
  return [collapsed, toggle];
}

/** Checklist columns to show: none when hidden, the chosen one on phones, all otherwise. */
function visibleFields(
  fields: FieldDefinition[],
  shown: boolean,
  isNarrow: boolean,
  phoneFieldKey: string,
): FieldDefinition[] {
  if (!shown) return [];
  return isNarrow ? fields.filter((field) => field.key === phoneFieldKey) : fields;
}

/** The visible items in display order, and the same arranged into nested groups. */
function useItemEntries(
  arrangement: Arrangement,
  collapsed: ReadonlySet<string>,
): { rows: ItemView[]; entries: ListEntry[] } {
  const { store, search, visibleIds, findNeedle } = useApp();
  const snapshot = store.snapshot;
  const rows = useMemo(() => {
    if (!snapshot) return [];
    const relevanceOrder = new Map(
      search.result?.hits.map((hit, index) => [hit.itemId, index]) ?? [],
    );
    const shown = snapshot.items.filter((item) => visibleIds === null || visibleIds.has(item.id));
    return sortItems(shown, arrangement.sort, relevanceOrder, snapshot.fields);
  }, [snapshot, visibleIds, search.result, arrangement.sort]);

  const entries = useMemo(
    () =>
      arrangeEntries(
        rows,
        arrangement.levels,
        { sections: snapshot?.sections ?? [] },
        collapsed,
        (item) => matchesFind(item, findNeedle),
      ),
    [rows, arrangement.levels, collapsed, snapshot, findNeedle],
  );

  return { rows, entries };
}

/** Phones show the checklist column, the name and where it is; wide screens show everything. */
function columnsFor(fields: FieldDefinition[], isNarrow: boolean): ColumnId[] {
  const fieldColumns = fields.map((field): ColumnId => `field:${field.key}`);
  return isNarrow
    ? [...fieldColumns, "name", "placement"]
    : [...fieldColumns, "name", "placement", "tags", "id"];
}

interface ItemsToolbarProps {
  shownCount: number;
  totalCount: number;
  layout: Layout;
  onLayoutChange: (layout: Layout) => void;
  /** Controls that depend on the layout, shown before the actions. */
  children: ComponentChildren;
  onManageSections: () => void;
  onAddColumn: () => void;
  onAddItem: () => void;
}

function ItemsToolbar(props: ItemsToolbarProps) {
  return (
    <div class="view-toolbar">
      <span class="muted">
        {props.shownCount} of {props.totalCount}
      </span>
      <div class="segmented" role="group" aria-label="Layout">
        {(["table", "tiles"] as Layout[]).map((option) => (
          <button
            key={option}
            class={props.layout === option ? "active" : ""}
            onClick={() => props.onLayoutChange(option)}
          >
            {option === "table" ? "☰ Table" : "▦ Tiles"}
          </button>
        ))}
      </div>
      {props.children}
      <div class="toolbar-actions">
        <button onClick={props.onManageSections}>Sections</button>
        <button onClick={props.onAddColumn}>+ Column</button>
        <button class="primary" onClick={props.onAddItem}>
          + Item
        </button>
      </div>
    </div>
  );
}

/**
 * The checklist show/hide button, the phone's checklist column picker, and (for tiles,
 * which have no column headers) the one-line toggles.
 */
function ViewOptions(props: {
  fields: FieldDefinition[];
  checklistsShown: boolean;
  onChecklistsShownChange: (shown: boolean) => void;
  /** The phone's checklist column, or null on wide screens. */
  phoneFieldKey: string | null;
  onPhoneFieldChange: (key: string) => void;
  /** Present only when the one-line toggles apply. */
  singleLine: SingleLineColumns | null;
}) {
  const hasFields = props.fields.length > 0;
  return (
    <>
      {hasFields && (
        <button
          class={props.checklistsShown ? "active-toggle" : ""}
          aria-pressed={props.checklistsShown}
          onClick={() => props.onChecklistsShownChange(!props.checklistsShown)}
          title="Show or hide your checklist columns (Prep1, …)"
        >
          ☑ Checklists
        </button>
      )}
      {hasFields && props.checklistsShown && props.phoneFieldKey !== null && (
        <PhoneFieldPicker
          fields={props.fields}
          value={props.phoneFieldKey}
          onChange={props.onPhoneFieldChange}
        />
      )}
      {props.singleLine && <OneLineToggles singleLine={props.singleLine} />}
    </>
  );
}

/** Phones have room for one checklist column; this picks which. */
function PhoneFieldPicker(props: {
  fields: FieldDefinition[];
  value: string;
  onChange: (key: string) => void;
}) {
  return (
    <select
      class="compact-select"
      value={props.value}
      aria-label="Checklist column to show"
      onChange={(event) => props.onChange((event.target as HTMLSelectElement).value)}
    >
      <option value="">No checklist column</option>
      {props.fields.map((field) => (
        <option key={field.key} value={field.key}>
          ☑ {field.label}
        </option>
      ))}
    </select>
  );
}

const ONE_LINE_LABELS: Record<string, string> = {
  name: "Name",
  placement: "Placement",
  tags: "Tags",
};

/** In tiles there are no column headers, so the one-line choices are offered here. */
function OneLineToggles({ singleLine }: { singleLine: SingleLineColumns }) {
  return (
    <span
      class="one-line-toggles"
      title="Cut these to one line (…) instead of showing the full text"
    >
      One line:
      {TEXT_COLUMNS.map((column) => (
        <button
          key={column}
          class={singleLine.isSingleLine(column) ? "active" : ""}
          aria-pressed={singleLine.isSingleLine(column)}
          onClick={() => singleLine.toggle(column)}
        >
          {ONE_LINE_LABELS[column]}
        </button>
      ))}
    </span>
  );
}
