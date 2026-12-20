import { useCallback, useEffect, useState } from "preact/hooks";
import { SERVER_EVENTS } from "../../../shared/api/contracts.ts";
import type { Proposal } from "../../../shared/domain/records.ts";
import { api } from "../../api/apiClient.ts";
import { useServerEvent } from "../../state/serverEvents.ts";
import { ChatPanel } from "./ChatPanel.tsx";
import { ProposalList } from "./ProposalList.tsx";

type AssistantTab = "chat" | "edits";

/** Side panel (or phone tab) holding the AI chat and the edits waiting for approval. */
export function AssistantPanel() {
  const [tab, setTab] = useState<AssistantTab>("chat");
  const [proposals, setProposals] = useState<Proposal[]>([]);

  const loadProposals = useCallback(async () => {
    setProposals((await api.proposals()).proposals);
  }, []);
  useEffect(() => void loadProposals(), [loadProposals]);
  useServerEvent(SERVER_EVENTS.proposalsChanged, loadProposals);

  const pendingCount = proposals.filter((proposal) => proposal.status === "pending").length;

  return (
    <aside class="assistant">
      <div class="assistant-tabs">
        <button class={tab === "chat" ? "active" : ""} onClick={() => setTab("chat")}>
          ✨ Chat
        </button>
        <button class={tab === "edits" ? "active" : ""} onClick={() => setTab("edits")}>
          Edits for approval {pendingCount > 0 && <span class="pill">{pendingCount}</span>}
        </button>
      </div>
      {tab === "chat" ? (
        <ChatPanel proposals={proposals} onShowEdits={() => setTab("edits")} />
      ) : (
        <ProposalList proposals={proposals} onChanged={loadProposals} />
      )}
    </aside>
  );
}
