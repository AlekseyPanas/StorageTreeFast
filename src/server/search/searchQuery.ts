/**
 * Search bar language. Free words are matched by hybrid (keyword + meaning)
 * search; qualifiers narrow the set:
 *
 *   in:closet           definitely inside an item whose name matches "closet"
 *   in?:closet          also counting "maybe here" (?) and spread placements
 *   in:#376             inside item 376
 *   tag:body            has a tag (or sub tag) starting with "body"
 *   section:tech        listed under a section starting with "tech"
 *   kind:category       place | item | category
 *   packed=true         a custom column equals a value   (also packed!=true)
 *   has:photo           has:photo | has:contents | has:notes | has:issues | has:uncertain | has:spread
 *                       | has:section
 *   tag:hiking|skiing   "|" means "any of" for tag:, section:, kind:, in: and = values
 *   #123                exactly item 123
 *   -tag:body           any qualifier can be negated with a leading "-"
 *
 * Values with spaces can be quoted: in:"cali closet".
 */

export type SearchFilter =
  | {
      type: "ancestor";
      text: string;
      itemId: number | null;
      includePossible: boolean;
      negated: boolean;
    }
  | { type: "tag"; text: string; negated: boolean }
  | { type: "section"; text: string; negated: boolean }
  | { type: "kind"; text: string; negated: boolean }
  | { type: "field"; key: string; value: string; negated: boolean }
  | { type: "has"; what: string; negated: boolean }
  | { type: "id"; itemId: number; negated: boolean };

export interface SearchQuery {
  freeText: string;
  filters: SearchFilter[];
}

const TOKEN_PATTERN = /(-?)(?:([a-zA-Z_][\w]*\??)(:|!=|=)("[^"]*"|\S*)|#(\d+)|("[^"]*"|\S+))/g;

export function parseSearchQuery(input: string): SearchQuery {
  const words: string[] = [];
  const filters: SearchFilter[] = [];

  for (const match of input.matchAll(TOKEN_PATTERN)) {
    const [, negation, key, operator, rawValue, idText, word] = match;
    const negated = negation === "-";

    if (idText !== undefined) {
      filters.push({ type: "id", itemId: Number(idText), negated });
    } else if (key !== undefined && operator !== undefined) {
      const filter = buildQualifier(key, operator, unquote(rawValue ?? ""), negated);
      if (filter) filters.push(filter);
      else words.push(match[0]);
    } else if (word !== undefined) {
      words.push((negation ?? "") + unquote(word));
    }
  }
  return { freeText: words.join(" ").trim(), filters };
}

function buildQualifier(
  key: string,
  operator: string,
  value: string,
  negated: boolean,
): SearchFilter | null {
  if (operator === "=" || operator === "!=") {
    return { type: "field", key, value, negated: negated !== (operator === "!=") };
  }

  switch (key.toLowerCase()) {
    case "in":
    case "in?": {
      const idMatch = /^#(\d+)$/.exec(value);
      const itemId = idMatch ? Number(idMatch[1]) : null;
      return { type: "ancestor", text: value, itemId, includePossible: key.endsWith("?"), negated };
    }
    case "tag":
      return { type: "tag", text: value, negated };
    case "section":
      return { type: "section", text: value, negated };
    case "kind":
      return { type: "kind", text: value, negated };
    case "has":
      return { type: "has", what: value.toLowerCase(), negated };
    default:
      return null;
  }
}

/** Splits "a|b|c" into alternatives; a value matches if any alternative does. */
export function alternativesOf(value: string): string[] {
  return value
    .split("|")
    .map((alternative) => alternative.trim())
    .filter(Boolean);
}

function unquote(value: string): string {
  return value.length >= 2 && value.startsWith('"') && value.endsWith('"')
    ? value.slice(1, -1)
    : value;
}
