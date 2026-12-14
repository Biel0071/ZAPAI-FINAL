import React, { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAppStore } from "@/state/stores/appStore";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const roleState = vi.hoisted(() => ({
  role: "user" as "user" | "admin" | "master",
  isLoading: false,
}));

const apiMocks = vi.hoisted(() => ({
  getPromptTemplates: vi.fn().mockResolvedValue([]),
  getAIAgents: vi.fn().mockResolvedValue({
    success: true,
    agents: [
      {
        key: "sofia",
        name: "Sofia",
        role: "Vendas & Atendimento",
        storeId: "store-1",
        sessionIds: [],
        active: true,
        status: "active",
      },
      {
        key: "lucas",
        name: "Lucas",
        role: "Suporte Técnico",
        storeId: "store-1",
        sessionIds: ["default"],
        active: false,
        status: "paused",
      },
    ],
  }),
  getStores: vi.fn().mockResolvedValue({
    success: true,
    stores: [{ id: "store-1", name: "Loja Central", numbers: [{ sessionId: "default" }] }],
  }),
  getConnections: vi.fn().mockResolvedValue([
    { sessionId: "default", sessionName: "WhatsApp Loja", phone: "+55 11 99999-0000", status: "connected" },
  ]),
  listSessions: vi.fn().mockResolvedValue([]),
  getAIStatus: vi.fn().mockResolvedValue({ enabled: true }),
  getAIMetrics: vi.fn().mockResolvedValue({
    repliesInPeriod: 0,
    tokensInPeriod: 0,
    messagesToday: 0,
    tokensToday: 0,
    providerLabel: "ZAI VPS",
  }),
  getZaiUsage: vi.fn().mockResolvedValue({ success: true, data: null }),
  getAgentLearning: vi.fn().mockResolvedValue({
    success: true,
    pending: [
      {
        id: 77,
        agent_key: "sofia",
        customer_question: "Vocês alugam betoneira?",
        ai_response: "Vou confirmar com a equipe.",
        contact_name: "Marcos",
        contact_phone: "5531988887777",
        created_at: "2026-12-01T14:20:00.000Z",
        status: "pending",
      },
    ],
    stats: { pending: 1, answered: 0, applied: 0, ignored: 0 },
  }),
  answerLearningEvent: vi.fn().mockResolvedValue({ success: true, event: { id: 77 } }),
  applyLearningAnswer: vi.fn().mockResolvedValue({ success: true, targetField: "products", formattedContent: "ok" }),
  ignoreLearningEvent: vi.fn().mockResolvedValue({ success: true, event: { id: 77 } }),
  testAIMessage: vi.fn().mockResolvedValue({
    success: true,
    result: {
      ok: true,
      response: "Vou verificar esse item com nossa equipe e já retorno!",
      needsHuman: true,
      circuitBreakerTriggered: true,
      learningEventCreated: true,
      learningQuestion: "Vocês alugam betoneira?",
      responseTimeMs: 320,
      totalTokens: 120,
    },
  }),
  createAIAgent: vi.fn().mockResolvedValue({ success: true, agent: { key: "nova-atendente", name: "Marina" } }),
  assignAttendantToConnection: vi.fn().mockResolvedValue({ success: true }),
  getConnectionsOverview: vi.fn().mockResolvedValue({ success: true, connections: [] }),
  setConnectionAIActive: vi.fn().mockResolvedValue({ success: true, sessionId: "default", active: false }),
  setConnectionStore: vi.fn().mockResolvedValue({ success: true, sessionId: "default", storeId: "store-1" }),
  applyAgentTemplateToConnection: vi.fn().mockResolvedValue({ success: true, agent: { key: "cloned", name: "Sofia – Wa 2" } }),
  setConnectionOwner: vi.fn().mockResolvedValue({ success: true, sessionId: "default", ownerUserId: 10 }),
  getAdminUsers: vi.fn().mockResolvedValue([{ id: 10, username: "operador", role: "user" }]),
  getCompanyEntitlements: vi.fn().mockResolvedValue({ company: { id: "default", name: "Loja" }, numberLimit: null, modules: [], legacyAccess: true, license: null }),
  getAgentCapabilitiesMatrix: vi.fn().mockResolvedValue({ success: true, capabilities: [] }),
  getAvailableAIProviders: vi.fn().mockResolvedValue({
    providers: [
      { id: "zai", hasCredential: true, defaultModel: "auto", models: [{ id: "auto", available: true }, { id: "jev-cloud", available: true }] },
    ],
  }),
  getAICredentials: vi.fn().mockResolvedValue({ credentials: [{ id: 1, provider_id: "zai", scope: "company", enabled: true, key_hint: "ap_te...9999" }] }),
  saveAICredential: vi.fn().mockResolvedValue({ success: true, credential: { id: 2, provider_id: "zai" } }),
  revokeAICredential: vi.fn().mockResolvedValue({ success: true }),
  getAgentFactoryTemplates: vi.fn().mockResolvedValue({ success: true, templates: [] }),
  getAgentVersions: vi.fn().mockResolvedValue({
    success: true,
    versions: [
      { id: 10, version_number: 8, change_scope: "configuration", created_by: "zapadmin", created_at: "2026-12-01T12:00:00Z" },
      { id: 9, version_number: 8, change_scope: "configuration", created_by: "zapadmin", created_at: "2026-12-01T12:00:00Z" },
      { id: 8, version_number: 7, change_scope: "configuration", created_by: "zapadmin", created_at: "2026-12-01T11:00:00Z" },
      { id: 7, version_number: 7, change_scope: "configuration", created_by: "zapadmin", created_at: "2026-12-01T11:00:00Z" },
    ],
  }),
  getConversations: vi.fn().mockResolvedValue([]),
  getQuickReplies: vi.fn().mockResolvedValue([]),
  getProducts: vi.fn().mockResolvedValue([]),
  getActiveQuickReplyFlow: vi.fn().mockResolvedValue({ success: true, flow: null }),
  getStorePixSettings: vi.fn().mockResolvedValue({ configured: false }),
  getMemoryAnalytics: vi.fn().mockResolvedValue({
    totalContacts: 12,
    totalMessages: 45,
    totalAudioRequests: 0,
    sentiments: { positive: 8, neutral: 4, negative: 0 },
    intents: {},
    topTags: [],
  }),
  searchMemory: vi.fn().mockResolvedValue([]),
  getMemoryEvolutionOverview: vi.fn().mockResolvedValue({
    success: true,
    accumulated: { activeMemories: 5 },
    periodMetrics: { conversationsAnalyzed: 3 },
    pending: {},
    applied: {},
    governance: { workers: [], recentRuns: [], canaryActive: 0, autoRollbacks: 0 },
  }),
  getCognitiveEvolution: vi.fn().mockResolvedValue({
    success: true,
    identified: [],
    pendingApproval: [],
    applied: [],
    history: [],
    versions: [],
    timeline: [],
  }),
  getMemoryGraph: vi.fn().mockResolvedValue({ success: true, data: { nodes: [], edges: [], stats: {} } }),
}));

vi.mock("@/core/services/apiService", () => ({
  API_ORIGIN: "",
  apiService: apiMocks,
  requestApiEndpoint: vi.fn().mockResolvedValue({ sessions: [] }),
}));

vi.mock("@/state/hooks/useUserRole", () => ({
  useUserRole: () => ({
    role: roleState.role,
    isLoading: roleState.isLoading,
    roleLevel: { viewer: 0, user: 1, supervisor: 2, admin: 3, master: 4 },
  }),
}));

vi.mock("@/state/hooks/useAdminAuth", () => ({
  useAdminAuth: () => ({ isAuthenticated: true, username: "operador", user: { role: roleState.role }, logout: vi.fn() }),
}));

vi.mock("@/state/hooks/use-mobile", () => ({
  useIsMobile: () => false,
  useViewMode: () => ["desktop", vi.fn()],
  setViewMode: vi.fn(),
  getViewMode: () => "desktop",
}));

vi.mock("@/state/hooks/use-toast", () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock("@/core/services/notifyService", () => ({
  notify: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock("@/components/layout/Header", () => ({
  Header: ({ title, actions }: { title: string; actions?: React.ReactNode }) => (
    <header data-testid="mock-header">
      <span>{title}</span>
      {actions}
    </header>
  ),
}));

vi.mock("@/components/evolution/HistoryBootstrapPanel", () => ({
  HistoryBootstrapPanel: () => <div>HistoryBootstrapPanel</div>,
}));

vi.mock("@/components/MemoryGraphViewer", () => ({
  MemoryGraphViewer: () => <div data-testid="memory-graph-mock" />,
}));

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

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", MockResizeObserver);

import AttendantsPage from "@/pages/Attendants/AttendantsPage";
import { NewAgentWizardModal } from "@/components/ai/NewAgentWizardModal";
import { EvolutionQuestionsQueuePanel } from "@/components/ai/EvolutionQuestionsQueuePanel";
import Memory from "@/pages/Memory";
import Inbox from "@/pages/Inbox";
import Connections from "@/pages/Connections";
import { ActiveChatPane } from "@/pages/Inbox/components/ActiveChatPane";

let root: Root;
let container: HTMLDivElement;

const OVERVIEW_FIXTURE = {
  success: true,
  connections: [
    {
      sessionId: "default",
      name: "WhatsApp Loja",
      phone: "+55 11 99999-0000",
      status: "connected",
      isOnline: true,
      ownerUserId: 10,
      ownerUsername: "operador",
      store: { id: "store-1", name: "Loja Central" },
      attendant: { key: "lucas", name: "Lucas", role: "Suporte Técnico" },
      aiActive: true,
    },
    {
      sessionId: "wa-2",
      name: "WhatsApp Filial",
      phone: "+55 11 88888-0000",
      status: "disconnected",
      isOnline: false,
      ownerUserId: null,
      ownerUsername: null,
      store: null,
      attendant: { key: "sofia", name: "Sofia", role: "Vendas & Atendimento" },
      aiActive: false,
    },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  apiMocks.getConnectionsOverview.mockResolvedValue({ success: true, connections: [] });
  roleState.role = "user";
  roleState.isLoading = false;
  useAppStore.setState({ sessions: [], aiProgressByConversationId: {}, conversations: [] });
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  container.remove();
  document.body.innerHTML = "";
});

async function flush() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

describe("Attendants Clean Initial View, Real Metrics, Evolution Queue & Generic Catalog", () => {
  it("starts in clean 'hide' state on /attendants with accurate Ativo/Pausado badges, floating avatar, and real 0 metrics (never fake 142/42.8K)", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/attendants"]}>
          <TooltipProvider>
            <AttendantsPage />
          </TooltipProvider>
        </MemoryRouter>,
      );
    });
    await flush();

    const text = document.body.textContent || "";
    expect(text).toContain("Atendentes Digitais");
    expect(text).toContain("Sofia");
    expect(text).toContain("Lucas");
    expect(text).toContain("Novo Atendente");

    // Sofia is active even without an assigned WhatsApp session -> must show "Ativo" + "Sem WhatsApp", NEVER "Pausado" or borrow another session
    const sofiaCard = document.querySelector('[data-attendant-card="sofia"]')!;
    expect(sofiaCard).not.toBeNull();
    expect(sofiaCard.textContent).toContain("Ativo");
    expect(sofiaCard.textContent).toContain("Sem WhatsApp");
    expect(sofiaCard.textContent).not.toContain("Pausado");
    expect(sofiaCard.querySelector("[data-floating-avatar]")).not.toBeNull();

    // Lucas is paused and assigned to "default" (connected) -> must show "Pausado" + "WhatsApp Online"
    const lucasCard = document.querySelector('[data-attendant-card="lucas"]')!;
    expect(lucasCard.textContent).toContain("Pausado");
    expect(lucasCard.textContent).toContain("WhatsApp Online");

    // Dados hide by default until an attendant card is clicked
    expect(document.querySelector('[data-testid="ai-metric-replies"]')).toBeNull();
    expect(document.querySelector('[data-testid="ai-metric-tokens"]')).toBeNull();
    expect(text).not.toContain("142");
    expect(text).not.toContain("42.8K");

    // Config panels & WhatsApp selector are completely hidden initially
    expect(text).not.toContain("1. Identidade & Avatar Studio");
    expect(text).not.toContain("WhatsApp do atendimento");
    const managementDetails = Array.from(document.querySelectorAll("details")).find((d) =>
      d.querySelector("summary")?.textContent?.includes("Gerenciar vínculos"),
    );
    expect(managementDetails?.open).toBe(false);

    // Normal user cannot see Admin-only Inteligência & Memória link
    expect(text).not.toContain("Inteligência & Memória");

    // Clicking an attendant card opens her metrics (still real 0)
    await act(async () => {
      (sofiaCard as HTMLElement).click();
    });
    await flush();
    expect(document.querySelector('[data-testid="ai-metric-replies"]')?.textContent).toContain("0");
    expect(document.querySelector('[data-testid="ai-metric-tokens"]')?.textContent).toContain("0");
  });

  it("queries getAIMetrics with datePreset and custom date range inputs", async () => {
    apiMocks.getAIMetrics.mockResolvedValue({
      repliesInPeriod: 27,
      tokensInPeriod: 3450,
      messagesToday: 27,
      tokensToday: 3450,
      providerLabel: "ZAI VPS",
    });

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/attendants"]}>
          <TooltipProvider>
            <AttendantsPage />
          </TooltipProvider>
        </MemoryRouter>,
      );
    });
    await flush();

    // Open an attendant card first since Dados de IA starts hidden until selection
    const sofiaCard = document.querySelector<HTMLElement>('[data-attendant-card="sofia"]')!;
    await act(async () => {
      sofiaCard.click();
    });
    await flush();

    expect(document.querySelector('[data-testid="ai-metric-replies"]')?.textContent).toContain("27");
    expect(document.querySelector('[data-testid="ai-metric-tokens"]')?.textContent).toContain("3.5K");

    const btn7d = document.querySelector<HTMLButtonElement>('[data-metrics-preset="7d"]')!;
    await act(async () => {
      btn7d.click();
    });
    await flush();
    expect(apiMocks.getAIMetrics).toHaveBeenCalledWith(expect.objectContaining({ datePreset: "7d" }));

    const btnCustom = document.querySelector<HTMLButtonElement>('[data-metrics-preset="custom"]')!;
    await act(async () => {
      btnCustom.click();
    });
    const startInput = document.querySelector<HTMLInputElement>('input[aria-label="Data inicial"]')!;
    const endInput = document.querySelector<HTMLInputElement>('input[aria-label="Data final"]')!;
    expect(startInput).not.toBeNull();
    expect(endInput).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(startInput, "2026-11-01");
      startInput.dispatchEvent(new Event("change", { bubbles: true }));
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(endInput, "2026-12-01");
      endInput.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flush();
    expect(apiMocks.getAIMetrics).toHaveBeenCalledWith(
      expect.objectContaining({ datePreset: "custom", startDate: "2026-11-01", endDate: "2026-12-01" }),
    );
  });

  it("opens configuration on Editar with all cards collapsed, shows sandbox escalation badge, and closes on Fechar edição", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/attendants"]}>
          <TooltipProvider>
            <AttendantsPage />
          </TooltipProvider>
        </MemoryRouter>,
      );
    });
    await flush();

    const sofiaCard = document.querySelector('[data-attendant-card="sofia"]')!;
    const editBtn = Array.from(sofiaCard.querySelectorAll("button")).find((b) => b.textContent?.includes("Editar"))!;
    await act(async () => {
      editBtn.click();
    });
    await flush();

    // All 5 accordions start collapsed (aria-expanded="false")
    expect(document.querySelector('[aria-controls="avatar-studio-content"]')?.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[aria-controls="objective-tone-content"]')?.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[aria-controls="providers-content"]')?.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector('[aria-controls="knowledge-content"]')?.getAttribute("aria-expanded")).toBe("false");
    const sandboxHeader = document.querySelector<HTMLElement>('[aria-controls="training-sandbox-content"]')!;
    expect(sandboxHeader.getAttribute("aria-expanded")).toBe("false");

    // Expand card 5 and test unanswered product ("betoneira")
    await act(async () => {
      sandboxHeader.click();
    });
    const input = document.querySelector<HTMLInputElement>('input[placeholder^="Pergunte algo"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Tem betoneira?");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const sendBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Enviar")!;
    await act(async () => {
      sendBtn.click();
    });
    await flush();

    expect(document.querySelector('[data-testid="sandbox-escalation-badge"]')?.textContent).toContain(
      "Escalação Humana / Tarja acionada no Inbox + Dúvida enviada à Fila de Evolução",
    );

    // Close edit mode returns to clean hide view
    const closeBtn = Array.from(document.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Fechar edição"),
    )!;
    await act(async () => {
      closeBtn.click();
    });
    expect(document.body.textContent).not.toContain("1. Identidade & Avatar Studio");
  });

  it("lets normal users expand and answer or ignore daily Evolution Questions in /attendants and standalone panel", async () => {
    roleState.role = "user";
    await act(async () => {
      root.render(
        <TooltipProvider>
          <EvolutionQuestionsQueuePanel agentKey="all" />
        </TooltipProvider>,
      );
    });
    await flush();

    expect(document.body.textContent).toContain("Vocês alugam betoneira?");
    expect(document.body.textContent).toContain("Marcos");

    const fieldSelect = document.querySelector<HTMLSelectElement>('select[aria-label="Campo destino da dúvida 77"]')!;
    await act(async () => {
      fieldSelect.value = "products";
      fieldSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });

    const textarea = document.querySelector<HTMLTextAreaElement>('textarea[aria-label="Resposta para dúvida 77"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(
        textarea,
        "Não trabalhamos com locação de betoneira no momento.",
      );
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    const teachBtn = Array.from(document.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Ensinar Atendente"),
    )!;
    await act(async () => {
      teachBtn.click();
    });
    await flush();

    expect(apiMocks.answerLearningEvent).toHaveBeenCalledWith(
      77,
      "Não trabalhamos com locação de betoneira no momento.",
    );
    expect(apiMocks.applyLearningAnswer).toHaveBeenCalledWith(
      77,
      "Não trabalhamos com locação de betoneira no momento.",
      "products",
    );
    expect(document.body.textContent).toContain(
      "Nenhuma dúvida pendente hoje — a IA está operando com o conhecimento atualizado.",
    );
  });

  it("allows ignoring an evolution question event from the queue", async () => {
    await act(async () => {
      root.render(
        <TooltipProvider>
          <EvolutionQuestionsQueuePanel agentKey="all" />
        </TooltipProvider>,
      );
    });
    await flush();
    const ignoreBtn = Array.from(document.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Ignorar"),
    )!;
    await act(async () => {
      ignoreBtn.click();
    });
    await flush();
    expect(apiMocks.ignoreLearningEvent).toHaveBeenCalledWith(77);
    expect(document.body.textContent).toContain(
      "Nenhuma dúvida pendente hoje — a IA está operando com o conhecimento atualizado.",
    );
  });

  it("keeps NewAgentWizardModal generic without hardcoded Camila or construction defaults", async () => {
    await act(async () => {
      root.render(
        <NewAgentWizardModal open={true} onOpenChange={() => {}} />,
      );
    });
    await flush();

    // Advance to step 4 (name input)
    for (let i = 0; i < 3; i++) {
      const nextBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("Avançar"))!;
      await act(async () => {
        nextBtn.click();
      });
    }
    const nameInput = document.querySelector<HTMLInputElement>('input[placeholder*="Digite o nome"]')!;
    expect(nameInput).not.toBeNull();
    expect(nameInput.value).toBe("");
    expect(document.body.textContent).not.toContain("Modelo Camila");
  });

  it("surfaces Dúvidas IA (N) drawer for normal users in Inbox and keeps ATENÇÃO HUMANA banner free of Vista Alegre hardcode", async () => {
    roleState.role = "user";
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/inbox"]}>
          <Inbox />
        </MemoryRouter>,
      );
    });
    await flush();

    const trigger = document.querySelector<HTMLButtonElement>('[data-testid="inbox-evolution-questions-trigger"]')!;
    expect(trigger).not.toBeNull();
    expect(trigger.textContent).toContain("Dúvidas IA");
    expect(trigger.textContent).toContain("1");
    expect(document.querySelector('[data-testid="inbox-evolution-questions-trigger-mobile"]')).not.toBeNull();

    await act(async () => {
      trigger.click();
    });
    await flush();
    expect(document.body.textContent).toContain("Vocês alugam betoneira?");

    // Verify ActiveChatPane ATENÇÃO HUMANA banner & absence of Vista Alegre hardcode
    await act(async () => {
      root.render(
        <MemoryRouter>
          <ActiveChatPane
            selectedConversation={{
              id: "conv-esc",
              phone: "5531999990000",
              contactName: "Cliente",
              lastMessage: "Quero betoneira",
              updatedAt: new Date().toISOString(),
              status: "pending_human",
              needsHuman: true,
              sessionId: "default",
            } as any}
            messages={[]}
            messageInput=""
            setMessageInput={vi.fn()}
            sending={false}
            isRealtimeConnected={true}
            isWhatsappConnected={true}
            backendOnline={true}
            isTyping={false}
            suggestingResponse={false}
            replyingTo={null}
            setReplyingTo={vi.fn()}
            attachments={[]}
            removeAttachment={vi.fn()}
            handleAttachFiles={vi.fn()}
            isRecording={false}
            recordingTime={0}
            handleCancelRecording={vi.fn()}
            handleToggleRecording={vi.fn()}
            showEmojiPicker={false}
            setShowEmojiPicker={vi.fn()}
            EmojiPickerComponent={null}
            emojiPickerData={null}
            handleInsertEmoji={vi.fn()}
            handleSendMessage={vi.fn().mockResolvedValue(undefined)}
            isDraggingFiles={false}
            setIsDraggingFiles={vi.fn()}
            messagesScrollRef={createRef()}
            loadMoreTriggerRef={createRef()}
            fileInputRef={createRef()}
            messageInputRef={createRef()}
            conversationSearchInputRef={createRef()}
            conversationSearchOpen={false}
            setConversationSearchOpen={vi.fn()}
            conversationSearchQuery=""
            setConversationSearchQuery={vi.fn()}
            activeConversationSearchIndex={0}
            setActiveConversationSearchIndex={vi.fn()}
            inboxRuntimeState="ONLINE"
            canUseBackend={true}
            canSendMessages={true}
            aiEnabledForConversation={false}
            conversationAiOverrideEnabled={false}
            handleSetConversationAiEnabled={vi.fn().mockResolvedValue(undefined)}
            isTabletLayout={false}
            setShowLeadPanel={vi.fn()}
            handleClearSelectedConversation={vi.fn()}
            archivedChatIds={[]}
            handleArchiveSelectedConversation={vi.fn()}
            handleUnarchiveSelectedConversation={vi.fn()}
            handleBlockContact={vi.fn()}
            handleUnblockContact={vi.fn()}
            setRightPanelTab={vi.fn()}
            setRightPanelCollapsed={vi.fn()}
            messagesLoadFailed={false}
            loadingMessages={false}
            loadingOlderMessages={false}
            historySyncStatus="idle"
            handleLoadOlderMessages={vi.fn().mockResolvedValue(undefined)}
            handleRetryMessages={vi.fn().mockResolvedValue(undefined)}
            unseenRealtimeCount={0}
            scrollToLatestMessage={vi.fn()}
            keyboardOffset={0}
            isMobile={false}
            messageReactions={{}}
            handleReactMessage={vi.fn()}
            setPreviewMedia={vi.fn()}
            setPreviewZoom={vi.fn()}
            activeMessageMenuId={null}
            setActiveMessageMenuId={vi.fn()}
            activeReactionPickerMessageId={null}
            setActiveReactionPickerMessageId={vi.fn()}
            handleCopyMessage={vi.fn()}
            handleReplyMessage={vi.fn()}
            handleForwardMessage={vi.fn()}
            handleDeleteMessage={vi.fn().mockResolvedValue(undefined)}
            handleDownloadMedia={vi.fn()}
            handleToggleAudioPlayback={vi.fn()}
            loadingAudioMessageId={null}
            playingAudioMessageId={null}
            audioProgress={0}
            audioDuration={0}
            quickReplies={[]}
            sendQuickReply={vi.fn().mockResolvedValue(undefined)}
            applyPendingBackgroundUpdates={vi.fn().mockResolvedValue(undefined)}
            pendingBackgroundUpdates={0}
            error={null}
          />
        </MemoryRouter>,
      );
    });
    await flush();

    expect(document.body.textContent).toContain("ATENÇÃO HUMANA");
    expect(document.body.textContent).toContain("Reativar IA");
    expect(document.body.textContent).not.toContain("DEPÓSITO VISTA ALEGRE");
  });

  it("restricts /memory to admin and renders back-link to /attendants plus selected agentKey badge", async () => {
    roleState.role = "user";
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/memory?agentKey=sofia"]}>
          <Memory />
        </MemoryRouter>,
      );
    });
    await flush();
    expect(document.body.textContent).toContain("Acesso administrativo obrigatório");

    roleState.role = "admin";
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/memory?agentKey=sofia"]}>
          <Memory />
        </MemoryRouter>,
      );
    });
    await flush();
    expect(document.body.textContent).toContain("Atendentes Digitais");
    expect(document.body.textContent).toContain("Agente: sofia");
  });

  it("removes Comparar 4x and redundant WhatsApp box, shows timer/tokens in live chat, and renders deduplicated Histórico do Agente inside Section 4", async () => {
    roleState.role = "admin";
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/attendants"]}>
          <TooltipProvider>
            <AttendantsPage />
          </TooltipProvider>
        </MemoryRouter>,
      );
    });
    await flush();

    const sofiaCard = document.querySelector('[data-attendant-card="sofia"]')!;
    const editBtn = Array.from(sofiaCard.querySelectorAll("button")).find((b) => b.textContent?.includes("Editar"))!;
    await act(async () => {
      editBtn.click();
    });
    await flush();

    expect(document.body.textContent).not.toContain("Comparar 4x");
    expect(document.body.textContent).not.toContain("WhatsApp do atendimento");

    // Section 2 no longer holds version history
    const objectiveHeader = document.querySelector<HTMLElement>('[aria-controls="objective-tone-content"]')!;
    await act(async () => {
      objectiveHeader.click();
    });
    const objectiveContent = document.querySelector("#objective-tone-content")!;
    expect(objectiveContent.textContent).not.toContain("Histórico");

    // Section 4 holds deduplicated Histórico do Agente below the prompt
    const knowledgeHeader = document.querySelector<HTMLElement>('[aria-controls="knowledge-content"]')!;
    await act(async () => {
      knowledgeHeader.click();
    });
    const knowledgeContent = document.querySelector("#knowledge-content")!;
    expect(knowledgeContent.textContent).toContain("Histórico do Agente");
    expect(knowledgeContent.textContent).toContain("2 versão(ões)");
    expect(knowledgeContent.querySelectorAll('[data-agent-version-row]').length).toBe(2);

    // Section 5 shows live chat + timer and tokens summary without Comparar 4x
    const sandboxHeader = document.querySelector<HTMLElement>('[aria-controls="training-sandbox-content"]')!;
    await act(async () => {
      sandboxHeader.click();
    });
    expect(document.querySelector('[data-sandbox-mode="compare"]')).toBeNull();
    expect(document.querySelector('[data-testid="sandbox-timer-summary"]')).not.toBeNull();
    expect(document.querySelector('[data-testid="sandbox-tokens-summary"]')).not.toBeNull();

    const input = document.querySelector<HTMLInputElement>('input[placeholder^="Pergunte algo"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Vocês têm cimento?");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const sendBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Enviar")!;
    await act(async () => {
      sendBtn.click();
    });
    await flush();

    expect(document.querySelector('[data-testid="sandbox-timer-summary"]')?.textContent).toContain("320ms");
    expect(document.querySelector('[data-testid="sandbox-tokens-summary"]')?.textContent).toContain("120 tokens");
  });

  it("renders 1 row per WhatsApp without 'Todas as Lojas' and hides admin selectors for normal user", async () => {
    apiMocks.getConnectionsOverview.mockResolvedValue(OVERVIEW_FIXTURE);
    roleState.role = "user";
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/attendants"]}>
          <TooltipProvider>
            <AttendantsPage />
          </TooltipProvider>
        </MemoryRouter>,
      );
    });
    await flush();

    expect(document.body.textContent).not.toContain("Todas as Lojas");
    const list = document.querySelector('[data-testid="whatsapp-connections-list"]')!;
    expect(list).not.toBeNull();
    expect(list.querySelectorAll('[data-testid^="connection-row-"]').length).toBe(2);

    // User cannot see admin attendant/store selects or Dados de IA scope select
    expect(document.querySelector('select[aria-label="Escopo dos Dados de IA"]')).toBeNull();
    expect(document.querySelector('select[aria-label^="Atendente do WhatsApp"]')).toBeNull();
    expect(document.querySelector('select[aria-label^="Loja do WhatsApp"]')).toBeNull();
  });

  it("toggles per-WhatsApp AI active status and rolls back cleanly on API failure", async () => {
    apiMocks.getConnectionsOverview.mockResolvedValue(OVERVIEW_FIXTURE);
    roleState.role = "user";
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/attendants"]}>
          <TooltipProvider>
            <AttendantsPage />
          </TooltipProvider>
        </MemoryRouter>,
      );
    });
    await flush();

    const toggleBtn = document.querySelector<HTMLButtonElement>('[data-testid="connection-ai-toggle-default"]')!;
    expect(toggleBtn.textContent).toContain("Ativo");

    apiMocks.setConnectionAIActive.mockRejectedValueOnce(new Error("Falha ao salvar"));
    await act(async () => {
      toggleBtn.click();
    });
    await flush();

    expect(apiMocks.setConnectionAIActive).toHaveBeenCalledWith("default", false);
    // Rolled back to "Ativo" on rejection
    expect(document.querySelector('[data-testid="connection-ai-toggle-default"]')?.textContent).toContain("Ativo");

    // Success flips state without error
    apiMocks.setConnectionAIActive.mockResolvedValueOnce({ success: true, sessionId: "default", active: false });
    await act(async () => {
      document.querySelector<HTMLButtonElement>('[data-testid="connection-ai-toggle-default"]')!.click();
    });
    await flush();
    expect(apiMocks.setConnectionAIActive).toHaveBeenLastCalledWith("default", false);
  });

  it("shows Dados de IA scope selector and per-WhatsApp admin selectors for admin and passes sessionId/agentKey to getAIMetrics", async () => {
    apiMocks.getConnectionsOverview.mockResolvedValue(OVERVIEW_FIXTURE);
    roleState.role = "admin";
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/attendants"]}>
          <TooltipProvider>
            <AttendantsPage />
          </TooltipProvider>
        </MemoryRouter>,
      );
    });
    await flush();

    expect(document.querySelector('select[aria-label^="Atendente do WhatsApp"]')).not.toBeNull();
    expect(document.querySelector('select[aria-label^="Loja do WhatsApp"]')).not.toBeNull();

    // Dados hide by default until an attendant is clicked
    expect(document.querySelector('select[aria-label="Escopo dos Dados de IA"]')).toBeNull();

    const sofiaCard = document.querySelector<HTMLElement>('[data-attendant-card="sofia"]')!;
    await act(async () => {
      sofiaCard.click();
    });
    await flush();

    const scopeSelect = document.querySelector<HTMLSelectElement>('select[aria-label="Escopo dos Dados de IA"]')!;
    expect(scopeSelect).not.toBeNull();
    expect(scopeSelect.value).toBe("agent:sofia");

    await act(async () => {
      scopeSelect.value = "session:default";
      scopeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flush();
    expect(apiMocks.getAIMetrics).toHaveBeenLastCalledWith(
      expect.objectContaining({ sessionId: "default", agentKey: undefined }),
    );

    await act(async () => {
      scopeSelect.value = "agent:sofia";
      scopeSelect.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await flush();
    expect(apiMocks.getAIMetrics).toHaveBeenLastCalledWith(
      expect.objectContaining({ agentKey: "sofia", sessionId: undefined }),
    );
  });

  it("shows 'Usar atendente como molde' on Connections only for admin", async () => {
    apiMocks.getConnectionsOverview.mockResolvedValue(OVERVIEW_FIXTURE);
    apiMocks.listSessions.mockResolvedValue([
      { id: "default", sessionId: "default", name: "WhatsApp Loja", phone: "+55 11 99999-0000", status: "connected" },
    ]);
    useAppStore.setState({
      sessions: [{ id: "default", name: "WhatsApp Loja", phone: "+55 11 99999-0000", status: "connected" }] as any,
    });

    roleState.role = "admin";
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/connections"]}>
          <TooltipProvider>
            <Connections />
          </TooltipProvider>
        </MemoryRouter>,
      );
    });
    await flush();
    expect(document.body.textContent).toContain("Usar atendente como molde");
    expect(document.querySelector('select[aria-label^="Dono do WhatsApp"]')).not.toBeNull();

    await act(async () => {
      root.unmount();
    });
    root = createRoot(container);

    roleState.role = "user";
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/connections"]}>
          <TooltipProvider>
            <Connections />
          </TooltipProvider>
        </MemoryRouter>,
      );
    });
    await flush();
    expect(document.body.textContent).not.toContain("Usar atendente como molde");
    expect(document.querySelector('select[aria-label^="Dono do WhatsApp"]')).toBeNull();
  });

  it("keeps live chat input enabled while waiting and recompiles consecutive user messages into a single reply", async () => {
    roleState.role = "admin";

    let resolveFirst!: (val: any) => void;
    let resolveSecond!: (val: any) => void;
    const firstPromise = new Promise((r) => {
      resolveFirst = r;
    });
    const secondPromise = new Promise((r) => {
      resolveSecond = r;
    });

    apiMocks.testAIMessage
      .mockReturnValueOnce(firstPromise)
      .mockReturnValueOnce(secondPromise);

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/attendants"]}>
          <TooltipProvider>
            <AttendantsPage />
          </TooltipProvider>
        </MemoryRouter>,
      );
    });
    await flush();

    const sofiaCard = document.querySelector('[data-attendant-card="sofia"]')!;
    const editBtn = Array.from(sofiaCard.querySelectorAll("button")).find((b) => b.textContent?.includes("Editar"))!;
    await act(async () => {
      editBtn.click();
    });
    await flush();

    const sandboxHeader = document.querySelector<HTMLElement>('[aria-controls="training-sandbox-content"]')!;
    await act(async () => {
      sandboxHeader.click();
    });

    const input = document.querySelector<HTMLInputElement>('input[placeholder^="Pergunte algo"]')!;
    const sendBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Enviar")!;

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "queria 50 cimentos");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      sendBtn.click();
    });

    expect(apiMocks.testAIMessage).toHaveBeenCalledTimes(1);
    expect(input.disabled).toBe(false);
    expect(document.body.textContent).toContain("queria 50 cimentos");

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "e 200 tijolos de 8 furos");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(sendBtn.disabled).toBe(false);
    await act(async () => {
      sendBtn.click();
    });

    expect(apiMocks.testAIMessage).toHaveBeenCalledTimes(2);
    expect(apiMocks.testAIMessage.mock.calls[1][0]).toEqual(
      expect.objectContaining({
        message: "queria 50 cimentos\ne 200 tijolos de 8 furos",
      }),
    );
    expect(document.body.textContent).toContain("e 200 tijolos de 8 furos");
    expect(document.body.textContent).toContain("recompilando 2 mensagens");

    // Stale first response settles after 2nd request and must be ignored
    await act(async () => {
      resolveFirst({
        success: true,
        result: {
          ok: true,
          response: "RESPOSTA ANTIGA INCOMPLETA",
          responseTimeMs: 210,
          totalTokens: 80,
        },
      });
    });
    await flush();
    expect(document.body.textContent).not.toContain("RESPOSTA ANTIGA INCOMPLETA");

    // Authoritative compiled second response renders cleanly
    await act(async () => {
      resolveSecond({
        success: true,
        result: {
          ok: true,
          response: "50 Cimento + 200 Tijolo 8 furos = R$ 1.251,00.",
          responseTimeMs: 410,
          totalTokens: 150,
        },
      });
    });
    await flush();
    expect(document.body.textContent).toContain("50 Cimento + 200 Tijolo 8 furos = R$ 1.251,00.");
  });

  it("requires and saves API Platform key in Section 3 and renders Inserir API Key recovery when missing", async () => {
    roleState.role = "admin";
    apiMocks.getAvailableAIProviders.mockResolvedValueOnce({
      providers: [{ id: "zai", hasCredential: false, defaultModel: "auto", models: [{ id: "auto", available: false }] }],
    });
    apiMocks.getAICredentials.mockResolvedValueOnce({ credentials: [] });
    apiMocks.testAIMessage.mockResolvedValueOnce({
      success: false,
      errorCode: "API_PLATFORM_KEY_REQUIRED",
      requiresApiKey: true,
      result: {
        ok: false,
        requiresApiKey: true,
        errorCode: "API_PLATFORM_KEY_REQUIRED",
        error: "Chave da API Platform não configurada.",
      },
    } as any);

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/attendants"]}>
          <TooltipProvider>
            <AttendantsPage />
          </TooltipProvider>
        </MemoryRouter>,
      );
    });
    await flush();

    const sofiaCard = document.querySelector('[data-attendant-card="sofia"]')!;
    const editBtn = Array.from(sofiaCard.querySelectorAll("button")).find((b) => b.textContent?.includes("Editar"))!;
    await act(async () => {
      editBtn.click();
    });
    await flush();

    // Open Chat ao Vivo and test without API Key
    const sandboxHeader = document.querySelector<HTMLElement>('[aria-controls="training-sandbox-content"]')!;
    await act(async () => {
      sandboxHeader.click();
    });
    expect(document.querySelector('[data-testid="sandbox-missing-key-warning"]')).not.toBeNull();

    const input = document.querySelector<HTMLInputElement>('input[placeholder^="Pergunte algo"]')!;
    const sendBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Enviar")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "oi");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      sendBtn.click();
    });
    await flush();

    const insertKeyBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("Inserir API Key"))!;
    expect(insertKeyBtn).toBeDefined();
    await act(async () => {
      insertKeyBtn.click();
    });
    await flush();

    // Section 3 expands with API Platform Key input and saves key via saveAICredential
    const keyInput = document.querySelector<HTMLInputElement>('input[aria-label="Chave da API Platform"]')!;
    expect(keyInput).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(keyInput, "ap_live_123456");
      keyInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const saveKeyBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Salvar")!;
    await act(async () => {
      saveKeyBtn.click();
    });
    await flush();

    expect(apiMocks.saveAICredential).toHaveBeenCalledWith(
      expect.objectContaining({ providerId: "zai", apiKey: "ap_live_123456" }),
    );
  });

  it("hides API key input and masked hints when API Platform provider is already connected for admin", async () => {
    roleState.role = "admin";
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/attendants"]}>
          <TooltipProvider>
            <AttendantsPage />
          </TooltipProvider>
        </MemoryRouter>,
      );
    });
    await flush();

    // Initial load hides attendant details panel ("dados hide")
    expect(document.querySelector('[data-testid="attendant-details-panel"]')).toBeNull();

    const sofiaCard = document.querySelector<HTMLElement>('[data-attendant-card="sofia"]')!;
    await act(async () => {
      sofiaCard.click();
    });
    await flush();

    expect(document.querySelector('[data-testid="attendant-details-panel"]')).not.toBeNull();
    const providersHeader = document.querySelector<HTMLElement>('[aria-controls="providers-content"]')!;
    await act(async () => {
      providersHeader.click();
    });
    await flush();

    expect(document.querySelector('[data-testid="api-platform-connected-banner"]')).not.toBeNull();
    expect(document.querySelector('input[aria-label="Chave da API Platform"]')).toBeNull();
  });

  it("holds fast reply to match configured 30s-40s operator cadence with countdown and recompiles if another message arrives mid-hold", async () => {
    roleState.role = "admin";
    let resolveFirst!: (val: any) => void;
    let resolveSecond!: (val: any) => void;
    apiMocks.testAIMessage
      .mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }))
      .mockImplementationOnce(() => new Promise((r) => { resolveSecond = r; }));

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/attendants"]}>
          <TooltipProvider>
            <AttendantsPage />
          </TooltipProvider>
        </MemoryRouter>,
      );
    });
    await flush();

    const sofiaCard = document.querySelector('[data-attendant-card="sofia"]')!;
    const editBtn = Array.from(sofiaCard.querySelectorAll("button")).find((b) => b.textContent?.includes("Editar"))!;
    await act(async () => {
      editBtn.click();
    });
    await flush();

    const sandboxHeader = document.querySelector<HTMLElement>('[aria-controls="training-sandbox-content"]')!;
    await act(async () => {
      sandboxHeader.click();
    });

    const minInput = document.querySelector<HTMLInputElement>('input[aria-label="Tempo mínimo de resposta (s)"]')!;
    const maxInput = document.querySelector<HTMLInputElement>('input[aria-label="Tempo máximo de resposta (s)"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(minInput, "30");
      minInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(maxInput, "40");
      maxInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(document.querySelector('[data-testid="sandbox-cadence-badge"]')?.textContent).toContain("30s–40s");

    const input = document.querySelector<HTMLInputElement>('input[placeholder^="Pergunte algo"]')!;
    const sendBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Enviar")!;

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "oi");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      sendBtn.click();
    });

    // API responds in 5s, UI holds with cadence countdown instead of immediate dispatch
    await act(async () => {
      resolveFirst({
        success: true,
        result: { ok: true, response: "Oi! Posso ajudar?", responseTimeMs: 5000, totalTokens: 40 },
      });
    });
    await flush();

    const countdownEl = document.querySelector('[data-testid="sandbox-cadence-countdown"]');
    expect(countdownEl).not.toBeNull();
    expect(countdownEl?.textContent).toContain("API respondeu em 5.0s");
    expect(countdownEl?.textContent).toContain("Janela configurada: 30s–40s");
    expect(document.body.textContent).not.toContain("Oi! Posso ajudar?");

    // Customer sends a 2nd message during cadence countdown -> cancels dispatch and recompiles both
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "quero 10 cimentos");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      sendBtn.click();
    });

    expect(apiMocks.testAIMessage).toHaveBeenCalledTimes(2);
    expect(apiMocks.testAIMessage.mock.calls[1][0]).toEqual(
      expect.objectContaining({ message: "oi\nquero 10 cimentos" }),
    );
    expect(document.querySelector('[data-testid="sandbox-cadence-countdown"]')).toBeNull();

    await act(async () => {
      resolveSecond({
        success: true,
        result: { ok: true, response: "10 Cimento ficam em R$ 219,00.", responseTimeMs: 3000, totalTokens: 65 },
      });
    });
    await flush();

    // Now click "Disparar agora" to flush immediately without waiting 30s
    const flushBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Disparar agora")!;
    expect(flushBtn).toBeDefined();
    await act(async () => {
      flushBtn.click();
    });
    await flush();

    expect(document.body.textContent).toContain("10 Cimento ficam em R$ 219,00.");
    expect(document.body.textContent).not.toContain("Oi! Posso ajudar?");
  });
});
