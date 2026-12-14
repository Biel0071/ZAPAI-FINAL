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
  it("filters slash options by source tab (all / whatsapp / system), sets source, and cleans JSON previews", () => {
    const replies: QuickReplyItem[] = [
      { id: "wa-1", title: "/ola", shortcut: "ola", category: "whatsapp", text: "Oi via WA", source: "whatsapp" },
      { id: "sys-1", title: "Entrega", category: "vendas", text: "Prazo de entrega 2 dias", source: "system" },
      {
        id: "sys-json",
        title: "Catálogo JSON",
        shortcut: "catalogo",
        category: "vendas",
        text: JSON.stringify([{ type: "text", value: "Confira nosso catálogo atualizado" }, { type: "image", value: "/media/cat.png" }]),
        items: [{ type: "text", value: "Confira nosso catálogo atualizado" }, { type: "image", value: "/media/cat.png" }],
        isFlow: true,
        source: "system",
      },
    ];
    expect(buildSlashOptions(replies, "/", "all")).toHaveLength(3);
    const waOnly = buildSlashOptions(replies, "/", "whatsapp");
    expect(waOnly).toHaveLength(1);
    expect(waOnly[0].source).toBe("whatsapp");
    expect(waOnly[0].desc).toContain("WhatsApp:");
    const sysOnly = buildSlashOptions(replies, "/", "system");
    expect(sysOnly).toHaveLength(2);
    expect(sysOnly[0].source).toBe("system");
    expect(sysOnly[0].desc).toContain("ZAI:");
    const jsonOption = sysOnly.find((o) => o.reply.id === "sys-json")!;
    expect(jsonOption.text).toBe("Confira nosso catálogo atualizado");
    expect(jsonOption.text).not.toContain("{");

    const jsonTitleReply: QuickReplyItem = {
      id: "sys-json-title",
      title: '{"steps":[{"type":"text","value":"Bom dia, cliente!"}]}',
      category: "geral",
      text: '{"steps":[{"type":"text","value":"Bom dia, cliente!"}]}',
      source: "system",
    };
    const [cleaned] = buildSlashOptions([jsonTitleReply], "/", "all");
    expect(cleaned.text).toBe("Bom dia, cliente!");
    expect(cleaned.cmd).not.toContain("steps");
    expect(cleaned.text).not.toContain("{");
  });

  it("renders Todos / WhatsApp / ZAI tabs, 1-row carousel without 12-item cap, drag click guard, and auto-syncs WA", async () => {
    const syncSpy = vi.spyOn(apiService, "syncWhatsappQuickReplies").mockResolvedValue({
      success: true,
      extracted: 1,
      created: 1,
      updated: 0,
      skipped: 0,
    });
    const replies: QuickReplyItem[] = [
      { id: "wa-1", title: "/wa_pix", shortcut: "wa_pix", category: "whatsapp", text: "Pix WhatsApp", source: "whatsapp" },
      ...Array.from({ length: 14 }, (_, i) => ({
        id: `sys-${i + 1}`,
        title: `ZAI ${i + 1}`,
        category: "vendas",
        text: `Dados ZAI ${i + 1}`,
        source: "system" as const,
      })),
    ];

    const props = createActiveChatProps(replies);
    await mount(
      <MemoryRouter>
        <ActiveChatPane {...props} />
      </MemoryRouter>,
    );

    expect(syncSpy).toHaveBeenCalledWith("main", false);

    const bar = container!.querySelector('[data-testid="quick-replies-bar"]')!;
    expect(bar).toBeTruthy();
    expect(bar.querySelectorAll('[data-quick-reply-source="whatsapp"]')).toHaveLength(1);
    expect(bar.querySelectorAll('[data-quick-reply-source="system"]')).toHaveLength(14);
    expect(bar.textContent).not.toContain("ver todas");

    const carousel = bar.querySelector('[data-testid="quick-replies-carousel"]') as HTMLDivElement;
    expect(carousel.className).toContain("grid-rows-1");
    expect(carousel.className).not.toContain("grid-rows-2");
    expect(carousel.className).toContain("grid-flow-col");

    const allTab = Array.from(bar.querySelectorAll('[role="tab"]')).find((b) => b.textContent?.includes("Todos")) as HTMLButtonElement;
    const waTab = Array.from(bar.querySelectorAll('[role="tab"]')).find((b) => b.textContent?.includes("WhatsApp")) as HTMLButtonElement;
    const zaiTab = Array.from(bar.querySelectorAll('[role="tab"]')).find((b) => b.textContent?.includes("ZAI")) as HTMLButtonElement;
    expect(allTab).toBeTruthy();
    expect(waTab).toBeTruthy();
    expect(zaiTab).toBeTruthy();

    await act(async () => { waTab.click(); });
    expect(bar.className).toContain("emerald");
    expect(bar.querySelectorAll('[data-quick-reply-source="whatsapp"]')).toHaveLength(1);
    expect(bar.querySelectorAll('[data-quick-reply-source="system"]')).toHaveLength(0);

    await act(async () => { zaiTab.click(); });
    expect(bar.className).toContain("indigo");
    expect(bar.querySelectorAll('[data-quick-reply-source="system"]')).toHaveLength(14);
    expect(bar.querySelectorAll('[data-quick-reply-source="whatsapp"]')).toHaveLength(0);

    // Dragging > 4px must suppress click on quick reply pill
    const firstZaiBtn = bar.querySelector('[data-quick-reply-source="system"]') as HTMLButtonElement;
    await act(async () => {
      carousel.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, clientX: 100 }));
      carousel.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 60 }));
      carousel.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: 60 }));
      firstZaiBtn.click();
    });
    expect(props.setMessageInput).not.toHaveBeenCalled();

    // Flush the micro-timer reset and verify normal click works
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
      firstZaiBtn.click();
    });
    expect(props.setMessageInput).toHaveBeenCalledWith("Dados ZAI 1");

    // Manual "Detectar WA" triggers forceResync = true
    const detectBtn = Array.from(bar.querySelectorAll("button")).find((b) => b.textContent?.includes("Detectar WA")) as HTMLButtonElement;
    expect(detectBtn).toBeTruthy();
    await act(async () => { detectBtn.click(); });
    expect(syncSpy).toHaveBeenCalledWith("main", true);
  });

  it("keeps Gerenciar button accessible when 0 quick replies exist and strips raw JSON from pill labels", async () => {
    vi.spyOn(apiService, "syncWhatsappQuickReplies").mockResolvedValue({
      success: false,
      extracted: 0,
      created: 0,
      updated: 0,
      skipped: 0,
    });

    await mount(
      <MemoryRouter>
        <ActiveChatPane {...createActiveChatProps([])} />
      </MemoryRouter>,
    );
    const barEmpty = container!.querySelector('[data-testid="quick-replies-bar"]')!;
    const gerenciarBtn = Array.from(barEmpty.querySelectorAll("button")).find((b) => b.textContent?.includes("Gerenciar"));
    expect(gerenciarBtn).toBeTruthy();

    await act(async () => { root!.unmount(); });
    root = null;
    container!.remove();
    container = null;

    await mount(
      <MemoryRouter>
        <ActiveChatPane
          {...createActiveChatProps([
            {
              id: "qr-raw-json-title",
              title: '{"steps":[{"type":"text","value":"Mensagem limpa da pill"}]}',
              category: "geral",
              text: '{"steps":[{"type":"text","value":"Mensagem limpa da pill"}]}',
              source: "system",
            },
          ])}
        />
      </MemoryRouter>,
    );
    const barWithJson = container!.querySelector('[data-testid="quick-replies-bar"]')!;
    expect(barWithJson.textContent).toContain("Mensagem limpa da pill");
    expect(barWithJson.textContent).not.toContain("{");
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

  it("renders Microphone icon button and manually transcribes using messageId even when signed mediaUrl is missing", async () => {
    const spy = vi.spyOn(apiService, "transcribeAudio").mockResolvedValue({
      text: "Quero saber o valor do tijolo.",
      messageId: "370670",
      saved: true,
    });

    await mount(
      <MessageRow
        message={{
          id: "370670",
          conversationId: "conv-1",
          content: "[audio]",
          fromMe: true,
          mediaType: "audio",
          mediaPath: "",
          createdAt: "2026-12-13T09:29:46.000Z",
          timestamp: "2026-12-13T09:29:46.000Z",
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

    const btn = container!.querySelector<HTMLButtonElement>('[data-testid="audio-transcribe-btn"]')!;
    expect(btn).not.toBeNull();
    expect(btn.textContent?.trim()).toBe("Transcrever");
    expect(btn.querySelector("svg")).not.toBeNull();

    await act(async () => {
      btn.click();
    });
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(spy).toHaveBeenCalledWith("", { messageId: "370670" });
    const box = container!.querySelector('[data-testid="audio-transcription-text"]');
    expect(box?.textContent).toContain("Quero saber o valor do tijolo.");
  });
});
