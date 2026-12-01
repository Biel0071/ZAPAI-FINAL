import { act, createRef, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useInboxState } from "@/pages/Inbox/hooks/useInboxState";
import { InboxView } from "@/pages/lovable/pages/InboxView";
import { SidebarPanel } from "@/pages/Inbox/components/SidebarPanel";
import { ActiveChatPane } from "@/pages/Inbox/components/ActiveChatPane";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

vi.mock("@/core/runtime/hooks/useProtectedMediaUrl", () => ({
  useProtectedMediaUrl: (url: string | null) => url,
  useProtectedMedia: (url?: string | null) => ({ url: url || null, loading: false, error: false }),
}));
vi.mock("@/core/runtime/socket/socketManager", () => ({
  getSharedSocket: () => null,
  connectInboxSocket: () => () => undefined,
  forceReconnectInboxSocket: vi.fn(),
  emitInboxSocketEvent: vi.fn(),
}));
vi.mock("@/state/providers/RuntimeProvider", () => ({
  useRuntime: () => ({
    status: "online",
    connectedSessions: 1,
    hydrated: true,
    forceRefresh: vi.fn(),
    forceReconnect: vi.fn(),
  }),
}));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(async () => {
  if (root) {
    await act(async () => root!.unmount());
    root = null;
  }
  if (container) {
    container.remove();
    container = null;
  }
  window.localStorage.clear();
  vi.restoreAllMocks();
});

function setViewportWidth(width: number) {
  Object.defineProperty(window, "innerWidth", {
    configurable: true,
    writable: true,
    value: width,
  });
}

describe("Inbox hybrid split-screen lateral data menu at ~900px", () => {
  it("auto-opens SidebarPanel when collapsing left list at 900px and re-collapses when expanding left list", async () => {
    setViewportWidth(900);
    window.localStorage.setItem("zapai_left_panel_collapsed", "0");
    window.localStorage.removeItem("zapai_right_panel_collapsed");

    let latestState: ReturnType<typeof useInboxState> | null = null;
    function Harness() {
      latestState = useInboxState();
      return (
        <div
          data-left-collapsed={String(latestState.leftPanelCollapsed)}
          data-right-collapsed={String(latestState.rightPanelCollapsed)}
          data-tablet-layout={String(latestState.isTabletLayout)}
        />
      );
    }

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(
        <MemoryRouter>
          <Harness />
        </MemoryRouter>,
      );
    });

    // At 900px, isTabletLayout must be false (split desktop supported) and rightPanel starts collapsed while left list is open
    expect(latestState!.isTabletLayout).toBe(false);
    expect(latestState!.leftPanelCollapsed).toBe(false);
    expect(latestState!.rightPanelCollapsed).toBe(true);

    // Collapsing left list (<) auto-opens lateral data menu side-by-side
    await act(async () => {
      latestState!.toggleLeftPanelCollapsed();
    });
    expect(latestState!.leftPanelCollapsed).toBe(true);
    expect(latestState!.rightPanelCollapsed).toBe(false);

    // Expanding left list (>) at 900px auto-collapses lateral data menu so chat stays usable
    await act(async () => {
      latestState!.toggleLeftPanelCollapsed();
    });
    expect(latestState!.leftPanelCollapsed).toBe(false);
    expect(latestState!.rightPanelCollapsed).toBe(true);
  });

  it("ignores stale wide-desktop rightPanelCollapsed=0 at 900px and handles handle-drag collapse via handleLeftPanelCollapsedChange", async () => {
    setViewportWidth(900);
    window.localStorage.setItem("zapai_left_panel_collapsed", "0");
    window.localStorage.setItem("zapai_right_panel_collapsed", "0");

    let latestState: ReturnType<typeof useInboxState> | null = null;
    function Harness() {
      latestState = useInboxState();
      return null;
    }

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(
        <MemoryRouter>
          <Harness />
        </MemoryRouter>,
      );
    });

    // At 900px with left list open, rightPanel must start collapsed regardless of stale wide-desktop localStorage
    expect(latestState!.leftPanelCollapsed).toBe(false);
    expect(latestState!.rightPanelCollapsed).toBe(true);

    // Collapsing via handle drag (handleLeftPanelCollapsedChange(true)) must auto-open rightPanel and persist
    await act(async () => {
      latestState!.handleLeftPanelCollapsedChange(true);
    });
    expect(latestState!.leftPanelCollapsed).toBe(true);
    expect(latestState!.rightPanelCollapsed).toBe(false);
    expect(window.localStorage.getItem("zapai_left_panel_collapsed")).toBe("1");
  });

  it("renders inline split rightPanel in InboxView (hidden md:flex) and toggles via (i) button on desktop", async () => {
    vi.stubGlobal("ResizeObserver", class {
      observe() {}
      disconnect() {}
    });
    const setRightPanelCollapsed = vi.fn();
    const setShowLeadPanel = vi.fn();

    const activeChatProps: ComponentProps<typeof ActiveChatPane> = {
      selectedConversation: { id: "conv-1", phone: "5531999990000", contactName: "Sandra", lastMessage: "Oi", updatedAt: "2026-11-30T18:00:00.000Z", sessionId: "main" } as any,
      messages: [], messageInput: "", setMessageInput: vi.fn(), sending: false,
      isRealtimeConnected: true, isWhatsappConnected: true, backendOnline: true, isTyping: false,
      suggestingResponse: false, replyingTo: null, setReplyingTo: vi.fn(), attachments: [], removeAttachment: vi.fn(), handleAttachFiles: vi.fn(),
      isRecording: false, recordingTime: 0, handleCancelRecording: vi.fn(), handleToggleRecording: vi.fn(),
      showEmojiPicker: false, setShowEmojiPicker: vi.fn(), EmojiPickerComponent: null, emojiPickerData: null, handleInsertEmoji: vi.fn(), handleSendMessage: vi.fn().mockResolvedValue(undefined),
      isDraggingFiles: false, setIsDraggingFiles: vi.fn(), messagesScrollRef: createRef(), loadMoreTriggerRef: createRef(), fileInputRef: createRef(), messageInputRef: createRef(), conversationSearchInputRef: createRef(),
      conversationSearchOpen: false, setConversationSearchOpen: vi.fn(), conversationSearchQuery: "", setConversationSearchQuery: vi.fn(), activeConversationSearchIndex: 0, setActiveConversationSearchIndex: vi.fn(),
      inboxRuntimeState: "ONLINE", canUseBackend: true, canSendMessages: true, aiEnabledForConversation: false, conversationAiOverrideEnabled: false, handleSetConversationAiEnabled: vi.fn().mockResolvedValue(undefined),
      isTabletLayout: false, setShowLeadPanel, handleClearSelectedConversation: vi.fn(), archivedChatIds: [], handleArchiveSelectedConversation: vi.fn(), handleUnarchiveSelectedConversation: vi.fn(), handleBlockContact: vi.fn(), handleUnblockContact: vi.fn(),
      setRightPanelTab: vi.fn(), setRightPanelCollapsed, messagesLoadFailed: false, loadingMessages: false, loadingOlderMessages: false, historySyncStatus: "idle", handleLoadOlderMessages: vi.fn().mockResolvedValue(undefined), handleRetryMessages: vi.fn().mockResolvedValue(undefined), unseenRealtimeCount: 0, scrollToLatestMessage: vi.fn(), keyboardOffset: 0, isMobile: false,
      messageReactions: {}, handleReactMessage: vi.fn(), setPreviewMedia: vi.fn(), setPreviewZoom: vi.fn(), activeMessageMenuId: null, setActiveMessageMenuId: vi.fn(), activeReactionPickerMessageId: null, setActiveReactionPickerMessageId: vi.fn(),
      handleCopyMessage: vi.fn(), handleReplyMessage: vi.fn(), handleForwardMessage: vi.fn(), handleDeleteMessage: vi.fn().mockResolvedValue(undefined), handleDownloadMedia: vi.fn(), handleToggleAudioPlayback: vi.fn(), loadingAudioMessageId: null, playingAudioMessageId: null, audioProgress: 0, audioDuration: 0,
      quickReplies: [], sendQuickReply: vi.fn().mockResolvedValue(undefined), applyPendingBackgroundUpdates: vi.fn().mockResolvedValue(undefined), pendingBackgroundUpdates: 0, error: null,
    };

    const sidebarProps: ComponentProps<typeof SidebarPanel> = {
      selectedConversation: activeChatProps.selectedConversation,
      rightPanelTab: "ai", setRightPanelTab: vi.fn(), rightPanelCollapsed: false, setRightPanelCollapsed,
      isTabletLayout: false, aiEnabledForConversation: false,
      aiRuntime: { globalEnabled: false, aiOn: false, providerReady: true, provider: "OpenAI", model: "gpt-4o-mini", memoryEnabled: true, loading: false, lastResponseAt: null, lastResponseTimeMs: null, promptTokens: 0, completionTokens: 0 },
      conversationAiOverrideEnabled: true, suggestingResponse: false, handleSuggestResponse: vi.fn().mockResolvedValue(undefined),
      messages: [], aiMemory: null, leadNotes: "", setLeadNotes: vi.fn(), handleSaveLeadNotes: vi.fn().mockResolvedValue(undefined),
      newTagInput: "", setNewTagInput: vi.fn(), handleAddTagToSelectedConversation: vi.fn(), handleRemoveTagFromSelectedConversation: vi.fn(),
      updatingAiToggle: false, handleSetConversationAiEnabled: vi.fn().mockResolvedValue(undefined),
      responseSearchQuery: "", setResponseSearchQuery: vi.fn(), quickReplies: [], sending: false,
      openCreateQuickReplyDialog: vi.fn(), quickReplyCategory: "all", setQuickReplyCategory: vi.fn(),
      sendQuickReply: vi.fn().mockResolvedValue(undefined), toggleFavoriteQuickReply: vi.fn(),
      openEditQuickReplyDialog: vi.fn(), duplicateQuickReply: vi.fn(), deleteQuickReply: vi.fn(),
      setMessageInput: vi.fn(), handleOpenMediaPreview: vi.fn(), handleDownloadMedia: vi.fn(),
    };

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(
        <MemoryRouter>
          <InboxView
            leftPanel={<div>Lista</div>}
            centerPanel={<ActiveChatPane {...activeChatProps} />}
            rightPanel={<SidebarPanel {...sidebarProps} />}
            leftPanelCollapsed={true}
            rightPanelCollapsed={false}
          />
        </MemoryRouter>,
      );
    });

    const contextPanel = container.querySelector("#inbox-context-panel");
    expect(contextPanel).toBeTruthy();
    expect(contextPanel!.className).toContain("hidden md:flex");
    expect(contextPanel!.className).not.toContain("hidden lg:flex");

    const aside = container.querySelector('aside[aria-label="Painel da conversa"]');
    expect(aside).toBeTruthy();
    expect(aside!.className).toContain("hidden md:flex");

    const infoBtn = container.querySelector('button[aria-label="Abrir painel da conversa"]') as HTMLButtonElement;
    expect(infoBtn).toBeTruthy();
    await act(async () => { infoBtn.click(); });
    expect(setRightPanelCollapsed).toHaveBeenCalledTimes(1);
    expect(setShowLeadPanel).not.toHaveBeenCalled();
  });
});
