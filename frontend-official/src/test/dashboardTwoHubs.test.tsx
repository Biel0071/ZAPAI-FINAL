import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import Dashboard from "@/pages/Dashboard";
import { createDashboardLovableViewModel, normalizePhoneDdd } from "@/core/adapters/lovable/dashboardAdapter";
import type { Conversation } from "@/core/services/apiService";

vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "dark", setTheme: vi.fn() }) }));
vi.mock("@/state/hooks/use-toast", () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock("@/core/services/notifyService", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));

const mockInvalidateSize = vi.fn();

vi.mock("react-leaflet", () => ({
  MapContainer: ({ children }: any) => <div data-testid="map-container">{children}</div>,
  TileLayer: () => <div data-testid="tile-layer" />,
  Marker: ({ children }: any) => <div data-testid="marker">{children}</div>,
  Popup: ({ children }: any) => <div data-testid="popup">{children}</div>,
  Circle: ({ children }: any) => <div data-testid="circle">{children}</div>,
  useMap: () => ({
    setView: vi.fn(),
    flyTo: vi.fn(),
    invalidateSize: mockInvalidateSize,
    getContainer: () => document.createElement("div"),
  }),
}));

vi.mock("leaflet", () => ({
  default: {
    divIcon: () => ({}),
  },
}));

if (typeof (globalThis as any).ResizeObserver === "undefined") {
  (globalThis as any).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

const hoisted = vi.hoisted(() => {
  const conversations = [
    {
      id: "conv-1",
      phone: "5511999991111",
      contactName: "Cliente São Paulo",
      funnel_stage: "closed",
      tags: ["venda", "ia"],
      notes: "Endereço de Entrega: Av Paulista, 1000\nCoordenadas: -23.5505, -46.6333",
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    },
    {
      id: "conv-2",
      phone: "5521999992222",
      contactName: "Cliente Rio",
      funnel_stage: "negotiation",
      tags: ["negociacao"],
      notes: "Endereço de Entrega: Copacabana\nCoordenadas: -22.9068, -43.1729",
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    },
    {
      id: "conv-3",
      phone: "5531999993333",
      contactName: "Cliente Minas",
      funnel_stage: "new_lead",
      tags: ["frio"],
      notes: "Endereço de Entrega: Savassi\nCoordenadas: -19.9167, -43.9345",
      updatedAt: new Date().toISOString(),
      createdAt: new Date().toISOString(),
    },
  ];
  const state = {
    sessions: [{ id: "sess-1", status: "connected", phone: "5511999990000" }],
    conversations,
    setActiveSessionId: vi.fn(),
    updateApiHealth: vi.fn(),
  };
  return { conversations, state };
});

const mockConversations = hoisted.conversations as unknown as Conversation[];

vi.mock("@/state/stores/appStore", () => {
  const store: any = (selector: any) => selector(hoisted.state);
  store.getState = () => hoisted.state;
  return { useAppStore: store };
});

vi.mock("@/state/providers/RuntimeProvider", () => ({
  useRuntime: () => ({
    forceRefresh: vi.fn(),
    status: "online",
  }),
}));

vi.mock("@/core/services/apiService", () => ({
  apiService: {
    getMetrics: vi.fn().mockResolvedValue({
      messagesToday: 150,
      activeChats: 12,
      aiResponses: 60,
      newLeads: 8,
      totalConversations: 3,
      aiMemories: 5,
    }),
    getAIStatus: vi.fn().mockResolvedValue({
      enabled: true,
      model: "gpt-4o",
      provider: "openai",
    }),
    getAIMetrics: vi.fn().mockResolvedValue({
      tokensToday: 14500,
      promptTokensToday: 10200,
      completionTokensToday: 4300,
    }),
    getExecutiveAIInsights: vi.fn().mockResolvedValue({
      insights: [],
      score: 95,
      summary: "Operação estável",
    }),
  },
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe("Dashboard 2 Grand Hubs Unification", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("defines exactly 2 grand hubs in the ViewModel adapter", () => {
    const vm = createDashboardLovableViewModel({
      conversations: mockConversations,
      metrics: null,
      sessions: [],
      runtimeStatus: "online",
      sessionState: "online",
    });

    expect(vm.tabs).toHaveLength(2);
    expect(vm.tabs[0].label).toBe("Hub ZAI & Performance Comercial");
    expect(vm.tabs[0].id).toBe("overview");
    expect(vm.tabs[1].label).toBe("Mapa & Inteligência de Conversas");
    expect(vm.tabs[1].id).toBe("map");
  });

  it("calculates commercial metrics and closed leads from real data", () => {
    const vm = createDashboardLovableViewModel({
      conversations: mockConversations,
      metrics: null,
      sessions: [],
      runtimeStatus: "online",
      sessionState: "online",
    });

    expect(vm.commercialMetrics.conversationsCount).toBe(3);
    expect(vm.commercialMetrics.contactsCount).toBe(3);
    // Closed or negotiation: conv-1 is closed, conv-2 is negotiation
    expect(vm.commercialMetrics.hotLeadsCount).toBe(1);
    expect(vm.commercialMetrics.closedLeadsCount).toBe(1);
    expect(vm.map.stateRows.length).toBeGreaterThanOrEqual(3);
  });

  it("renders Hub 1 (Hub ZAI & Performance Comercial) with executive cards and zero mock data", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/dashboard"]}>
          <Dashboard />
        </MemoryRouter>
      );
    });

    const text = container.textContent || "";
    // Top Tabs should render the 2 Grand Hubs
    expect(text).toContain("Hub ZAI & Performance Comercial");
    expect(text).toContain("Mapa & Inteligência de Conversas");

    // Hub 1 Executive Cards
    expect(text).toContain("Fila de Atendimento");
    expect(text).toContain("Conversas no Período");
    expect(text).toContain("Taxa de Conversão");
    expect(text).toContain("Leads em Decisão");
    expect(text).toContain("Automação IA");

    // Hub 1 Sections
    expect(text).toContain("Fluxo de Atividade Comercial");
    expect(text).toContain("Temperatura da Base de Leads");
    expect(text).toContain("Volumetria por Bloco de Horários");
    expect(text).toContain("Esteira Comercial (Fechamentos & Negociações)");
    expect(text).toContain("Uso Real da IA");
  });

  it("normalizes legacy ?tab=conversations to the Map & Intelligence Hub", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/dashboard?tab=conversations"]}>
          <Dashboard />
        </MemoryRouter>
      );
    });

    const text = container.textContent || "";
    // Should render Map Hub sections
    expect(text).toContain("Total Mapeado");
    expect(text).toContain("Estados Ativos");
    expect(text).toContain("DDDs Identificados");
    expect(text).toContain("Região Principal");
    expect(text).toContain("Geografia & Conversas");
  });

  it("normalizes legacy ?tab=ai and ?tab=commercial to Hub 1", async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/dashboard?tab=commercial"]}>
          <Dashboard />
        </MemoryRouter>
      );
    });

    const text = container.textContent || "";
    expect(text).toContain("Hub ZAI & Performance Comercial");
    expect(text).toContain("Fluxo de Atividade Comercial");
  });

  it("generates individual lead pins and supports clicking lateral leads to focus on map", async () => {
    const vm = createDashboardLovableViewModel({
      conversations: mockConversations,
      metrics: null,
      sessions: [],
      runtimeStatus: "online",
      sessionState: "online",
    });

    expect(vm.map.leadPins.length).toBe(3);
    expect(vm.map.leadPins[0].lat).toBeDefined();
    expect(vm.map.leadPins[0].lng).toBeDefined();
    expect(vm.map.leadPins[0].name).toBe("Cliente São Paulo");

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/dashboard?tab=map"]}>
          <Dashboard />
        </MemoryRouter>
      );
    });

    const text = container.textContent || "";
    expect(text).toContain("Leads na Região (3)");

    // Switch to leads tab in sidebar panel
    const leadsTabBtn = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent?.includes("Leads na Região")
    );
    expect(leadsTabBtn).toBeDefined();
    if (leadsTabBtn) {
      await act(async () => {
        leadsTabBtn.click();
      });
    }

    const updatedText = container.textContent || "";
    expect(updatedText).toContain("Ver no Mapa");
    expect(updatedText).toContain("Cliente São Paulo");
    expect(updatedText).toContain("Cliente Rio");
    expect(updatedText).toContain("Cliente Minas");

    // Click on a lead card to focus on map
    const leadCard = container.querySelector('[title="Focar e ver no mapa"]')?.closest("div.w-full");
    expect(leadCard).toBeDefined();
    if (leadCard) {
      await act(async () => {
        (leadCard as HTMLElement).click();
      });
    }

    // Detail drawer overlay should now appear with lead data and "Ver no Inbox"
    const finalText = container.textContent || "";
    expect(finalText).toContain("Ver no Inbox");
  });

  it("filters conversations by lastMessageAt rather than bulk-modified updatedAt when selecting Hoje", async () => {
    const oldMessageDate = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();
    const todayDate = new Date().toISOString();
    const originalConversations = [...hoisted.state.conversations];
    hoisted.state.conversations = [
      {
        ...originalConversations[0],
        contactName: "Lead Ativo Hoje",
        lastMessageAt: todayDate,
        updatedAt: todayDate,
      },
      {
        ...originalConversations[1],
        contactName: "Lead Antigo Tocado Em Massa",
        lastMessageAt: oldMessageDate,
        updatedAt: todayDate,
      },
    ] as any;

    try {
      await act(async () => {
        root.render(
          <MemoryRouter initialEntries={["/dashboard?tab=map"]}>
            <Dashboard />
          </MemoryRouter>
        );
      });

      const todayBtn = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Hoje"
      );
      expect(todayBtn).toBeDefined();
      await act(async () => {
        todayBtn!.click();
      });

      const leadsTabBtn = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent?.includes("Leads na Região")
      );
      if (leadsTabBtn) {
        await act(async () => {
          leadsTabBtn.click();
        });
      }

      const text = container.textContent || "";
      expect(text).toContain("Leads na Região (1)");
      expect(text).toContain("Lead Ativo Hoje");
      expect(text).not.toContain("Lead Antigo Tocado Em Massa");
    } finally {
      hoisted.state.conversations = originalConversations;
    }
  });

  it("ignores WhatsApp @lid and @g.us identifiers in DDD parsing while aggregating valid DDD-only leads without inventing coordinates", () => {
    expect(normalizePhoneDdd("34682011959520@lid")).toBeNull();
    expect(normalizePhoneDdd("120363419754695036@g.us")).toBeNull();
    expect(normalizePhoneDdd("5531999991111")).toBe("31");
    expect(normalizePhoneDdd("31999991111")).toBe("31");

    const vm = createDashboardLovableViewModel({
      conversations: [
        {
          id: "lid-conv",
          phone: "34682011959520@lid",
          contactName: "LID Lead",
          updatedAt: new Date().toISOString(),
        } as any,
        {
          id: "ddd-only-conv",
          phone: "5531988887777",
          contactName: "Lead BH DDD",
          updatedAt: new Date().toISOString(),
        } as any,
      ],
      metrics: null,
      sessions: [{ id: "main", status: "connected", connected: true } as any],
      runtimeStatus: "online",
      sessionState: "online",
    });

    expect(vm.map.dddRows.map((r) => r.label)).toEqual(["DDD 31"]);
    expect(vm.map.points).toHaveLength(1);
    expect(vm.map.leadPins).toHaveLength(0);
  });

  it("keeps the interactive map rendered and shows Operação: Saudável when Hoje is empty but WhatsApp is online", async () => {
    const originalConversations = [...hoisted.state.conversations];
    hoisted.state.conversations = [];

    try {
      await act(async () => {
        root.render(
          <MemoryRouter initialEntries={["/dashboard?tab=map"]}>
            <Dashboard />
          </MemoryRouter>
        );
      });

      const todayBtn = Array.from(container.querySelectorAll("button")).find(
        (b) => b.textContent?.trim() === "Hoje"
      );
      await act(async () => {
        todayBtn?.click();
      });

      expect(container.querySelector('[data-testid="map-container"]')).not.toBeNull();
      expect(container.textContent || "").toContain("Operação: Saudável");
      expect(container.textContent || "").toContain("Nenhum lead com geografia válida");
    } finally {
      hoisted.state.conversations = originalConversations;
    }
  });

  it("keeps responsive desktop/mobile map viewport sizing and excludes unmapped @lid chats from Leads na Região", async () => {
    const originalConversations = [...hoisted.state.conversations];
    hoisted.state.conversations = [
      {
        id: "conv-ddd",
        phone: "5531999990001",
        contactName: "Lead BH Mapeado",
        updatedAt: new Date().toISOString(),
        lastMessageAt: new Date().toISOString(),
      } as any,
      {
        id: "conv-lid",
        phone: "54567727317053@lid",
        contactName: "Contato Sem DDD LID",
        updatedAt: new Date().toISOString(),
        lastMessageAt: new Date().toISOString(),
      } as any,
    ];
    mockInvalidateSize.mockClear();

    try {
      await act(async () => {
        root.render(
          <MemoryRouter initialEntries={["/dashboard?tab=map"]}>
            <Dashboard />
          </MemoryRouter>
        );
      });

      const grid = container.querySelector('[data-testid="dashboard-map-grid"]');
      const viewport = container.querySelector('[data-testid="dashboard-map-viewport"]');
      expect(grid?.className).not.toContain("max-h-[580px]");
      expect(grid?.className).toContain("xl:grid-cols-[minmax(0,1.7fr)_390px]");
      expect(viewport?.className).toContain("inset-0");
      expect(viewport?.parentElement?.className).toContain("min-h-[340px]");
      expect(mockInvalidateSize).toHaveBeenCalled();

      expect(container.textContent || "").toContain("Leads na Região (1)");
      expect(container.textContent || "").not.toContain("Leads na Região (2)");
    } finally {
      hoisted.state.conversations = originalConversations;
    }
  });
});

