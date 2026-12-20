import { useEffect, useState } from "preact/hooks";
import type { FeatureRequest, FeatureRequestStatus } from "../../shared/domain/records.ts";
import { api } from "../api/apiClient.ts";

const STATUSES: FeatureRequestStatus[] = ["open", "in-progress", "done", "declined"];

/** Feature requests the assistant recorded from chat, with the context it gathered. */
export function FeatureRequestsView() {
  const [requests, setRequests] = useState<FeatureRequest[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const load = async () => setRequests((await api.featureRequests()).featureRequests);
  useEffect(() => void load(), []);

  const setStatus = async (requestId: string, status: FeatureRequestStatus) => {
    await api.setFeatureRequestStatus(requestId, status);
    await load();
  };

  return (
    <div class="requests-view">
      <div class="view-toolbar">
        <span class="muted">
          Ask the assistant to “record this as a feature request”. Run <code>npm run requests</code>{" "}
          on the Mac to hand them to a developer.
        </span>
      </div>
      {requests.length === 0 && <p class="empty">No feature requests yet.</p>}
      {requests.map((request) => (
        <article key={request.id} class={`request-card ${request.status}`}>
          <header>
            <button
              class="link-button"
              onClick={() => setExpandedId(expandedId === request.id ? null : request.id)}
            >
              <strong>{request.title}</strong>
            </button>
            <select
              value={request.status}
              onChange={(event) =>
                setStatus(
                  request.id,
                  (event.target as HTMLSelectElement).value as FeatureRequestStatus,
                )
              }
            >
              {STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </header>
          <p>{request.request}</p>
          {expandedId === request.id && <pre class="request-context">{request.context}</pre>}
          <p class="subtle">
            {request.id} · {new Date(request.createdAt).toLocaleString()}
          </p>
        </article>
      ))}
    </div>
  );
}
