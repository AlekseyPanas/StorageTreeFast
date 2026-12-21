import type { InventorySnapshot } from "../../shared/api/contracts.ts";
import type { AppServices } from "../appServices.ts";
import { presentItem } from "../presentation/itemPresenter.ts";

/** The full state the web client loads: items with their views, columns, tags, issues and status. */
export function presentSnapshot(services: AppServices): InventorySnapshot {
  const inventory = services.inventory.current();
  return {
    version: services.inventory.currentVersion(),
    items: inventory.allItems().map((item) => presentItem(inventory, item)),
    fields: inventory.allFields(),
    tags: inventory.allTags(),
    sections: inventory.allSections(),
    issues: services.inventory.currentIssues(),
    storage: { description: services.storage.description, ...services.persistence.getStatus() },
    semanticSearchAvailable: services.semanticIndex.isReady(),
    assistant: services.chat.status(),
  };
}
