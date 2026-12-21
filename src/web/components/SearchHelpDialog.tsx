import { SEARCH_HELP } from "../lib/searchHelp.ts";
import { Modal } from "./Modal.tsx";

/** Full reference for the search language; tapping an example runs it. */
export function SearchHelpDialog(props: { onClose: () => void; onTry: (query: string) => void }) {
  return (
    <Modal title="Search help" onClose={props.onClose}>
      <p class="hint">
        This box filters: it hides everything that does not match, in the table, tiles and tree
        alike. To locate something without hiding the rest, use Find next to it (Ctrl+F or ⌘F): it
        marks matching names among what is shown and jumps between them. Press / to jump to the
        filter and Escape to clear a box. Tap an example to try it.
      </p>
      {SEARCH_HELP.map((topic) => (
        <section key={topic.title} class="help-topic">
          <h3>{topic.title}</h3>
          <p>{topic.intro}</p>
          <ul class="help-examples">
            {topic.examples.map((example) => (
              <li key={example.query}>
                <button class="tip" onClick={() => props.onTry(example.query)}>
                  <code>{example.query}</code> <span>{example.meaning}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Modal>
  );
}
