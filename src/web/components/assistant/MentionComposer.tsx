import { useEffect, useRef, useState } from "preact/hooks";
import type { ItemView } from "../../../shared/api/contracts.ts";
import { api } from "../../api/apiClient.ts";
import { useApp } from "../../state/appContext.tsx";
import { KIND_ICONS, pathLabel } from "../../lib/itemDisplay.ts";
import { activeMentionQuery, encodeMentions, type Mention } from "../../lib/mentionText.ts";
import { IS_TOUCH_DEVICE } from "../../state/useMediaQuery.ts";
import { PhotoButton } from "../PhotoButton.tsx";

const SUGGESTION_LIMIT = 6;

interface MentionComposerProps {
  disabled: boolean;
  onSend: (text: string, photoIds: string[]) => void;
}

/**
 * Chat input with "@" item mentions: typing @ opens a hybrid-search dropdown;
 * picking an item inserts "@Name" and pins its id, shown as a chip below.
 */
export function MentionComposer({ disabled, onSend }: MentionComposerProps) {
  const { store, composerSeed, seedComposer } = useApp();
  const [text, setText] = useState("");
  const [mentions, setMentions] = useState<Mention[]>([]);
  const [photoIds, setPhotoIds] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<ItemView[]>([]);
  const [highlighted, setHighlighted] = useState(0);
  const [mentionQuery, setMentionQuery] = useState<{ start: number; query: string } | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // A seed (e.g. "What's inside?" from an item) prefills the message once.
  useEffect(() => {
    if (!composerSeed) return;
    const mentionText = composerSeed.mention ? `@${composerSeed.mention.label} ` : "";
    setText(`${composerSeed.text}${mentionText}`);
    setMentions(composerSeed.mention ? [composerSeed.mention] : []);
    setPhotoIds(composerSeed.photoIds);
    seedComposer(null);
    requestAnimationFrame(() => textareaRef.current?.focus());
  }, [composerSeed]);

  useEffect(() => {
    if (!mentionQuery || !mentionQuery.query.trim()) {
      setSuggestions([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      const response = await api.search(mentionQuery.query);
      if (cancelled) return;
      const items = response.hits
        .map((hit) => store.itemsById.get(hit.itemId))
        .filter((item): item is ItemView => Boolean(item));
      setSuggestions(items.slice(0, SUGGESTION_LIMIT));
      setHighlighted(0);
    }, 150);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [mentionQuery?.query]);

  const updateText = (nextText: string, caret: number) => {
    setText(nextText);
    setMentionQuery(activeMentionQuery(nextText, caret, mentions));
    // Forget mentions whose "@Label" was deleted from the text.
    setMentions((current) => current.filter((mention) => nextText.includes(`@${mention.label}`)));
  };

  const pick = (item: ItemView) => {
    if (!mentionQuery) return;
    const before = text.slice(0, mentionQuery.start);
    const after = text.slice(mentionQuery.start + mentionQuery.query.length + 1);
    const inserted = `@${item.name} `;
    setText(before + inserted + after);
    setMentions((current) => [
      ...current.filter((mention) => mention.itemId !== item.id),
      { itemId: item.id, label: item.name },
    ]);
    setMentionQuery(null);
    setSuggestions([]);
    requestAnimationFrame(() => {
      const caret = before.length + inserted.length;
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(caret, caret);
    });
  };

  const submit = () => {
    if (disabled || (!text.trim() && photoIds.length === 0)) return;
    onSend(encodeMentions(text.trim(), mentions), photoIds);
    setText("");
    setMentions([]);
    setPhotoIds([]);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (suggestions.length > 0) {
      if (event.key === "ArrowDown") return moveHighlight(event, 1);
      if (event.key === "ArrowUp") return moveHighlight(event, -1);
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        pick(suggestions[highlighted] as ItemView);
        return;
      }
      if (event.key === "Escape") return setSuggestions([]);
    }
    // On phones Return adds a line (there is no Shift); the Send button sends.
    if (event.key === "Enter" && !event.shiftKey && !IS_TOUCH_DEVICE) {
      event.preventDefault();
      submit();
    }
  };

  const moveHighlight = (event: KeyboardEvent, step: number) => {
    event.preventDefault();
    setHighlighted((highlighted + step + suggestions.length) % suggestions.length);
  };

  return (
    <div class="composer">
      {suggestions.length > 0 && (
        <ul class="mention-suggestions">
          {suggestions.map((item, index) => (
            <li key={item.id}>
              <button
                class={index === highlighted ? "highlighted" : ""}
                onPointerDown={(event) => {
                  event.preventDefault();
                  pick(item);
                }}
              >
                <span>
                  {KIND_ICONS[item.kind]} {item.name}
                </span>
                <span class="subtle">{pathLabel(item)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {(mentions.length > 0 || photoIds.length > 0) && (
        <div class="composer-attachments">
          {mentions.map((mention) => (
            <span key={mention.itemId} class="mention-chip">
              @{mention.label}
            </span>
          ))}
          {photoIds.map((photoId) => (
            <span key={photoId} class="photo-chip">
              <img src={api.photoUrl(photoId)} alt="" />
              <button
                onClick={() => setPhotoIds(photoIds.filter((candidate) => candidate !== photoId))}
                aria-label="Remove photo"
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}

      <div class="composer-row">
        <PhotoButton
          label="📷"
          onUploaded={(ids) => setPhotoIds([...photoIds, ...ids])}
          className="icon-button"
        />
        <textarea
          ref={textareaRef}
          rows={2}
          value={text}
          placeholder="What changed? Type @ to tag an item…"
          enterkeyhint={IS_TOUCH_DEVICE ? "enter" : "send"}
          onInput={(event) => {
            const target = event.target as HTMLTextAreaElement;
            updateText(target.value, target.selectionStart);
          }}
          onKeyDown={onKeyDown}
        />
        <button class="primary" disabled={disabled} onClick={submit}>
          Send
        </button>
      </div>
    </div>
  );
}
