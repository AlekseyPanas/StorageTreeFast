import type { ItemId } from "../../shared/domain/item.ts";

/**
 * Hands out item ids that are never handed out twice, even if the id is not
 * used in the end (a discarded proposal, a closed "new item" dialog). Reusing
 * such an id could make a stale proposal or history entry point at the wrong
 * item. The high-water mark is rebuilt on start from every id ever seen.
 */
export class ItemIdAllocator {
  private nextFreeId = 0;

  /** Records ids already in use so they are never allocated. */
  observe(itemIds: Iterable<ItemId>): void {
    for (const itemId of itemIds) this.nextFreeId = Math.max(this.nextFreeId, itemId + 1);
  }

  allocate(count: number): ItemId[] {
    const allocated = Array.from({ length: count }, (_, index) => this.nextFreeId + index);
    this.nextFreeId += count;
    return allocated;
  }
}
