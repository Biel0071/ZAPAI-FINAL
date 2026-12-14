import { act, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatListPanel } from "@/pages/Inbox/components/ChatListPanel";
import { mergePageOneConversations } from "@/state/providers/RuntimeProvider";
import type { Conversation } from "@/core/services/apiService";

vi.mock("@/hooks/useResolvedAvatar", () => ({ useResolvedAvatar: () => ({ avatar: null }) }));
vi.mock("@/components/inbox/ChatSearchBar", () => ({
  ChatSearchBar: ({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder?: string }) => (
    <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
  ),
}));
vi.mock("react-window", () => ({
  List: ({
    rowCount,
    onScroll,
    onRowsRendered,
    style,
  }: {
    rowCount: number;
    onScroll?: React.UIEventHandler<HTMLDivElement>;
    onRowsRendered?: (visible: { startIndex: number; stopIndex: number }, all: { startIndex: number; stopIndex: number }) => void;
    style?: React.CSSProperties;
  }) => {
    onRowsRendered?.({ startIndex: 0, stopIndex: Math.max(0, rowCount - 1) }, { startIndex: 0, stopIndex: Math.max(0, rowCount - 1) });
    return (
      <div data-testid="virtual-chat-list" style={style} onScroll={onScroll}>
        {Array.from({ length: rowCount }).map((_, idx) => (
          <div key={idx} data-row-index={idx}>
            row-{idx}
          </div>
        ))}
      </div>
    );
  },
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let root: Root | undefined;

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(async () => {
  if (root) {
    await act(async () => root?.unmount());
  }
  root = undefined;
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function makeConversations(count: number, sessionId = "main"): Conversation[] {
  return Array.from({ length: count }).map((_, i) => ({
    id: `conv-${i}`,
    contactName: `Cliente ${i}`,
    phone: `551199990${String(i).padStart(4, "0")}`,
    lastMessage: `Mensagem ${i}`,
    updatedAt: `2026-12-${String(Math.max(1, 28 - i)).padStart(2, "0")}T10:00:00Z`,
    lastMessageAt: `2026-12-${String(Math.max(1, 28 - i)).padStart(2, "0")}T10:00:00Z`,
    sessionId,
  })) as Conversation[];
}

function createChatListProps(overrides: Partial<ComponentProps<typeof ChatListPanel>> = {}): ComponentProps<typeof ChatListPanel> {
  const list = makeConversations(10);
  return {
    searchQuery: "",
    setSearchQuery: vi.fn(),
    isMultiSelectMode: false,
    setIsMultiSelectMode: vi.fn(),
    selectedChatIds: [],
    setSelectedChatIds: vi.fn(),
    filter: "all",
    setFilter: vi.fn(),
    funnelFilter: "all",
    setFunnelFilter: vi.fn(),
    filteredConversations: list,
    allConversations: list,
    conversationCounts: { total: 2560, active: 2426, archived: 134, unread: 313, ai_active: 1134 },
    conversationsLoadFailed: false,
    loadingConversations: false,
    loadingMoreConversations: false,
    hasMoreConversations: true,
    handleRetryConversations: vi.fn().mockResolvedValue(undefined),
    handleLoadMoreConversations: vi.fn().mockResolvedValue(undefined),
    conversationListHeight: 500,
    conversationRowData: { conversations: list, conversationControls: {}, globalAiEnabled: true },
    activeSession: { id: "main", name: "main", status: "connected" } as any,
    navigate: vi.fn(),
    handleBulkPin: vi.fn(),
    handleBulkArchive: vi.fn(),
    handleBulkAddTag: vi.fn().mockResolvedValue(undefined),
    handleBulkDelete: vi.fn().mockResolvedValue(undefined),
    handleBulkExportContacts: vi.fn(),
    handleBulkLoadCampaign: vi.fn().mockResolvedValue(undefined),
    isMobile: false,
    mobileScreen: "conversations",
    showGroups: false,
    setShowGroups: vi.fn(),
    ...overrides,
  };
}

describe("Inbox infinite scroll pagination", () => {
  it("does NOT preload page 2 on initial render before the user scrolls", async () => {
    const handleLoadMoreConversations = vi.fn().mockResolvedValue(undefined);
    const props = createChatListProps({ handleLoadMoreConversations });

    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(<ChatListPanel {...props} />);
    });

    expect(handleLoadMoreConversations).not.toHaveBeenCalled();
  });

  it("loads older conversations when scrolling down near the bottom of the list", async () => {
    const handleLoadMoreConversations = vi.fn().mockResolvedValue(undefined);
    const props = createChatListProps({
      filteredConversations: makeConversations(40),
      allConversations: makeConversations(40),
      handleLoadMoreConversations,
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(<ChatListPanel {...props} />);
    });

    const listEl = document.querySelector('[data-testid="virtual-chat-list"]') as HTMLDivElement;
    Object.defineProperty(listEl, "scrollTop", { value: 2200, configurable: true });
    Object.defineProperty(listEl, "clientHeight", { value: 500, configurable: true });
    Object.defineProperty(listEl, "scrollHeight", { value: 2800, configurable: true });

    await act(async () => {
      listEl.dispatchEvent(new Event("scroll", { bubbles: true }));
    });

    expect(handleLoadMoreConversations).toHaveBeenCalledOnce();
  });

  it("loads older conversations on downward wheel scroll when filtered list is shorter than the viewport", async () => {
    const handleLoadMoreConversations = vi.fn().mockResolvedValue(undefined);
    const props = createChatListProps({
      filteredConversations: makeConversations(2),
      allConversations: makeConversations(40),
      funnelFilter: "chegou",
      conversationListHeight: 600,
      handleLoadMoreConversations,
    });

    const container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(<ChatListPanel {...props} />);
    });

    const listEl = document.querySelector('[data-testid="virtual-chat-list"]') as HTMLDivElement;
    const wrapperEl = listEl.parentElement!;

    await act(async () => {
      wrapperEl.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 120 }));
    });

    expect(handleLoadMoreConversations).toHaveBeenCalledOnce();
  });

  it("mergePageOneConversations preserves older scrolled pages during page-1 runtime refreshes while isolating sessions", () => {
    const page1Old = makeConversations(3, "main");
    const olderPage = [
      { ...makeConversations(1, "main")[0], id: "conv-old-2025", lastMessageAt: "2025-10-05T12:00:00Z", updatedAt: "2025-10-05T12:00:00Z" },
    ] as Conversation[];
    const freshPage1 = [
      { ...page1Old[0], lastMessage: "Atualizada em tempo real" },
      page1Old[1],
      page1Old[2],
    ];

    const merged = mergePageOneConversations([...page1Old, ...olderPage], freshPage1, "main");
    expect(merged.map((c) => c.id)).toEqual(["conv-0", "conv-1", "conv-2", "conv-old-2025"]);
    expect(merged[0].lastMessage).toBe("Atualizada em tempo real");

    const otherSessionRows = [{ ...makeConversations(1, "material")[0], id: "conv-mat-1" }] as Conversation[];
    const switched = mergePageOneConversations(merged, otherSessionRows, "material");
    expect(switched.map((c) => c.id)).toEqual(["conv-mat-1"]);
  });
});
