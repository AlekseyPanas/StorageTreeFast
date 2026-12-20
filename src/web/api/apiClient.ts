/** Typed wrappers around the HTTP API. Every request the UI makes goes through here. */

import type {
  ChatRequest,
  ChatResponse,
  ConnectInfo,
  ConversationView,
  FeatureRequestsResponse,
  HistoryResponse,
  InventorySnapshot,
  OperationsResponse,
  ProposalDecisionResponse,
  SearchResponse,
} from "../../shared/api/contracts.ts";
import type { InventoryOperation } from "../../shared/domain/operations.ts";
import type { Conversation, FeatureRequestStatus, Proposal } from "../../shared/domain/records.ts";

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, message: string, body: unknown) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function request<ResponseType>(
  path: string,
  init: RequestInit = {},
  allowStatuses: number[] = [],
): Promise<ResponseType> {
  const headers: Record<string, string> = {
    "x-storage-tree-client": "web",
    ...(init.headers as Record<string, string>),
  };
  if (init.body && !(init.body instanceof FormData)) headers["content-type"] = "application/json";
  const response = await fetch(`/api${path}`, { ...init, headers });
  const body = (await response.json().catch(() => ({}))) as ResponseType & { error?: string };
  if (!response.ok && !allowStatuses.includes(response.status)) {
    throw new ApiError(response.status, body.error ?? `Request failed (${response.status})`, body);
  }
  return body;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

export const api = {
  state: () => request<InventorySnapshot>("/state"),
  search: (query: string) => request<SearchResponse>(`/search?q=${encodeURIComponent(query)}`),
  nextItemId: () => request<{ itemId: number }>("/next-item-id", { method: "POST" }),
  history: (limit = 100) => request<HistoryResponse>(`/history?limit=${limit}`),
  reload: () => request<{ ok: boolean }>("/reload", { method: "POST" }),
  undo: (historyEntryId: string) =>
    request<OperationsResponse>(`/history/${historyEntryId}/undo`, { method: "POST" }, [422]),
  connectInfo: () => request<ConnectInfo>("/connect"),

  /** Validation failures come back as `{ ok: false }` rather than throwing. */
  applyOperations: (operations: InventoryOperation[]) =>
    request<OperationsResponse>("/operations", json("POST", { operations }), [422]),

  uploadPhoto: (photo: Blob, fileName: string) => {
    const form = new FormData();
    form.append("photo", photo, fileName);
    return request<{ photoId: string }>("/photos", { method: "POST", body: form });
  },
  photoUrl: (photoId: string) =>
    photoId.startsWith("http") ? photoId : `/api/photos/${encodeURIComponent(photoId)}`,

  conversations: () => request<{ conversations: Conversation[] }>("/conversations"),
  conversation: (conversationId: string) =>
    request<ConversationView>(`/conversations/${conversationId}`),
  sendChat: (chat: ChatRequest) => request<ChatResponse>("/chat", json("POST", chat)),

  proposals: (status?: string) =>
    request<{ proposals: Proposal[] }>(`/proposals${status ? `?status=${status}` : ""}`),
  editProposal: (proposalId: string, operation: InventoryOperation) =>
    request<{ proposal: Proposal }>(`/proposals/${proposalId}`, json("PUT", { operation })),
  acceptProposal: (proposalId: string, operation?: InventoryOperation) =>
    request<ProposalDecisionResponse>(
      `/proposals/${proposalId}/accept`,
      json("POST", { operation }),
      [422],
    ),
  rejectProposal: (proposalId: string) =>
    request<ProposalDecisionResponse>(`/proposals/${proposalId}/reject`, { method: "POST" }),
  acceptAll: (conversationId: string) =>
    request<{ results: ProposalDecisionResponse[] }>(
      `/conversations/${conversationId}/accept-all`,
      { method: "POST" },
    ),

  featureRequests: () => request<FeatureRequestsResponse>("/feature-requests"),
  setFeatureRequestStatus: (requestId: string, status: FeatureRequestStatus) =>
    request(`/feature-requests/${requestId}`, json("PATCH", { status })),
};
