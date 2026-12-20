import { useState } from "preact/hooks";
import type { Proposal } from "../../../shared/domain/records.ts";
import { api } from "../../api/apiClient.ts";
import { useApp } from "../../state/appContext.tsx";
import { ProposalCard } from "./ProposalCard.tsx";

const RECENT_LIMIT = 20;

/** "AI-prepared edits for your approval": pending edits grouped by chat, plus recent decisions. */
export function ProposalList({
  proposals,
  onChanged,
}: {
  proposals: Proposal[];
  onChanged: () => Promise<void>;
}) {
  const { store, notify } = useApp();
  const [showResolved, setShowResolved] = useState(false);
  const pending = proposals.filter((proposal) => proposal.status === "pending");
  const resolved = proposals
    .filter((proposal) => proposal.status !== "pending")
    .sort((first, second) => second.resolvedAt.localeCompare(first.resolvedAt))
    .slice(0, RECENT_LIMIT);

  const groups = new Map<string, Proposal[]>();
  for (const proposal of pending)
    groups.set(proposal.conversationId, [...(groups.get(proposal.conversationId) ?? []), proposal]);

  const acceptAll = async (conversationId: string) => {
    const { results } = await api.acceptAll(conversationId);
    const failed = results.find(
      (result) => result.errors.length > 0 || result.proposal.status !== "accepted",
    );
    notify(
      failed ? `Stopped: ${failed.proposal.resolutionNote}` : `Applied ${results.length} edits`,
      failed ? "error" : "success",
    );
    await Promise.all([store.refresh(), onChanged()]);
  };

  return (
    <div class="proposal-list">
      <h2 class="section-title">AI-prepared edits for your approval</h2>
      {pending.length === 0 && (
        <p class="empty">Nothing waiting. Edits the assistant proposes show up here.</p>
      )}

      {[...groups.entries()].map(([conversationId, group]) => (
        <section key={conversationId} class="proposal-group">
          <div class="group-header">
            <span class="muted">{group.length} from one chat</span>
            {group.length > 1 && (
              <button class="primary" onClick={() => acceptAll(conversationId)}>
                Accept all {group.length}
              </button>
            )}
          </div>
          {group.map((proposal) => (
            <ProposalCard key={proposal.id} proposal={proposal} />
          ))}
        </section>
      ))}

      {resolved.length > 0 && (
        <section class="resolved">
          <button class="link-button" onClick={() => setShowResolved(!showResolved)}>
            {showResolved ? "Hide" : "Show"} recent decisions ({resolved.length})
          </button>
          {showResolved &&
            resolved.map((proposal) => (
              <ProposalCard key={proposal.id} proposal={proposal} compact />
            ))}
        </section>
      )}
    </div>
  );
}
