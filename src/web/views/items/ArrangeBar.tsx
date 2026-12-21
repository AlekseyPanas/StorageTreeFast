import type { FieldDefinition } from "../../../shared/domain/item.ts";
import { GROUPING_LABELS, GROUPING_LEVELS, type GroupingLevel } from "../../lib/grouping.ts";
import type { Arrangement } from "../../state/useArrangement.ts";
import type { SortKey } from "./sortItems.ts";

interface ArrangeBarProps {
  arrangement: Arrangement;
  fields: FieldDefinition[];
  onChange: (arrangement: Arrangement) => void;
}

/**
 * "Group by Section › Type, then sort by Name ↑". Each grouping level splits the
 * groups of the level before it; the sort orders items inside the innermost groups.
 */
export function ArrangeBar({ arrangement, fields, onChange }: ArrangeBarProps) {
  const { levels, sort } = arrangement;
  const unused = GROUPING_LEVELS.filter((level) => !levels.includes(level));
  const setLevels = (next: GroupingLevel[]) => onChange({ ...arrangement, levels: next });
  const move = (index: number, offset: number) => {
    const next = [...levels];
    const [level] = next.splice(index, 1);
    if (level) next.splice(index + offset, 0, level);
    setLevels(next);
  };

  return (
    <div class="arrange-bar">
      <span class="arrange-label">Group by</span>
      {levels.length === 0 && <span class="muted">nothing</span>}
      {levels.map((level, index) => (
        <span key={level} class="arrange-level">
          {index > 0 && <span class="arrange-then">›</span>}
          <LevelChip
            level={level}
            canMoveEarlier={index > 0}
            canMoveLater={index < levels.length - 1}
            onMove={(offset) => move(index, offset)}
            onRemove={() => setLevels(levels.filter((other) => other !== level))}
          />
        </span>
      ))}
      {unused.length > 0 && (
        <select
          class="compact-select"
          value=""
          aria-label="Add a grouping level"
          onChange={(event) => {
            const level = (event.target as HTMLSelectElement).value as GroupingLevel;
            if (level) setLevels([...levels, level]);
          }}
        >
          <option value="">+ group</option>
          {unused.map((level) => (
            <option key={level} value={level}>
              {GROUPING_LABELS[level]}
            </option>
          ))}
        </select>
      )}
      <span class="arrange-label">then sort by</span>
      <select
        class="compact-select"
        value={sort.key}
        aria-label="Sort by"
        onChange={(event) =>
          onChange({
            ...arrangement,
            sort: { key: (event.target as HTMLSelectElement).value as SortKey, ascending: true },
          })
        }
      >
        {sortOptions(fields).map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </select>
      <button
        class="sort-direction"
        onClick={() => onChange({ ...arrangement, sort: { ...sort, ascending: !sort.ascending } })}
        aria-label={
          sort.ascending ? "Ascending; switch to descending" : "Descending; switch to ascending"
        }
        title={sort.ascending ? "Ascending" : "Descending"}
      >
        {sort.ascending ? "↑" : "↓"}
      </button>
    </div>
  );
}

function LevelChip(props: {
  level: GroupingLevel;
  canMoveEarlier: boolean;
  canMoveLater: boolean;
  onMove: (offset: number) => void;
  onRemove: () => void;
}) {
  const label = GROUPING_LABELS[props.level];
  return (
    <span class="level-chip">
      {props.canMoveEarlier && (
        <button
          onClick={() => props.onMove(-1)}
          aria-label={`Group by ${label} earlier`}
          title="Earlier"
        >
          ‹
        </button>
      )}
      {label}
      {props.canMoveLater && (
        <button
          onClick={() => props.onMove(1)}
          aria-label={`Group by ${label} later`}
          title="Later"
        >
          ›
        </button>
      )}
      <button onClick={props.onRemove} aria-label={`Stop grouping by ${label}`} title="Remove">
        ×
      </button>
    </span>
  );
}

function sortOptions(fields: FieldDefinition[]): [SortKey, string][] {
  return [
    ["relevance", "Best match"],
    ["name", "Name"],
    ["placement", "Placement"],
    ["id", "Item number"],
    ...fields.map((field): [SortKey, string] => [`field:${field.key}`, field.label]),
  ];
}
