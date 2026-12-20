/**
 * The composer shows mentions as plain "@Label" text and remembers which item
 * each label refers to; on send they become `@[Label](#id)` markup, which the
 * server expands for the AI and the transcript renders as chips.
 */

export interface Mention {
  itemId: number;
  label: string;
}

export function encodeMentions(text: string, mentions: Mention[]): string {
  let encoded = text;
  // Longest labels first so "Red Box Lid" is not partially matched by "Red Box".
  for (const mention of [...mentions].sort(
    (first, second) => second.label.length - first.label.length,
  )) {
    const safeLabel = mention.label.replace(/[[\]]/g, "");
    encoded = encoded.replace(`@${mention.label}`, `@[${safeLabel}](#${mention.itemId})`);
  }
  return encoded;
}

export type TextSegment =
  { type: "text"; text: string } | { type: "mention"; label: string; itemId: number };

export function splitMentions(text: string): TextSegment[] {
  const segments: TextSegment[] = [];
  let lastIndex = 0;
  for (const match of text.matchAll(/@\[([^\]]+)\]\(#(\d+)\)/g)) {
    const index = match.index ?? 0;
    if (index > lastIndex) segments.push({ type: "text", text: text.slice(lastIndex, index) });
    segments.push({ type: "mention", label: match[1] as string, itemId: Number(match[2]) });
    lastIndex = index + match[0].length;
  }
  if (lastIndex < text.length) segments.push({ type: "text", text: text.slice(lastIndex) });
  return segments;
}

/**
 * The "@partial name" being typed at the caret, if any. It ends at a line break,
 * a double space, or once it runs past an already picked mention, so the
 * dropdown does not keep swallowing Enter while the user writes on.
 */
export function activeMentionQuery(
  text: string,
  caret: number,
  picked: Mention[] = [],
): { start: number; query: string } | null {
  const beforeCaret = text.slice(0, caret);
  const match = /(?:^|\s)@([^@\n]{0,30})$/.exec(beforeCaret);
  if (!match) return null;
  const query = match[1] as string;
  if (query.includes("  ") || picked.some((mention) => query.startsWith(mention.label)))
    return null;
  return { start: caret - query.length - 1, query };
}
