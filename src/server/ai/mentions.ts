/**
 * Item mentions in chat text. The composer inserts `@[Label](#764)` when the
 * user picks an item from the @ dropdown; the model sees `@Label [item #764]`
 * so it can use the exact id instead of guessing from the name.
 */

const MENTION_PATTERN = /@\[([^\]]+)\]\(#(\d+)\)/g;

export function expandMentionsForModel(text: string): string {
  return text.replace(
    MENTION_PATTERN,
    (_match, label: string, itemId: string) => `@${label} [item #${itemId}]`,
  );
}

export function mentionedItemIds(text: string): number[] {
  return [...text.matchAll(MENTION_PATTERN)].map((match) => Number(match[2]));
}
