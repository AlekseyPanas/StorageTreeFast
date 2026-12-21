import type { ItemView } from "../../../shared/api/contracts.ts";
import type { FieldDefinition } from "../../../shared/domain/item.ts";
import { FieldCell } from "../../components/FieldCell.tsx";
import { FindHighlight } from "../../components/FindHighlight.tsx";
import { matchesFind } from "../../lib/find.ts";
import { KIND_ICONS, fieldValueOf, formatFieldValue } from "../../lib/itemDisplay.ts";
import { groupAt, type ListEntry } from "../../lib/grouping.ts";
import type { NewItem } from "../../../shared/domain/operations.ts";
import { useApp } from "../../state/appContext.tsx";
import { type SingleLineColumns, TEXT_COLUMNS } from "./columnText.ts";
import { GroupBar } from "./GroupBar.tsx";

interface ItemTilesProps {
  entries: ListEntry[];
  fields: FieldDefinition[];
  singleLine: SingleLineColumns;
  onToggleGroup: (path: string) => void;
  onAddToGroup: (draft: Partial<NewItem>) => void;
}

/**
 * Items as compact boxes that fill each row left to right, then top to bottom, in
 * the same order (and under the same section bars) as the table.
 */
export function ItemTiles(props: ItemTilesProps) {
  const { openItem } = useApp();
  const singleLineClasses = TEXT_COLUMNS.filter((column) => props.singleLine.isSingleLine(column))
    .map((column) => ` single-line-${column}`)
    .join("");
  return (
    <div class={`tiles${singleLineClasses}`}>
      {props.entries.map((entry) =>
        entry.type === "divider" ? (
          <div
            key={`divider:${entry.path}`}
            class="tile-divider"
            style={{ "--depth": entry.depth }}
            onClick={() => props.onToggleGroup(entry.path)}
          >
            <GroupBar entry={entry} onAdd={() => props.onAddToGroup(entry.draft)} />
          </div>
        ) : (
          <ItemTile
            key={`${entry.path}:${entry.item.id}`}
            item={entry.item}
            fields={props.fields}
            groupTag={groupAt(entry.path, "tag")}
            onOpen={() => openItem(entry.item.id)}
          />
        ),
      )}
    </div>
  );
}

/** Brightest first: the name, then where it is, then what it contains; marks and tags are smallest. */
function ItemTile(props: {
  item: ItemView;
  fields: FieldDefinition[];
  /** The tag this tile is grouped under, not repeated on it. */
  groupTag: string | null;
  onOpen: () => void;
}) {
  const { item, fields } = props;
  const { findNeedle } = useApp();
  const tags = item.tags.filter((tag) => tag !== props.groupTag);
  const checkboxFields = fields.filter((field) => field.type === "boolean");
  const valueFields = fields.filter(
    (field) => field.type !== "boolean" && formatFieldValue(fieldValueOf(item, field)) !== "",
  );
  const hasFooter = checkboxFields.length > 0 || tags.length > 0;

  return (
    <article
      class={`tile kind-${item.kind}`}
      data-find-match={matchesFind(item, findNeedle) || undefined}
      onClick={props.onOpen}
      title={item.name}
    >
      <div class="tile-title">
        <span class="kind-icon">{KIND_ICONS[item.kind]}</span>
        <FindHighlight text={item.name} />
        {item.photos.length > 0 && <span class="photo-mark"> 📷</span>}
      </div>
      {item.volumeLabel && <div class="tile-line tile-placement">in {item.volumeLabel}</div>}
      {item.matterLabel && <div class="tile-line tile-placement">part of {item.matterLabel}</div>}
      {item.contents && (
        <div class="tile-line tile-contents dim">
          contains <FindHighlight text={item.contents} />
        </div>
      )}
      {valueFields.map((field) => (
        <div key={field.key} class="tile-line dim">
          {field.label}: {formatFieldValue(fieldValueOf(item, field))}
        </div>
      ))}
      {hasFooter && (
        <div class="tile-footer">
          {checkboxFields.map((field) => (
            <span key={field.key} class="tile-field" onClick={(event) => event.stopPropagation()}>
              <FieldCell item={item} field={field} caption={field.label} />
            </span>
          ))}
          {tags.map((tag) => (
            <span key={tag} class="tag">
              {tag}
            </span>
          ))}
        </div>
      )}
    </article>
  );
}
