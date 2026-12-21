import type { ListEntry } from "../../lib/grouping.ts";

export type DividerEntry = Extract<ListEntry, { type: "divider" }>;

/**
 * The bar that starts a group, shared by the table and the tiles. Deeper levels
 * are lighter so the outer group stays the strongest landmark.
 */
export function GroupBar(props: { entry: DividerEntry; onAdd: () => void }) {
  const { entry } = props;
  return (
    <div class={`group-bar depth-${Math.min(entry.depth, 2)}`}>
      <span class="group-toggle">{entry.collapsed ? "▸" : "▾"}</span>
      <span class="group-name">{entry.label}</span>
      <span class="group-count">{entry.count}</span>
      <button
        class="group-add"
        onClick={(event) => {
          event.stopPropagation();
          props.onAdd();
        }}
        aria-label={`Add an item to ${entry.label}`}
        title={`Add an item to ${entry.label}`}
      >
        +
      </button>
    </div>
  );
}
