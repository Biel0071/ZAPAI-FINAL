import { act, createRef } from "react";
import type { ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActiveChatPane } from "@/pages/Inbox/components/ActiveChatPane";
import { MessageRow } from "@/pages/Inbox/components/MessageRow";
import { buildSlashOptions } from "@/pages/Inbox/quickReplySlash";
import { apiService } from "@/core/services/apiService";
import type { QuickReplyItem } from "@/pages/Inbox/types";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

vi.mock("@/core/runtime/hooks/useProtectedMediaUrl", () => ({
  useProtectedMedia: (url?: string | null) => ({ url: url || null, loading: false, error: false }),
}));

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) {
    act(() => root!.unmount());
    root = null;
  }
  if (container) {
    container.remove();
    container = null;
  }
  vi.restoreAllMocks();
});

function mount(node: React.ReactNode) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  return act(async () => {
    root!.render(node);
  });
}

function createActiveChatProps(quickReplies: QuickReplyItem[]): ComponentProps<typeof ActiveChatPane> {
  return {
    selectedConversation: { id: "conv-1", phone: "5531999990000", contactName: "Sandra", lastMessage: "Oi", updatedAt: "2026-11-30T18:00:00.000Z", sessionId: "main" } as any,
    messages: [], messageInput: "", setMessageInput: vi.fn(), sending: false,
    isRealtimeConnected: true, isWhatsappConnected: true, backendOnline: true, isTyping: false,
    suggestingResponse: false, replyingTo: null, setReplyingTo: vi.fn(), attachments: [], removeAttachment: vi.fn(), handleAttachFiles: vi.fn(),
    isRecording: false, recordingTime: 0, handleCancelRecording: vi.fn(), handleToggleRecording: vi.fn(),
    showEmojiPicker: false, setShowEmojiPicker: vi.fn(), EmojiPickerComponent: null, emojiPickerData: null, handleInsertEmoji: vi.fn(), handleSendMessage: vi.fn().mockResolvedValue(undefined),
    isDraggingFiles: false, setIsDraggingFiles: vi.fn(), messagesScrollRef: createRef(), loadMoreTriggerRef: createRef(), fileInputRef: createRef(), messageInputRef: createRef(), conversationSearchInputRef: createRef(),
    conversationSearchOpen: false, setConversationSearchOpen: vi.fn(), conversationSearchQuery: "", setConversationSearchQuery: vi.fn(), activeConversationSearchIndex: 0, setActiveConversationSearchIndex: vi.fn(),
    inboxRuntimeState: "ONLINE", canUseBackend: true, canSendMessages: true, aiEnabledForConversation: false, conversationAiOverrideEnabled: false, handleSetConversationAiEnabled: vi.fn().mockResolvedValue(undefined),
    isTabletLayout: false, setShowLeadPanel: vi.fn(), handleClearSelectedConversation: vi.fn(), archivedChatIds: [], handleArchiveSelectedConversation: vi.fn(), handleUnarchiveSelectedConversation: vi.fn(), handleBlockContact: vi.fn(), handleUnblockContact: vi.fn(),
    setRightPanelTab: vi.fn(), setRightPanelCollapsed: vi.fn(), messagesLoadFailed: false, loadingMessages: false, loadingOlderMessages: false, historySyncStatus: "idle", handleLoadOlderMessages: vi.fn().mockResolvedValue(undefined), handleRetryMessages: vi.fn().mockResolvedValue(undefined), unseenRealtimeCount: 0, scrollToLatestMessage: vi.fn(), keyboardOffset: 0, isMobile: false,
    messageReactions: {}, handleReactMessage: vi.fn(), setPreviewMedia: vi.fn(), setPreviewZoom: vi.fn(), activeMessageMenuId: null, setActiveMessageMenuId: vi.fn(), activeReactionPickerMessageId: null, setActiveReactionPickerMessageId: vi.fn(),
    handleCopyMessage: vi.fn(), handleReplyMessage: vi.fn(), handleForwardMessage: vi.fn(), handleDeleteMessage: vi.fn().mockResolvedValue(undefined), handleDownloadMedia: vi.fn(), handleToggleAudioPlayback: vi.fn(), loadingAudioMessageId: null, playingAudioMessageId: null, audioProgress: 0, audioDuration: 0,
    quickReplies, sendQuickReply: vi.fn().mockResolvedValue(undefined), applyPendingBackgroundUpdates: vi.fn().mockResolvedValue(undefined), pendingBackgroundUpdates: 0, error: null,
  };
}

describe("Inbox evolution: 3-tab quick replies + auto audio transcription", () => {
  it("filters slash options by source tab (all / whatsapp / system) and sets source", () => {
    const replies: QuickReplyItem[] = [
      { id: "wa-1", title: "/ola", shortcut: "ola", category: "whatsapp", text: "Oi via WA Web", source: "whatsapp" },
      { id: "sys-1", title: "Entrega", category: "vendas", text: "Prazo de entrega 2 dias", source: "system" },
    ];
    expect(buildSlashOptions(replies, "/", "all")).toHaveLength(2);
    const waOnly = buildSlashOptions(replies, "/", "whatsapp");
    expect(waOnly).toHaveLength(1);
    expect(waOnly[0].source).toBe("whatsapp");
    const sysOnly = buildSlashOptions(replies, "/", "system");
    expect(sysOnly).toHaveLength(1);
    expect(sysOnly[0].source).toBe("system");
  });

  it("renders 3 clickable source tabs with distinct colors in ActiveChatPane quick replies bar", async () => {
    vi.spyOn(apiService, "syncWhatsappQuickReplies").mockResolvedValue({ success: false, extracted: 0, created: 0, updated: 0, skipped: 0 });
    const replies: QuickReplyItem[] = [
      { id: "wa-1", title: "/wa_pix", shortcut: "wa_pix", category: "whatsapp", text: "Pix WhatsApp Web", source: "whatsapp" },
      { id: "sys-1", title: "Sistema Entrega", category: "vendas", text: "Dados entrega sistema", source: "system" },
    ];

    await mount(
      <MemoryRouter>
        <ActiveChatPane {...createActiveChatProps(replies)} />
      </MemoryRouter>,
    );

    const bar = container!.querySelector('[data-testid="quick-replies-bar"]')!;
    expect(bar).toBeTruthy();
    expect(bar.querySelectorAll('[data-quick-reply-source="whatsapp"]')).toHaveLength(1);
    expect(bar.querySelectorAll('[data-quick-reply-source="system"]')).toHaveLength(1);

    const waTab = Array.from(bar.querySelectorAll('[role="tab"]')).find((b) => b.textContent?.includes("WhatsApp Web")) as HTMLButtonElement;
    const sysTab = Array.from(bar.querySelectorAll('[role="tab"]')).find((b) => b.textContent?.includes("Sistema")) as HTMLButtonElement;

    await act(async () => { waTab.click(); });
    expect(bar.className).toContain("emerald");
    expect(bar.querySelectorAll('[data-quick-reply-source="whatsapp"]')).toHaveLength(1);
    expect(bar.querySelectorAll('[data-quick-reply-source="system"]')).toHaveLength(0);

    await act(async () => { sysTab.click(); });
    expect(bar.className).toContain("indigo");
    expect(bar.querySelectorAll('[data-quick-reply-source="system"]')).toHaveLength(1);
    expect(bar.querySelectorAll('[data-quick-reply-source="whatsapp"]')).toHaveLength(0);
  });

  it("auto-transcribes untranscribed client audio and displays transcription below player", async () => {
    const spy = vi.spyOn(apiService, "transcribeAudio").mockResolvedValue({
      text: "Oi, quero saber o preço do cimento",
      messageId: "msg-audio-auto-1",
      saved: true,
    });

    await mount(
      <MessageRow
        message={{
          id: "msg-audio-auto-1",
          conversationId: "conv-1",
          content: "[audio]",
          fromMe: false,
          mediaType: "audio",
          mediaUrl: "/media/default/audios/sample.ogg",
          createdAt: "2026-11-30T18:15:00.000Z",
          timestamp: "2026-11-30T18:15:00.000Z",
        }}
        onReact={vi.fn()}
        onOpenMediaPreview={vi.fn()}
        isMenuOpen={false}
        isReactionPickerOpen={false}
        onToggleMenu={vi.fn()}
        onToggleReactionPicker={vi.fn()}
        onCopyMessage={vi.fn()}
        onReplyMessage={vi.fn()}
        onForwardMessage={vi.fn()}
        onDeleteMessage={vi.fn()}
        onDownloadMedia={vi.fn()}
        backendOnline={true}
      />,
    );

    // Flush microtasks for async transcription resolution
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(spy).toHaveBeenCalledWith("/media/default/audios/sample.ogg", { messageId: "msg-audio-auto-1" });
    const box = container!.querySelector('[data-testid="audio-transcription-text"]');
    expect(box?.textContent).toContain("Oi, quero saber o preço do cimento");
  });
});
