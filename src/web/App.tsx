import { useEffect, useState } from "preact/hooks";
import { AssistantPanel } from "./components/assistant/AssistantPanel.tsx";
import { ConnectDialog } from "./components/ConnectDialog.tsx";
import { ItemDrawer } from "./components/item/ItemDrawer.tsx";
import { NewItemDialog } from "./components/item/NewItemDialog.tsx";
import { PhotoButton } from "./components/PhotoButton.tsx";
import { Toasts } from "./components/Toasts.tsx";
import { TopBar } from "./components/TopBar.tsx";
import { type AppTab, AppProvider, useApp } from "./state/appContext.tsx";
import { NARROW_SCREEN_QUERY, useMediaQuery } from "./state/useMediaQuery.ts";
import { useStoredState } from "./state/useStoredState.ts";
import { FeatureRequestsView } from "./views/FeatureRequestsView.tsx";
import { HistoryView } from "./views/HistoryView.tsx";
import { TableView } from "./views/TableView.tsx";
import { TreeView } from "./views/TreeView.tsx";

const TAB_LABELS: Record<AppTab, string> = {
  table: "Items",
  tree: "Tree",
  assistant: "✨ Assistant",
  requests: "Requests",
  history: "History",
};

/** Phones get a thumb-reachable bottom bar with the everyday tabs; the rest live under "More". */
const PHONE_PRIMARY_TABS: AppTab[] = ["table", "tree", "assistant"];
const DESKTOP_TABS: AppTab[] = ["table", "tree", "requests", "history"];

export function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}

function Shell() {
  const { store, selectedItemId, newItemDraft, activeTab, setActiveTab } = useApp();
  const [showConnect, setShowConnect] = useState(false);
  const [assistantCollapsed, setAssistantCollapsed] = useState(false);
  const isNarrow = useMediaQuery(NARROW_SCREEN_QUERY);
  const [topBarCollapsed, setTopBarCollapsed] = useStoredState(
    "storage-tree:top-bar-collapsed",
    "0",
  );
  const collapsed = topBarCollapsed === "1";
  const setCollapsed = (next: boolean) => setTopBarCollapsed(next ? "1" : "0");
  useGlobalShortcuts(() => setCollapsed(false));
  useItemDeepLink();

  if (!store.snapshot) {
    return (
      <div class="splash">
        {store.loadError ? `Could not load: ${store.loadError}` : "Loading inventory…"}
      </div>
    );
  }

  // On wide screens the assistant is a side panel, so its tab shows the table instead.
  const mainTab = !isNarrow && activeTab === "assistant" ? "table" : activeTab;
  const showAssistant = isNarrow ? activeTab === "assistant" : !assistantCollapsed;

  return (
    <div class={`shell ${isNarrow ? "narrow" : "wide"}`}>
      <TopBar
        isNarrow={isNarrow}
        collapsed={collapsed}
        onCollapsedChange={setCollapsed}
        onToggleAssistant={() => setAssistantCollapsed(!assistantCollapsed)}
        onConnect={() => setShowConnect(true)}
      />

      {!isNarrow && !collapsed && (
        <TabBar tabs={DESKTOP_TABS} current={mainTab} onSelect={setActiveTab} className="tabs" />
      )}

      <div class="workspace">
        {mainTab !== "assistant" && <main class="main-view">{renderView(mainTab)}</main>}
        {showAssistant && <AssistantPanel />}
      </div>

      {isNarrow && <PhoneNavigation current={activeTab} onSelect={setActiveTab} />}
      {isNarrow && activeTab !== "assistant" && <CameraShortcut />}

      {selectedItemId !== null && <ItemDrawer itemId={selectedItemId} />}
      {newItemDraft && <NewItemDialog draft={newItemDraft} />}
      {showConnect && <ConnectDialog onClose={() => setShowConnect(false)} />}
      <Toasts />
    </div>
  );
}

function renderView(tab: AppTab) {
  switch (tab) {
    case "tree":
      return <TreeView />;
    case "requests":
      return <FeatureRequestsView />;
    case "history":
      return <HistoryView />;
    default:
      return <TableView />;
  }
}

function TabBar(props: {
  tabs: AppTab[];
  current: AppTab;
  onSelect: (tab: AppTab) => void;
  className: string;
}) {
  return (
    <nav class={props.className}>
      {props.tabs.map((tab) => (
        <button
          key={tab}
          class={`tab ${props.current === tab ? "active" : ""}`}
          onClick={() => props.onSelect(tab)}
        >
          {TAB_LABELS[tab]}
        </button>
      ))}
    </nav>
  );
}

function PhoneNavigation({
  current,
  onSelect,
}: {
  current: AppTab;
  onSelect: (tab: AppTab) => void;
}) {
  const [showMore, setShowMore] = useState(false);
  const select = (tab: AppTab) => {
    setShowMore(false);
    onSelect(tab);
  };
  return (
    <>
      {showMore && (
        <div class="more-menu">
          <button onClick={() => select("requests")}>Feature requests</button>
          <button onClick={() => select("history")}>History</button>
        </div>
      )}
      <nav class="bottom-nav">
        {PHONE_PRIMARY_TABS.map((tab) => (
          <button key={tab} class={current === tab ? "active" : ""} onClick={() => select(tab)}>
            {TAB_LABELS[tab]}
          </button>
        ))}
        <button
          class={current === "requests" || current === "history" ? "active" : ""}
          onClick={() => setShowMore(!showMore)}
        >
          ⋯
        </button>
      </nav>
    </>
  );
}

/** Floating camera button: snap a photo and hand it straight to the assistant. */
function CameraShortcut() {
  const { seedComposer } = useApp();
  return (
    <PhotoButton
      label="📷"
      className="camera-fab"
      onUploaded={(photoIds) => seedComposer({ photoIds, mention: null, text: "" })}
    />
  );
}

/** "/" focuses the search bar, like most search-heavy apps. */
/** "/" focuses the filter and Ctrl+F / ⌘F the find box, first showing a collapsed top bar. */
function useGlobalShortcuts(showTopBar: () => void): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const typing =
        event.target instanceof HTMLElement &&
        event.target.closest("input, textarea, select, [contenteditable]");
      const isFind = event.key.toLowerCase() === "f" && (event.metaKey || event.ctrlKey);
      if ((event.key === "/" && !typing) || isFind) {
        event.preventDefault();
        showTopBar();
        // The boxes exist only once the expanded bar has rendered.
        const selector = isFind ? ".find-input" : ".search input";
        requestAnimationFrame(() => {
          const input = document.querySelector<HTMLInputElement>(selector);
          input?.focus();
          input?.select();
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showTopBar]);
}

/** Links like /?item=764 open that item, e.g. from a QR label stuck on a box. */
function useItemDeepLink(): void {
  const { openItem } = useApp();
  useEffect(() => {
    const itemParameter = new URLSearchParams(location.search).get("item");
    if (itemParameter && /^\d+$/.test(itemParameter)) openItem(Number(itemParameter));
  }, []);
}
