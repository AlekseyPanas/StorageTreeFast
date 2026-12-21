/**
 * The search language as shown to the user: the quick tips under the search box
 * and the full help dialog read from here. Keep in step with server/search/searchQuery.ts.
 */

export interface SearchExample {
  query: string;
  meaning: string;
}

export interface SearchHelpTopic {
  title: string;
  /** Plain explanation shown above the examples. */
  intro: string;
  examples: SearchExample[];
}

export const SEARCH_HELP: SearchHelpTopic[] = [
  {
    title: "Words",
    intro:
      'Plain words search item names, "probably contains", tags, sections and notes, both by the words ' +
      "themselves and by meaning (via the local Ollama model). Word beginnings match as you type, longer " +
      "words tolerate one typo, and the best matches come first.",
    examples: [
      { query: "red box", meaning: "names, contents and tags containing these words" },
      { query: "something to keep warm", meaning: "found by meaning: blankets, jackets…" },
      { query: "charg", meaning: "word beginnings match: charger, charging…" },
    ],
  },
  {
    title: "Where it is",
    intro:
      "in: keeps items that are inside a matching item at any depth, through both where-it-is and " +
      'part-of links. Spread placements [a, b] count; "maybe here" (?) placements only count with in?:.',
    examples: [
      { query: "in:closet", meaning: 'definitely inside anything named like "closet"' },
      { query: "in?:closet", meaning: "…including maybe-here (?) placements" },
      { query: "in:#376", meaning: "inside item 376 exactly" },
      { query: 'in:"cali closet"', meaning: "quote names that contain spaces" },
      { query: "in:car|garage", meaning: "inside either one" },
    ],
  },
  {
    title: "Tags, sections and kinds",
    intro:
      "Matches the beginning of the name, ignoring case, so tag:clothes also finds sub tags like " +
      '"Clothes: Shoes". Sections are the table\'s dividers; an item can be in several.',
    examples: [
      { query: "tag:paragliding|hiking", meaning: "has either tag" },
      { query: 'tag:"clothes: shoes"', meaning: "a specific sub tag" },
      { query: "section:tech", meaning: "listed under the Tech section" },
      { query: "-has:section", meaning: "items not in any section yet" },
      { query: "kind:category", meaning: "EEL categories (also kind:place, kind:item)" },
    ],
  },
  {
    title: "Columns",
    intro:
      "column=value compares a custom column, named by its key (shown when you hover the column " +
      'header) or a one-word label, in any case. Checkboxes are true or false; != means "is not".',
    examples: [
      { query: "prep1=true", meaning: "checked in Prep1" },
      { query: "prep1!=true", meaning: "not checked yet" },
      { query: "prep1=true prep2=false", meaning: "packed for one trip but not the other" },
    ],
  },
  {
    title: "Has",
    intro: "has: checks whether something is filled in or true about the item.",
    examples: [
      { query: "has:photo", meaning: "has at least one photo" },
      { query: "has:contents", meaning: '"probably contains" is filled in' },
      { query: "has:notes", meaning: "has notes" },
      { query: "has:issues", meaning: "breaks an inventory rule, e.g. a missing parent" },
      { query: "has:uncertain", meaning: "has a maybe-here (?) placement" },
      { query: "has:spread", meaning: "is spread across places [a, b]" },
      { query: "has:section", meaning: "is listed under a section" },
    ],
  },
  {
    title: "Combining",
    intro:
      "Everything you type must match (AND). Inside one value, | means OR. A leading - negates any " +
      "qualifier. #123 shows exactly one item by its number.",
    examples: [
      {
        query: 'charger in:"tech box" -has:photo',
        meaning: "chargers in the tech box without a photo",
      },
      { query: "section:clothes|souvenirs has:photo", meaning: "either section, with a photo" },
      { query: "-tag:body kind:item in:bathroom", meaning: "bathroom things not tagged Body" },
      { query: "#123", meaning: "exactly item 123" },
    ],
  },
];

/** The short list shown under an empty search box. */
export const QUICK_TIPS: SearchExample[] = [
  { query: "red box", meaning: "by words and by meaning" },
  { query: "in:closet", meaning: 'inside anything named like "closet"' },
  { query: "section:tech", meaning: "in a section" },
  { query: "tag:paragliding|hiking", meaning: "any of these tags" },
  { query: "prep1=true", meaning: "a column equals a value" },
  { query: "-has:photo", meaning: "a leading minus negates" },
];
