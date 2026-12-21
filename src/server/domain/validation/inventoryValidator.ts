import { issueKey, type ValidationIssue } from "../../../shared/domain/validation.ts";
import type { Inventory } from "../inventory.ts";
import {
  AcyclicRule,
  KnownFieldsRule,
  KnownSectionsRule,
  KnownTagsRule,
  MatterPartLocationRule,
  NamingRule,
  ParentsExistRule,
  PlacementSyntaxRule,
  RootedRule,
  TextLengthRule,
} from "./rules.ts";
import type { ValidationRule } from "./validationRule.ts";

export function defaultValidationRules(): ValidationRule[] {
  return [
    new PlacementSyntaxRule(),
    new ParentsExistRule(),
    new RootedRule(),
    new AcyclicRule(),
    new NamingRule(),
    new KnownTagsRule(),
    new KnownSectionsRule(),
    new KnownFieldsRule(),
    new MatterPartLocationRule(),
    new TextLengthRule(),
  ];
}

/** Runs every registered rule over an inventory. */
export class InventoryValidator {
  private readonly rules: ValidationRule[];

  constructor(rules: ValidationRule[] = defaultValidationRules()) {
    this.rules = rules;
  }

  validate(inventory: Inventory): ValidationIssue[] {
    return this.rules.flatMap((rule) => rule.check(inventory));
  }

  /**
   * Errors present in `candidate` that were not already present in `baseline`.
   * Changes are only rejected for problems they introduce, so old data issues
   * (from the migration, say) never block unrelated edits.
   */
  newErrors(baselineIssues: ValidationIssue[], candidate: Inventory): ValidationIssue[] {
    const baselineKeys = new Set(baselineIssues.map(issueKey));
    return this.validate(candidate).filter(
      (candidateIssue) =>
        candidateIssue.severity === "error" && !baselineKeys.has(issueKey(candidateIssue)),
    );
  }
}
