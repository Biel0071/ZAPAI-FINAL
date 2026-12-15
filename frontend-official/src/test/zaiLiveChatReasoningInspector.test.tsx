import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useAppStore } from "@/state/stores/appStore";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const apiMocks = vi.hoisted(() => ({
  getPromptTemplates: vi.fn().mockResolvedValue([]),
  getAIAgents: vi.fn().mockResolvedValue({
    success: true,
    agents: [
      {
        key: "camila",
        name: "Camila",
        role: "Assistente de Vendas",
        storeId: "store-alfa",
        sessionIds: ["main"],
        active: true,
        status: "active",
      },
    ],
  }),
  getStores: vi.fn().mockResolvedValue({
    success: true,
    stores: [{ id: "store-alfa", name: "Depósito Vista Alegre", numbers: [{ sessionId: "main" }] }],
  }),
  getConnections: vi.fn().mockResolvedValue([
    { sessionId: "main", sessionName: "main", phone: "+55 31 9367-2075", status: "connected" },
  ]),
  listSessions: vi.fn().mockResolvedValue([]),
  getAIStatus: vi.fn().mockResolvedValue({ enabled: true }),
  getAIMetrics: vi.fn().mockResolvedValue({
    repliesInPeriod: 10,
    tokensInPeriod: 1200,
    messagesToday: 10,
    tokensToday: 1200,
    providerLabel: "API Platform",
  }),
  getZaiUsage: vi.fn().mockResolvedValue({ success: true, data: null }),
  getAgentLearning: vi.fn().mockResolvedValue({ success: true, pending: [], stats: { pending: 0, answered: 0, applied: 0, ignored: 0 } }),
  getAgentFactoryTemplates: vi.fn().mockResolvedValue({ success: true, templates: [] }),
  getAgentVersions: vi.fn().mockResolvedValue({ success: true, versions: [] }),
  getConversations: vi.fn().mockResolvedValue([]),
  getQuickReplies: vi.fn().mockResolvedValue([]),
  getProducts: vi.fn().mockResolvedValue([]),
  getActiveQuickReplyFlow: vi.fn().mockResolvedValue({ success: true, flow: null }),
  getStorePixSettings: vi.fn().mockResolvedValue({ configured: false }),
  getMemoryAnalytics: vi.fn().mockResolvedValue({
    totalContacts: 1,
    totalMessages: 2,
    totalAudioRequests: 0,
    sentiments: { positive: 1, neutral: 0, negative: 0 },
    intents: {},
    topTags: [],
  }),
  searchMemory: vi.fn().mockResolvedValue([]),
  getMemoryEvolutionOverview: vi.fn().mockResolvedValue({
    success: true,
    accumulated: { activeMemories: 1 },
    periodMetrics: { conversationsAnalyzed: 1 },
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
  getConnectionsOverview: vi.fn().mockResolvedValue({ success: true, connections: [] }),
  getCompanyEntitlements: vi.fn().mockResolvedValue({ company: { id: "default", name: "Loja" }, numberLimit: null, modules: [], legacyAccess: true, license: null }),
  getAgentCapabilitiesMatrix: vi.fn().mockResolvedValue({ success: true, capabilities: [] }),
  getAvailableAIProviders: vi.fn().mockResolvedValue({
    providers: [{ id: "zai", hasCredential: true, defaultModel: "auto", models: [{ id: "auto", available: true }] }],
  }),
  getAICredentials: vi.fn().mockResolvedValue({ credentials: [{ id: 1, provider_id: "zai", scope: "company", enabled: true, key_hint: "ap_...11" }] }),
  abortTestAIMessage: vi.fn(),
  testAIMessage: vi.fn().mockResolvedValue({
    success: true,
    result: {
      ok: true,
      response: "Anotado: 100x Cimento (R$ 2.190,00) + 1.000x Tijolo 12 furos (R$ 900,00) = R$ 3.090,00.",
      responseTimeMs: 420,
      totalTokens: 215,
      model: "qwen2.5:3b",
      storeId: "store-alfa",
      needsHuman: false,
      operationalState: {
        storeId: "store-alfa",
        storeName: "Depósito Vista Alegre",
        cartItems: [
          { name: "CIMENTO CP II", quantity: 100, lineTotal: "R$ 2.190,00" },
          { name: "TIJOLO 12 FUROS", quantity: 1000, lineTotal: "R$ 900,00" },
        ],
        totals: { productsSubtotalCents: 309000, freightCents: 0, orderTotalCents: 309000 },
        delivery: { mode: null },
        payment: { method: null },
        pendingQuestions: [],
      },
      operationalReasoning: {
        clientWrote: "Pode ser do 12, quero 1000 mais os cimentos",
        understood: {
          operation: "add_or_resolve",
          operationLabel: "Resolução de variante e adição ao carrinho",
          intent: "budget_quote",
          recognizedProducts: ["TIJOLO 12 FUROS", "CIMENTO CP II"],
          recognizedQuantities: [
            { name: "TIJOLO 12 FUROS", quantity: 1000, unitLabel: "unidades" },
            { name: "CIMENTO CP II", quantity: 100, unitLabel: "unidades" },
          ],
        },
        retrievedContext: {
          storeId: "store-alfa",
          storeName: "Depósito Vista Alegre",
          agentKey: "camila",
          agentName: "Camila",
          priorCartItems: [{ name: "CIMENTO CP II", quantity: 100, lineTotal: "R$ 2.190,00" }],
          delivery: {},
          payment: {},
          pendingQuestions: [],
          rollingSummary: "Loja: Depósito Vista Alegre | Carrinho: 100x CIMENTO CP II",
        },
        stateDelta: {
          previousState: {},
          updatedState: {
            cartItems: [
              { name: "CIMENTO CP II", quantity: 100, lineTotal: "R$ 2.190,00" },
              { name: "TIJOLO 12 FUROS", quantity: 1000, lineTotal: "R$ 900,00" },
            ],
            orderTotalFormatted: "R$ 3.090,00",
          },
          addedItems: ["1000x TIJOLO 12 FUROS"],
          updatedItems: [],
          removedItems: [],
          keptItems: ["100x CIMENTO CP II"],
        },
        toolsCalled: [
          "resolveIsolatedStoreContext",
          "catalogPricingEngine.analyzeMessagePricing",
          "aiModelRouter.executeChatCompletion",
        ],
        executionTelemetry: {
          provider: "API Platform",
          model: "qwen2.5:3b",
          totalTokens: 215,
          latencyMs: 420,
        },
        validation: {
          authorized: true,
          statusLabel: "Resposta Validada e Autorizada",
          reason: "Validado determinísticamente em centavos pelo Motor Comercial e Regras da Loja",
          escalationTriggered: false,
          escalationReason: null,
        },
      },
    },
  }),
  listSandboxSessions: vi.fn().mockResolvedValue({
    success: true,
    sandboxSessions: [
      {
        clientSessionId: "sandbox_saved_1",
        sessionId: "sandbox:store-alfa",
        storeId: "store-alfa",
        storeName: "Depósito Vista Alegre",
        cartItemsCount: 1,
        messageCount: 2,
        summary: "Loja: Depósito Vista Alegre | Carrinho: 100x CIMENTO",
      },
    ],
    storeConversations: [],
  }),
  resetSandboxSession: vi.fn().mockResolvedValue({ success: true, newClientSessionId: "sandbox_new_1" }),
  loadSandboxSession: vi.fn().mockResolvedValue({
    success: true,
    clientSessionId: "sandbox_saved_1",
    sessionId: "sandbox:store-alfa",
    messages: [
      { id: "m1", role: "user", content: "Quero 100 cimentos" },
      { id: "m2", role: "assistant", content: "Anotado 100x Cimento." },
    ],
    operationalState: {
      storeId: "store-alfa",
      storeName: "Depósito Vista Alegre",
      cartItems: [{ name: "CIMENTO CP II", quantity: 100, lineTotal: "R$ 2.190,00" }],
      totals: { orderTotalCents: 219000 },
      delivery: {},
      payment: {},
      pendingQuestions: [],
    },
  }),
}));

vi.mock("@/core/services/apiService", () => ({
  API_ORIGIN: "",
  apiService: apiMocks,
  requestApiEndpoint: vi.fn().mockResolvedValue({ sessions: [] }),
}));

vi.mock("@/state/hooks/useUserRole", () => ({
  useUserRole: () => ({ role: "admin", isLoading: false, roleLevel: { viewer: 0, user: 1, supervisor: 2, admin: 3, master: 4 } }),
}));
vi.mock("@/state/hooks/useAdminAuth", () => ({
  useAdminAuth: () => ({ isAuthenticated: true, username: "zapadmin", user: { role: "admin" }, logout: vi.fn() }),
}));
vi.mock("@/state/hooks/use-mobile", () => ({
  useIsMobile: () => false,
  useViewMode: () => ["desktop", vi.fn()],
  setViewMode: vi.fn(),
  getViewMode: () => "desktop",
}));
vi.mock("@/state/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/core/services/notifyService", () => ({ notify: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock("@/components/layout/Header", () => ({
  Header: ({ title }: { title: string }) => <header>{title}</header>,
}));
vi.mock("@/components/evolution/HistoryBootstrapPanel", () => ({
  HistoryBootstrapPanel: () => <div />,
}));
vi.mock("@/components/MemoryGraphViewer", () => ({
  MemoryGraphViewer: () => <div />,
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
  useRuntime: () => ({ status: "online", connectedSessions: 1, hydrated: true, forceRefresh: vi.fn(), forceReconnect: vi.fn() }),
}));

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
vi.stubGlobal("ResizeObserver", MockResizeObserver);

import AttendantsPage from "@/pages/Attendants/AttendantsPage";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.clearAllMocks();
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
    await new Promise((r) => setTimeout(r, 25));
  });
}

describe("ZAI Live Chat Operational Reasoning Inspector & Session Controls", () => {
  it("renders all 6 operational inspection blocks on click, supports Reiniciar simulação & Continuar conversa existente", async () => {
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

    // Open Camila card -> open Chat ao Vivo sandbox
    const camilaCard = document.querySelector('[data-attendant-card="camila"]')!;
    expect(camilaCard).toBeTruthy();
    const editBtn = Array.from(camilaCard.querySelectorAll("button")).find((b) => b.textContent?.includes("Editar"))!;
    await act(async () => {
      editBtn.click();
    });
    await flush();

    const sandboxHeader = document.querySelector<HTMLElement>('[aria-controls="training-sandbox-content"]');
    if (sandboxHeader) {
      await act(async () => {
        sandboxHeader.click();
      });
      await flush();
    }

    const input = document.querySelector<HTMLInputElement>('input[placeholder^="Pergunte algo"]')!;
    const sendBtn = Array.from(document.querySelectorAll("button")).find((b) => b.textContent === "Enviar")!;
    expect(input).toBeTruthy();
    expect(sendBtn).toBeTruthy();

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(
        input,
        "Pode ser do 12, quero 1000 mais os cimentos",
      );
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      sendBtn.click();
    });
    await flush();

    expect(apiMocks.testAIMessage).toHaveBeenCalledTimes(1);
    const stateBar = document.querySelector('[data-testid="sandbox-operational-state-bar"]');
    expect(stateBar?.textContent).toContain("Depósito Vista Alegre");
    expect(stateBar?.textContent).toContain("100x CIMENTO CP II");
    expect(stateBar?.textContent).toContain("3.090,00");

    // Click message / inspect toggle to open 6-block operational reasoning inspector
    const inspectBtn = document.querySelector<HTMLButtonElement>('[data-testid="sandbox-inspect-toggle"]')!;
    expect(inspectBtn).toBeTruthy();
    await act(async () => {
      inspectBtn.click();
    });
    await flush();

    const inspector = document.querySelector('[data-testid="sandbox-reasoning-inspector"]')!;
    expect(inspector).toBeTruthy();
    expect(inspector.textContent).toContain("1. O que o cliente escreveu");
    expect(inspector.textContent).toContain("Pode ser do 12, quero 1000 mais os cimentos");
    expect(inspector.textContent).toContain("2. O que a Camila entendeu");
    expect(inspector.textContent).toContain("Resolução de variante e adição ao carrinho");
    expect(inspector.textContent).toContain("3. Contexto anterior recuperado");
    expect(inspector.textContent).toContain("4. Informação adicionada ou alterada");
    expect(inspector.textContent).toContain("1000x TIJOLO 12 FUROS");
    expect(inspector.textContent).toContain("5. Ferramenta chamada & Telemetria API Platform");
    expect(inspector.textContent).toContain("catalogPricingEngine.analyzeMessagePricing");
    expect(inspector.textContent).toContain("6. Validação que autorizou ou impediu a resposta");
    expect(inspector.textContent).toContain("Resposta Validada e Autorizada");

    // Test "Reiniciar simulação"
    const resetBtn = document.querySelector<HTMLButtonElement>('[data-testid="sandbox-reset-conversation"]')!;
    expect(resetBtn.textContent).toContain("Reiniciar simulação");
    await act(async () => {
      resetBtn.click();
    });
    await flush();
    expect(apiMocks.resetSandboxSession).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-testid="sandbox-operational-state-bar"]')).toBeNull();

    // Test "Continuar conversa existente"
    const continueBtn = document.querySelector<HTMLButtonElement>('[data-testid="sandbox-continue-conversation"]')!;
    await act(async () => {
      continueBtn.click();
    });
    await flush();
    expect(apiMocks.listSandboxSessions).toHaveBeenCalledTimes(1);

    const resumeBtn = document.querySelector<HTMLButtonElement>('[data-testid="resume-sandbox-sandbox_saved_1"]')!;
    expect(resumeBtn).toBeTruthy();
    await act(async () => {
      resumeBtn.click();
    });
    await flush();
    expect(apiMocks.loadSandboxSession).toHaveBeenCalledWith(
      expect.objectContaining({ clientSessionId: "sandbox_saved_1", storeId: "store-alfa" }),
    );
    expect(document.body.textContent).toContain("Quero 100 cimentos");
    expect(document.body.textContent).toContain("Anotado 100x Cimento.");
  });
});
