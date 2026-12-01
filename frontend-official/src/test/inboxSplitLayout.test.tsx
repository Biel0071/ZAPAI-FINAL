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

describe("SidebarPanel width-adaptive priority & per-strip drag-to-scroll", () => {
  function createQrSidebarProps(overrides: Partial<ComponentProps<typeof SidebarPanel>> = {}): ComponentProps<typeof SidebarPanel> {
    return {
      selectedConversation: { id: "conv-1", phone: "5531999990000", contactName: "Sandra", lastMessage: "Oi", updatedAt: "2026-11-30T18:00:00.000Z", sessionId: "main" } as any,
      rightPanelTab: "qr",
      setRightPanelTab: vi.fn(),
      rightPanelCollapsed: false,
      setRightPanelCollapsed: vi.fn(),
      isTabletLayout: false,
      aiEnabledForConversation: false,
      aiRuntime: { globalEnabled: false, aiOn: false, providerReady: true, provider: "OpenAI", model: "gpt-4o-mini", memoryEnabled: true, loading: false, lastResponseAt: null, lastResponseTimeMs: null, promptTokens: 0, completionTokens: 0 },
      conversationAiOverrideEnabled: true,
      suggestingResponse: false,
      handleSuggestResponse: vi.fn().mockResolvedValue(undefined),
      messages: [],
      aiMemory: null,
      leadNotes: "",
      setLeadNotes: vi.fn(),
      handleSaveLeadNotes: vi.fn().mockResolvedValue(undefined),
      newTagInput: "",
      setNewTagInput: vi.fn(),
      handleAddTagToSelectedConversation: vi.fn(),
      handleRemoveTagFromSelectedConversation: vi.fn(),
      updatingAiToggle: false,
      handleSetConversationAiEnabled: vi.fn().mockResolvedValue(undefined),
      responseSearchQuery: "",
      setResponseSearchQuery: vi.fn(),
      quickReplies: [
        {
          id: "qr-wa-long",
          title: "Resposta rápida com nome muito longo para testar prioridade",
          category: "Atendimento",
          text: "Texto prévia detalhada da resposta",
          source: "whatsapp",
          sessionId: "main",
        } as any,
        {
          id: "qr-zai-flow",
          title: "Catálogo VIP",
          category: "Vendas",
          text: "",
          isFlow: true,
          source: "system",
          steps: [{ id: "s1", type: "text", value: "Veja catálogo", delayMs: 0 }],
        },
      ],
      sending: false,
      openCreateQuickReplyDialog: vi.fn(),
      quickReplyCategory: "all",
      setQuickReplyCategory: vi.fn(),
      sendQuickReply: vi.fn().mockResolvedValue(undefined),
      toggleFavoriteQuickReply: vi.fn(),
      openEditQuickReplyDialog: vi.fn(),
      duplicateQuickReply: vi.fn(),
      deleteQuickReply: vi.fn(),
      setMessageInput: vi.fn(),
      handleOpenMediaPreview: vi.fn(),
      handleDownloadMedia: vi.fn(),
      isWhatsappConnected: true,
      ...overrides,
    };
  }

  function stubResizeWidth(initialWidth: number) {
    let triggerResize: ((width: number) => void) | null = null;
    vi.stubGlobal(
      "ResizeObserver",
      class {
        private cb: ResizeObserverCallback;
        constructor(cb: ResizeObserverCallback) {
          this.cb = cb;
          triggerResize = (width: number) => {
            this.cb([{ contentRect: { width } } as ResizeObserverEntry], this as unknown as ResizeObserver);
          };
        }
        observe(target: Element) {
          this.cb([{ contentRect: { width: initialWidth }, target } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
        }
        disconnect() {}
        unobserve() {}
      },
    );
    return (width: number) => triggerResize?.(width);
  }

  it("prioritizes reply title in compact mode (260px), abbreviates WA tab, hides secondary badges/buttons, and isolates draggable to GripVertical", async () => {
    const emitResize = stubResizeWidth(260);
    const props = createQrSidebarProps();

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(<SidebarPanel {...props} />);
    });

    const aside = container.querySelector('aside[aria-label="Painel da conversa"]') as HTMLElement;
    expect(aside).toBeTruthy();
    expect(aside.getAttribute("data-panel-width-mode")).toBe("compact");

    // Compact WhatsApp tab label WA (1) with full title & aria-label
    const waTabBtn = container.querySelector('button[aria-label="WhatsApp (1)"]') as HTMLButtonElement;
    expect(waTabBtn).toBeTruthy();
    expect(waTabBtn.textContent?.trim()).toBe("WA (1)");
    expect(waTabBtn.title).toBe("WhatsApp (1)");

    // Filter pills are on a single horizontally-scrollable strip
    const filterStrip = container.querySelector('[data-testid="qr-filter-pills-strip"]') as HTMLDivElement;
    expect(filterStrip).toBeTruthy();
    expect(filterStrip.className).toContain("flex-nowrap");

    // Reply title is rendered without max-w-[50%] cap
    const titleSpan = Array.from(container.querySelectorAll("span")).find((s) =>
      s.textContent?.includes("Resposta rápida com nome muito longo para testar prioridade"),
    );
    expect(titleSpan).toBeTruthy();
    expect(titleSpan!.className).not.toContain("max-w-[50%]");

    // Compact origin dot replaces WA/ZAI pill, sessionId ('main'), and snippet preview
    expect(container.querySelector('[data-testid="qr-origin-dot-qr-wa-long"]')).toBeTruthy();
    expect(container.textContent).not.toContain("Texto prévia detalhada da resposta");
    expect(container.textContent).not.toContain("Fluxo sequencial");
    expect(Array.from(container.querySelectorAll("span")).some((s) => s.textContent?.trim() === "main")).toBe(false);

    // Inline Eye and Pin buttons are hidden in compact mode (only ••• and Send remain inline)
    expect(container.querySelector('button[aria-label="Editar e enviar Resposta rápida com nome muito longo para testar prioridade"]')).toBeNull();
    expect(container.querySelector('button[aria-label="Vincular a este contato"]')).toBeNull();
    expect(container.querySelector('button[aria-label="Opções de Resposta rápida com nome muito longo para testar prioridade"]')).toBeTruthy();
    expect(container.querySelector('button[aria-label="Enviar Resposta rápida com nome muito longo para testar prioridade agora"]')).toBeTruthy();

    // draggable is ONLY on the grip handles, NOT on outer row or outer category header
    const replyHandle = container.querySelector('[data-drag-handle="reply"]') as HTMLElement;
    const categoryHandle = container.querySelector('[data-drag-handle="category"]') as HTMLElement;
    expect(replyHandle).toBeTruthy();
    expect(replyHandle.getAttribute("draggable")).toBe("true");
    expect(replyHandle.parentElement?.getAttribute("draggable")).toBeNull();
    expect(categoryHandle).toBeTruthy();
    expect(categoryHandle.getAttribute("draggable")).toBe("true");
    expect(categoryHandle.parentElement?.getAttribute("draggable")).toBeNull();

    // Resizing to medium (350px) switches mode and reveals WhatsApp (1), WA/ZAI pills, and sessionId (>= 345) while keeping snippet/Eye/Pin hidden
    await act(async () => {
      emitResize(350);
    });
    expect(aside.getAttribute("data-panel-width-mode")).toBe("medium");
    expect(waTabBtn.textContent?.trim()).toBe("WhatsApp (1)");
    expect(Array.from(container.querySelectorAll("span")).some((s) => s.textContent?.trim() === "main")).toBe(true);
    expect(container.querySelector('button[aria-label="Editar e enviar Resposta rápida com nome muito longo para testar prioridade"]')).toBeNull();
  });

  it("renders full badges, sessionId, snippet preview, and inline Eye/Pin buttons in wide mode (420px)", async () => {
    stubResizeWidth(420);
    const props = createQrSidebarProps();

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(<SidebarPanel {...props} />);
    });

    const aside = container.querySelector('aside[aria-label="Painel da conversa"]') as HTMLElement;
    expect(aside.getAttribute("data-panel-width-mode")).toBe("wide");

    const waTabBtn = container.querySelector('button[aria-label="WhatsApp (1)"]') as HTMLButtonElement;
    expect(waTabBtn.textContent?.trim()).toBe("WhatsApp (1)");
    expect(container.querySelector('[data-testid="qr-filter-pills-strip"]')).toBeNull();

    expect(Array.from(container.querySelectorAll("span")).some((s) => s.textContent?.trim() === "WA")).toBe(true);
    expect(Array.from(container.querySelectorAll("span")).some((s) => s.textContent?.trim() === "ZAI")).toBe(true);
    expect(Array.from(container.querySelectorAll("span")).some((s) => s.textContent?.trim() === "main")).toBe(true);
    expect(container.textContent).toContain("Texto prévia detalhada da resposta");
    expect(container.textContent).toContain("Fluxo sequencial");

    expect(container.querySelector('button[aria-label="Editar e enviar Resposta rápida com nome muito longo para testar prioridade"]')).toBeTruthy();
    expect(container.querySelector('button[aria-label="Vincular a este contato"]')).toBeTruthy();
  });

  it("scrolls horizontally on item drag strip and suppresses accidental click when dragged > 4px, while allowing short clicks", async () => {
    stubResizeWidth(260);
    const props = createQrSidebarProps();

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(<SidebarPanel {...props} />);
    });

    const strip = container.querySelector('[data-testid="qr-item-drag-strip-qr-wa-long"]') as HTMLDivElement;
    expect(strip).toBeTruthy();
    const itemBtn = strip.querySelector("button") as HTMLButtonElement;
    expect(itemBtn).toBeTruthy();

    await act(async () => {
      strip.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, clientX: 120 }));
      strip.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 70 }));
      strip.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: 70 }));
      itemBtn.click();
    });

    expect(strip.scrollLeft).toBe(50);
    expect(props.setMessageInput).not.toHaveBeenCalled();

    // Flush the micro-timer reset and verify normal short click inserts quick reply into composer
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
      itemBtn.click();
    });

    expect(props.setMessageInput).toHaveBeenCalledWith("Texto prévia detalhada da resposta");
  });

  it("keeps horizontal drag active across window mousemove/mouseup even after mouseleave on narrow rows", async () => {
    stubResizeWidth(260);
    const props = createQrSidebarProps();

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(<SidebarPanel {...props} />);
    });

    const strip = container.querySelector('[data-testid="qr-item-drag-strip-qr-wa-long"]') as HTMLDivElement;
    expect(strip).toBeTruthy();

    await act(async () => {
      strip.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, clientX: 150 }));
      strip.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
      window.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 90 }));
    });

    expect(strip.scrollLeft).toBe(60);

    await act(async () => {
      window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: 90 }));
      window.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 20 }));
    });

    // After mouseup on window, further mousemoves do not change scrollLeft
    expect(strip.scrollLeft).toBe(60);
  });

  it("does not open Radix DropdownMenu when dragging horizontally on Por Tipo in qr-filter-pills-strip, but opens on short click", async () => {
    stubResizeWidth(260);
    const props = createQrSidebarProps();

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    await act(async () => {
      root!.render(<SidebarPanel {...props} />);
    });

    const filterStrip = container.querySelector('[data-testid="qr-filter-pills-strip"]') as HTMLDivElement;
    expect(filterStrip).toBeTruthy();
    const porTipoBtn = Array.from(filterStrip.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Por Tipo"),
    ) as HTMLButtonElement;
    expect(porTipoBtn).toBeTruthy();

    const makePointerDown = () =>
      typeof PointerEvent !== "undefined"
        ? new PointerEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: false, clientX: 120 })
        : new MouseEvent("pointerdown", { bubbles: true, button: 0, ctrlKey: false, clientX: 120 });

    // Drag > 4px starting on "Por Tipo"
    await act(async () => {
      porTipoBtn.dispatchEvent(makePointerDown());
      porTipoBtn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, clientX: 120 }));
      window.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 60 }));
      window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: 60 }));
      porTipoBtn.click();
    });

    expect(filterStrip.scrollLeft).toBe(60);
    expect(document.body.textContent).not.toContain("Fluxo Sequencial");

    // Flush reset and perform a short click without drag -> dropdown opens
    await act(async () => {
      await new Promise((r) => setTimeout(r, 10));
      porTipoBtn.dispatchEvent(makePointerDown());
      porTipoBtn.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0, clientX: 100 }));
      window.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, clientX: 100 }));
      porTipoBtn.click();
    });

    expect(document.body.textContent).toContain("Fluxo Sequencial");
  });
});
