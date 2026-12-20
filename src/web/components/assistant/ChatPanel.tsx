import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import { type ChatMessageView, SERVER_EVENTS } from "../../../shared/api/contracts.ts";
import type { Conversation, Proposal } from "../../../shared/domain/records.ts";
import { api } from "../../api/apiClient.ts";
import { useApp } from "../../state/appContext.tsx";
import { useServerEvent } from "../../state/serverEvents.ts";
import { splitMentions } from "../../lib/mentionText.ts";
import { MentionComposer } from "./MentionComposer.tsx";
import { ProposalCard } from "./ProposalCard.tsx";

const LAST_CONVERSATION_KEY = "storage-tree:last-conversation";

interface ChatPanelProps {
  proposals: Proposal[];
  onShowEdits: () => void;
}

export function ChatPanel({ proposals, onShowEdits }: ChatPanelProps) {
  const { store, notify } = useApp();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(() =>
    localStorage.getItem(LAST_CONVERSATION_KEY),
  );
  const [messages, setMessages] = useState<ChatMessageView[]>([]);
  const [activity, setActivity] = useState("");
  const [sending, setSending] = useState(false);
  const transcriptRef = useRef<HTMLDivElement>(null);

  // Only the newest load may update the transcript, so a slow response cannot show another chat.
  const latestLoad = useRef(0);
  const loadConversation = useCallback(async (targetId: string | null) => {
    const loadNumber = ++latestLoad.current;
    const isCurrent = () => loadNumber === latestLoad.current;
    try {
      const list = (await api.conversations()).conversations;
      const view = targetId ? await api.conversation(targetId) : null;
      if (!isCurrent()) return;
      setConversations(list);
      setMessages(view?.messages ?? []);
    } catch {
      if (!isCurrent()) return;
      setConversationId(null);
      setMessages([]);
    }
  }, []);

  const acceptAllHere = async () => {
    if (!conversationId) return;
    const { results } = await api.acceptAll(conversationId);
    const failed = results.find(
      (result) => result.errors.length > 0 || result.proposal.status !== "accepted",
    );
    notify(
      failed ? `Stopped: ${failed.proposal.resolutionNote}` : `Applied ${results.length} edits`,
      failed ? "error" : "success",
    );
    await store.refresh();
  };

  useEffect(() => {
    if (conversationId) localStorage.setItem(LAST_CONVERSATION_KEY, conversationId);
    else localStorage.removeItem(LAST_CONVERSATION_KEY);
    void loadConversation(conversationId);
  }, [conversationId, loadConversation]);

  useEffect(() => {
    transcriptRef.current?.scrollTo({
      top: transcriptRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, activity]);

  const onActivity = useCallback(
    (payload: { conversationId: string; status: string }) => {
      if (payload.conversationId === conversationId) setActivity(payload.status);
    },
    [conversationId],
  );
  useServerEvent(SERVER_EVENTS.chatActivity, onActivity);

  const send = async (text: string, photoIds: string[]) => {
    setSending(true);
    const optimistic: ChatMessageView = {
      id: `pending-${Date.now()}`,
      role: "user",
      createdAt: new Date().toISOString(),
      blocks: [
        ...photoIds.map((photoId) => ({ type: "image" as const, photoId })),
        { type: "text" as const, text },
      ],
    };
    setMessages((current) => [...current, optimistic]);
    try {
      const response = await api.sendChat({ conversationId, text, photoIds });
      if (response.conversationId !== conversationId) setConversationId(response.conversationId);
      else await loadConversation(response.conversationId);
      if (response.proposals.length > 0)
        notify(`${response.proposals.length} edit(s) ready for your approval`, "info");
    } catch (error) {
      notify((error as Error).message, "error");
      setMessages((current) => current.filter((message) => message.id !== optimistic.id));
    } finally {
      setSending(false);
      setActivity("");
    }
  };

  const chatProposals = proposals.filter((proposal) => proposal.conversationId === conversationId);
  const pendingHere = chatProposals.filter((proposal) => proposal.status === "pending");

  const assistant = store.snapshot?.assistant;
  if (assistant && !assistant.available) {
    return (
      <div class="chat-panel">
        <div class="assistant-refusal" role="alert">
          <strong>Assistant disabled</strong>
          <p>{assistant.problem}</p>
          <p class="hint">
            The assistant only ever runs on your Claude subscription through Claude Code, never on
            paid API credits. Fix the problem above on the Mac, then restart the app.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div class="chat-panel">
      {assistant && <div class="assistant-engine muted">{assistant.description}</div>}
      <div class="chat-header">
        <select
          value={conversationId ?? ""}
          onChange={(event) => setConversationId((event.target as HTMLSelectElement).value || null)}
        >
          <option value="">New chat</option>
          {conversations.map((conversation) => (
            <option key={conversation.id} value={conversation.id}>
              {conversation.title}
            </option>
          ))}
        </select>
        <button onClick={() => setConversationId(null)} title="Start a new chat">
          ＋
        </button>
      </div>

      <div class="transcript" ref={transcriptRef}>
        {messages.length === 0 && <ChatIntro />}
        {messages.map((message) => (
          <MessageBubble key={message.id} message={message} />
        ))}
        {sending && <div class="activity">{activity || "Thinking"}…</div>}
        {pendingHere.length > 0 && (
          <div class="inline-proposals">
            <div class="inline-proposals-header">
              <strong>Edits for your approval</strong>
              <span class="spacer" />
              <button class="link-button" onClick={onShowEdits}>
                details
              </button>
              {pendingHere.length > 1 && (
                <button class="primary" onClick={acceptAllHere}>
                  Accept all {pendingHere.length}
                </button>
              )}
            </div>
            {pendingHere.map((proposal) => (
              <ProposalCard key={proposal.id} proposal={proposal} compact />
            ))}
          </div>
        )}
      </div>

      <MentionComposer disabled={sending} onSend={send} />
    </div>
  );
}

function ChatIntro() {
  return (
    <div class="chat-intro">
      <p>Tell me what changed, or ask where something is. For example:</p>
      <ul>
        <li>“I just looked inside my @red box and found a sleeping bag and two grey blankets”</li>
        <li>“Where are my ski goggles?”</li>
        <li>“Mark everything I need for paragliding as prep1”</li>
        <li>“Actually I wanted X, you did Y. Record this as a feature request.”</li>
      </ul>
      <p class="hint">Type @ to tag an exact item. Attach a photo and I can look at it.</p>
    </div>
  );
}

function MessageBubble({ message }: { message: ChatMessageView }) {
  const { openItem } = useApp();
  return (
    <div class={`bubble ${message.role}`}>
      {message.blocks.map((block, index) => {
        if (block.type === "image")
          return (
            <img key={index} class="chat-photo" src={api.photoUrl(block.photoId)} alt="attached" />
          );
        if (block.type !== "text") return null;
        return (
          <p key={index}>
            {splitMentions(block.text).map((segment, segmentIndex) =>
              segment.type === "text" ? (
                segment.text
              ) : (
                <button
                  key={segmentIndex}
                  class="mention-chip"
                  onClick={() => openItem(segment.itemId)}
                >
                  @{segment.label}
                </button>
              ),
            )}
          </p>
        );
      })}
    </div>
  );
}
