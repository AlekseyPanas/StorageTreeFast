/**
 * The inventory rules, formalized from the original "Rules" sheet:
 *
 * - Every location except EVERYTHING names its parents (volume and/or matter).
 * - Parents must exist, and following parents upward must never loop.
 * - A matter part (e.g. a desk leg) must sit somewhere its whole could be.
 * - Placement text must follow the placement syntax.
 * - Tags and custom fields must be known so search stays predictable.
 */

import type { Item, ItemId } from "../../../shared/domain/item.ts";
import { ROOT_ITEM_ID } from "../../../shared/domain/item.ts";
import { placementLinks } from "../../../shared/domain/placementSyntax.ts";
import type { ValidationIssue } from "../../../shared/domain/validation.ts";
import type { Inventory, ParentRelation } from "../inventory.ts";
import type { ValidationRule } from "./validationRule.ts";

const RELATIONS: ParentRelation[] = ["volume", "matter"];

function issue(
  rule: ValidationRule,
  severity: ValidationIssue["severity"],
  itemId: ItemId | null,
  message: string,
): ValidationIssue {
  return { ruleId: rule.ruleId, severity, itemId, message };
}

export class PlacementSyntaxRule implements ValidationRule {
  readonly ruleId = "placement-syntax";
  readonly description = "Volume and matter placements must follow the placement syntax";

  check(inventory: Inventory): ValidationIssue[] {
    return inventory.allItems().flatMap((item) =>
      RELATIONS.flatMap((relation) => {
        const { error } = inventory.placementOf(item, relation);
        return error
          ? [issue(this, "error", item.id, `Invalid ${relation} placement: ${error.message}`)]
          : [];
      }),
    );
  }
}

export class ParentsExistRule implements ValidationRule {
  readonly ruleId = "parents-exist";
  readonly description =
    "Every referenced parent must be an existing item other than the item itself";

  check(inventory: Inventory): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    for (const item of inventory.allItems()) {
      for (const link of inventory.parentLinksOf(item.id)) {
        if (link.parentId === item.id) {
          issues.push(
            issue(
              this,
              "error",
              item.id,
              `"${item.name}" lists itself as a ${link.relation} parent`,
            ),
          );
        } else if (!inventory.hasItem(link.parentId)) {
          issues.push(
            issue(
              this,
              "error",
              item.id,
              `${link.relation} parent ${link.parentId} does not exist`,
            ),
          );
        }
      }
    }
    return issues;
  }
}

export class RootedRule implements ValidationRule {
  readonly ruleId = "rooted";
  readonly description = "EVERYTHING has no parents; every other item has at least one parent";

  check(inventory: Inventory): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    if (!inventory.hasItem(ROOT_ITEM_ID)) {
      issues.push(
        issue(this, "error", null, `The root item EVERYTHING (id ${ROOT_ITEM_ID}) is missing`),
      );
    }

    for (const item of inventory.allItems()) {
      const parentCount = inventory.parentLinksOf(item.id).length;
      if (item.id === ROOT_ITEM_ID && parentCount > 0) {
        issues.push(issue(this, "error", item.id, "EVERYTHING cannot have parents"));
      } else if (item.id !== ROOT_ITEM_ID && parentCount === 0) {
        issues.push(issue(this, "error", item.id, `"${item.name}" has no volume or matter parent`));
      }
    }
    return issues;
  }
}

export class AcyclicRule implements ValidationRule {
  readonly ruleId = "acyclic";
  readonly description = "Following parents upward must never return to the same item";

  check(inventory: Inventory): ValidationIssue[] {
    const finished = new Set<ItemId>();
    const onCurrentPath = new Set<ItemId>();
    const issues: ValidationIssue[] = [];

    // Depth first search; reaching an item already on the current path means a loop.
    const visit = (itemId: ItemId): void => {
      if (finished.has(itemId)) return;
      onCurrentPath.add(itemId);

      for (const link of inventory.parentLinksOf(itemId)) {
        if (onCurrentPath.has(link.parentId)) {
          const name = inventory.getItem(itemId)?.name ?? String(itemId);
          issues.push(
            issue(
              this,
              "error",
              itemId,
              `"${name}" is inside itself through parent ${link.parentId}`,
            ),
          );
        } else if (inventory.hasItem(link.parentId)) {
          visit(link.parentId);
        }
      }

      onCurrentPath.delete(itemId);
      finished.add(itemId);
    };

    for (const item of inventory.allItems()) visit(item.id);
    return issues;
  }
}

export class NamingRule implements ValidationRule {
  readonly ruleId = "naming";
  readonly description =
    "Names are required; identical names are flagged since items should be unique";

  check(inventory: Inventory): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    const itemsByName = new Map<string, Item[]>();

    for (const item of inventory.allItems()) {
      const normalizedName = item.name.trim().toLowerCase();
      if (!normalizedName) {
        issues.push(issue(this, "error", item.id, `Item ${item.id} has no name`));
        continue;
      }
      itemsByName.set(normalizedName, [...(itemsByName.get(normalizedName) ?? []), item]);
    }

    for (const sameNamed of itemsByName.values()) {
      if (sameNamed.length < 2) continue;
      const ids = sameNamed.map((item) => item.id).join(", ");
      for (const item of sameNamed) {
        issues.push(
          issue(this, "warning", item.id, `"${item.name}" shares its name with items ${ids}`),
        );
      }
    }
    return issues;
  }
}

export class KnownTagsRule implements ValidationRule {
  readonly ruleId = "known-tags";
  readonly description = "Tags should exist in the tag list";

  check(inventory: Inventory): ValidationIssue[] {
    return inventory
      .allItems()
      .flatMap((item) =>
        item.tags
          .filter((tag) => !inventory.hasTag(tag))
          .map((tag) => issue(this, "warning", item.id, `Unknown tag "${tag}"`)),
      );
  }
}

/** Sections define the table's segments, so an unknown one is a mistake (usually a typo). */
export class KnownSectionsRule implements ValidationRule {
  readonly ruleId = "known-sections";
  readonly description = "Sections must exist in the section list";

  check(inventory: Inventory): ValidationIssue[] {
    return inventory
      .allItems()
      .flatMap((item) =>
        item.sections
          .filter((section) => !inventory.getSection(section))
          .map((section) => issue(this, "error", item.id, `Unknown section "${section}"`)),
      );
  }
}

export class KnownFieldsRule implements ValidationRule {
  readonly ruleId = "known-fields";
  readonly description = "Custom field values must belong to a defined field and match its type";

  check(inventory: Inventory): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    for (const item of inventory.allItems()) {
      for (const [key, value] of Object.entries(item.fields)) {
        const field = inventory.getField(key);
        if (!field) {
          issues.push(issue(this, "error", item.id, `Unknown field "${key}"`));
        } else if (value !== null && typeof value !== expectedJavascriptType(field.type)) {
          issues.push(
            issue(
              this,
              "error",
              item.id,
              `Field "${key}" expects a ${field.type}, got ${JSON.stringify(value)}`,
            ),
          );
        }
      }
    }
    return issues;
  }
}

/** Spreadsheet cells hold at most 50,000 characters; longer text could never be saved. */
export const MAX_TEXT_LENGTH = 40_000;

export class TextLengthRule implements ValidationRule {
  readonly ruleId = "text-length";
  readonly description = `Text fields stay under ${MAX_TEXT_LENGTH} characters so they fit in storage`;

  check(inventory: Inventory): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    for (const item of inventory.allItems()) {
      const texts = { name: item.name, contents: item.contents, notes: item.notes, ...item.fields };
      for (const [fieldName, value] of Object.entries(texts)) {
        if (typeof value === "string" && value.length > MAX_TEXT_LENGTH) {
          issues.push(
            issue(
              this,
              "error",
              item.id,
              `${fieldName} is longer than ${MAX_TEXT_LENGTH} characters`,
            ),
          );
        }
      }
    }
    return issues;
  }
}

function expectedJavascriptType(fieldType: "boolean" | "text" | "number"): string {
  return fieldType === "text" ? "string" : fieldType;
}

/**
 * From the original rules: when a matter part is moved, its whole's volume must be
 * adjusted too. We flag parts sitting somewhere their whole is not placed.
 */
export class MatterPartLocationRule implements ValidationRule {
  readonly ruleId = "matter-part-location";
  readonly description = "A part should be somewhere its whole is (or inside the whole itself)";

  check(inventory: Inventory): ValidationIssue[] {
    const issues: ValidationIssue[] = [];

    for (const part of inventory.allItems()) {
      const wholeIds = placementLinks(inventory.placementOf(part, "matter").expression).map(
        (link) => link.parentId,
      );
      const partLocations = placementLinks(inventory.placementOf(part, "volume").expression)
        .filter((link) => !link.uncertain)
        .map((link) => link.parentId);

      for (const wholeId of wholeIds) {
        const whole = inventory.getItem(wholeId);
        if (!whole) continue;
        for (const locationId of partLocations) {
          if (this.isCompatible(inventory, whole, locationId)) continue;
          const location = inventory.getItem(locationId)?.name ?? String(locationId);
          issues.push(
            issue(
              this,
              "warning",
              part.id,
              `"${part.name}" is in "${location}" but its whole "${whole.name}" is not placed there; ` +
                `add ${locationId} to the whole's volume (for example as a spread [..]).`,
            ),
          );
        }
      }
    }
    return issues;
  }

  /** The location is fine if it is the whole, inside the whole, or within one of the whole's locations. */
  private isCompatible(inventory: Inventory, whole: Item, locationId: ItemId): boolean {
    if (locationId === whole.id || inventory.isDescendantOf(locationId, whole.id)) return true;

    const wholeLocations = placementLinks(inventory.placementOf(whole, "volume").expression).map(
      (link) => link.parentId,
    );
    if (wholeLocations.length === 0) return true; // whole has no explicit volume; nothing to contradict
    return wholeLocations.some(
      (wholeLocationId) =>
        wholeLocationId === locationId || inventory.isDescendantOf(locationId, wholeLocationId),
    );
  }
}
