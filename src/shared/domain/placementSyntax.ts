/**
 * Placement syntax: a compact, human readable way to say where an item is.
 *
 *   376             definitely inside item 376
 *   376?            possibly inside 376
 *   376, 678?       inside 376, and possibly more precisely inside 678
 *   670?, 107?      in one of these, not sure which
 *   [562, 778]      spread across these (each part of it is in one of them)
 *   [562, 778]+     spread across these, with stragglers that may be anywhere
 *   790+            mostly inside 790, with stragglers
 *   [(144?, 663?), 163]   a group nested inside a spread: part is maybe in 144 or 663,
 *                         the rest is in 163
 *
 * Grammar:
 *   expression := node ("," node)*
 *   node       := (reference | union | group) ["+"] ["?"]
 *   reference  := INTEGER
 *   union      := "[" expression "]"
 *   group      := "(" expression ")"
 */

import type { ItemId } from "./item.ts";

export interface ReferenceNode {
  kind: "reference";
  itemId: ItemId;
  uncertain: boolean;
  hasStragglers: boolean;
}

export interface UnionNode {
  kind: "union";
  members: PlacementNode[];
  uncertain: boolean;
  hasStragglers: boolean;
}

export interface GroupNode {
  kind: "group";
  members: PlacementNode[];
  uncertain: boolean;
  hasStragglers: boolean;
}

export type PlacementNode = ReferenceNode | UnionNode | GroupNode;

/** Top level list of parent claims. An empty list means "no parents". */
export type PlacementExpression = PlacementNode[];

export class PlacementSyntaxError extends Error {
  readonly position: number;

  constructor(message: string, position: number) {
    super(`${message} (at character ${position + 1})`);
    this.name = "PlacementSyntaxError";
    this.position = position;
  }
}

/** One edge implied by a placement expression. */
export interface PlacementLink {
  parentId: ItemId;
  /** True when this parent is only a possibility ("?" on it or an enclosing node). */
  uncertain: boolean;
  /** True when the item is spread across several parents (inside "[...]"). */
  spread: boolean;
}

const CLOSING_BRACKET: Record<string, string> = { "[": "]", "(": ")" };

/**
 * Recursive descent parser over the placement grammar.
 * Kept as a small class so cursor state is not threaded through every function.
 */
class PlacementParser {
  private cursor = 0;
  private readonly source: string;

  constructor(source: string) {
    this.source = source;
  }

  parse(): PlacementExpression {
    this.skipWhitespace();
    if (this.isAtEnd()) return [];

    const expression = this.parseExpression();
    this.skipWhitespace();
    if (!this.isAtEnd()) {
      throw new PlacementSyntaxError(`Unexpected "${this.peek()}"`, this.cursor);
    }
    return expression;
  }

  private parseExpression(): PlacementNode[] {
    const nodes = [this.parseNode()];
    this.skipWhitespace();

    while (this.peek() === ",") {
      this.cursor += 1;
      nodes.push(this.parseNode());
      this.skipWhitespace();
    }
    return nodes;
  }

  private parseNode(): PlacementNode {
    this.skipWhitespace();
    const character = this.peek();
    let node: PlacementNode;

    if (character === "[" || character === "(") {
      node = this.parseBracketed(character);
    } else if (character !== undefined && isDigit(character)) {
      node = this.parseReference();
    } else {
      const found = character === undefined ? "end of text" : `"${character}"`;
      throw new PlacementSyntaxError(
        `Expected an item id, "[" or "(" but found ${found}`,
        this.cursor,
      );
    }

    this.parseSuffixes(node);
    return node;
  }

  private parseReference(): ReferenceNode {
    const start = this.cursor;
    while (this.peek() !== undefined && isDigit(this.peek() as string)) this.cursor += 1;

    const itemId = Number(this.source.slice(start, this.cursor));
    return { kind: "reference", itemId, uncertain: false, hasStragglers: false };
  }

  private parseBracketed(opening: "[" | "("): UnionNode | GroupNode {
    const openingPosition = this.cursor;
    this.cursor += 1;
    const members = this.parseExpression();
    this.skipWhitespace();

    const closing = CLOSING_BRACKET[opening];
    if (this.peek() !== closing) {
      throw new PlacementSyntaxError(`Missing "${closing}" for "${opening}"`, openingPosition);
    }
    this.cursor += 1;

    const kind = opening === "[" ? "union" : "group";
    return { kind, members, uncertain: false, hasStragglers: false };
  }

  /** Suffixes may appear in either order: "+?" or "?+". */
  private parseSuffixes(node: PlacementNode): void {
    for (;;) {
      this.skipWhitespace();
      const character = this.peek();
      if (character === "?") node.uncertain = true;
      else if (character === "+") node.hasStragglers = true;
      else return;
      this.cursor += 1;
    }
  }

  private skipWhitespace(): void {
    while (this.peek() !== undefined && /\s/.test(this.peek() as string)) this.cursor += 1;
  }

  private peek(): string | undefined {
    return this.source[this.cursor];
  }

  private isAtEnd(): boolean {
    return this.cursor >= this.source.length;
  }
}

function isDigit(character: string): boolean {
  return character >= "0" && character <= "9";
}

/** Parses placement text. Throws PlacementSyntaxError on malformed input. */
export function parsePlacement(source: string): PlacementExpression {
  return new PlacementParser(source).parse();
}

/** Parses placement text, returning the error instead of throwing. */
export function tryParsePlacement(
  source: string,
):
  | { expression: PlacementExpression; error: null }
  | { expression: null; error: PlacementSyntaxError } {
  try {
    return { expression: parsePlacement(source), error: null };
  } catch (error) {
    if (error instanceof PlacementSyntaxError) return { expression: null, error };
    throw error;
  }
}

export type ReferenceLabeler = (itemId: ItemId) => string;

/**
 * Renders an expression back to text. With the default labeler this yields the
 * canonical stored form; pass a name labeler to produce a readable location.
 */
export function formatPlacement(
  expression: PlacementExpression,
  labelReference: ReferenceLabeler = String,
): string {
  return expression.map((node) => formatNode(node, labelReference)).join(", ");
}

function formatNode(node: PlacementNode, labelReference: ReferenceLabeler): string {
  let body: string;
  if (node.kind === "reference") {
    body = labelReference(node.itemId);
  } else {
    const inner = formatPlacement(node.members, labelReference);
    body = node.kind === "union" ? `[${inner}]` : `(${inner})`;
  }
  return body + (node.hasStragglers ? "+" : "") + (node.uncertain ? "?" : "");
}

/** Normalizes spacing and bracket style; returns the input unchanged if it does not parse. */
export function canonicalizePlacement(source: string): string {
  const result = tryParsePlacement(source);
  return result.expression ? formatPlacement(result.expression) : source.trim();
}

/** Flattens an expression into parent edges, propagating "?" and spread context downward. */
export function placementLinks(expression: PlacementExpression): PlacementLink[] {
  const links: PlacementLink[] = [];

  const visit = (node: PlacementNode, inheritedUncertain: boolean, inheritedSpread: boolean) => {
    const uncertain = inheritedUncertain || node.uncertain;
    if (node.kind === "reference") {
      links.push({ parentId: node.itemId, uncertain, spread: inheritedSpread });
      return;
    }
    const spread = inheritedSpread || node.kind === "union";
    for (const member of node.members) visit(member, uncertain, spread);
  };

  for (const node of expression) visit(node, false, false);
  return links;
}

export function referencedItemIds(expression: PlacementExpression): ItemId[] {
  return [...new Set(placementLinks(expression).map((link) => link.parentId))];
}

/** Returns a copy of the expression with every reference to `fromId` pointing at `toId`. */
export function replaceReference(
  expression: PlacementExpression,
  fromId: ItemId,
  toId: ItemId,
): PlacementExpression {
  return expression.map((node) => {
    if (node.kind === "reference") {
      return node.itemId === fromId ? { ...node, itemId: toId } : { ...node };
    }
    return { ...node, members: replaceReference(node.members, fromId, toId) };
  });
}
