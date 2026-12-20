import type { ItemId } from "./item.ts";

export type IssueSeverity = "error" | "warning";

/**
 * A rule violation. Errors block a change from being saved; warnings are shown
 * but never block (they flag things worth tidying, like unknown tags).
 */
export interface ValidationIssue {
  ruleId: string;
  severity: IssueSeverity;
  itemId: ItemId | null;
  message: string;
}

/**
 * Stable identity of an issue, used to tell new problems apart from pre-existing ones.
 * Quoted names are left out, so renaming an item does not make its old issue look new.
 */
export function issueKey(issue: ValidationIssue): string {
  return `${issue.ruleId}|${issue.itemId ?? "-"}|${issue.message.replace(/"[^"]*"/g, '""')}`;
}
