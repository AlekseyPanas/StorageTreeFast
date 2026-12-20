import type { ValidationIssue } from "../../../shared/domain/validation.ts";
import type { Inventory } from "../inventory.ts";

/**
 * One self contained inventory rule. New rules are added by writing a new class
 * and registering it in defaultRules.ts; the validator itself never changes.
 */
export interface ValidationRule {
  readonly ruleId: string;
  readonly description: string;
  check(inventory: Inventory): ValidationIssue[];
}
