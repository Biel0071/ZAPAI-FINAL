import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import Dashboard from "@/pages/Dashboard";
import { createDashboardLovableViewModel, getDashboardMapRows, normalizePhoneDdd } from "@/core/adapters/lovable/dashboardAdapter";
import { createAnalyticsLovableViewModel } from "@/core/adapters/lovable/analyticsAdapter";
import type { Conversation, DashboardSummaryResponse } from "@/core/services/apiService";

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
  const forceRefresh = vi.fn().mockResolvedValue(undefined);
  return { conversations, state, forceRefresh };
});

const mockConversations = hoisted.conversations as unknown as Conversation[];

vi.mock("@/state/stores/appStore", () => {
  const store: any = (selector: any) => selector(hoisted.state);
  store.getState = () => hoisted.state;
  return { useAppStore: store };
});

vi.mock("@/state/providers/RuntimeProvider", () => ({
  useRuntime: () => ({
    forceRefresh: hoisted.forceRefresh,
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
    getDashboardSummary: vi.fn().mockResolvedValue(null),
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

  it("uses mapped_phone fallback in buildAggregates when phone is @lid or null", () => {
    const vm = createDashboardLovableViewModel({
      conversations: [
        {
          id: "lid-mapped-1",
          phone: "54567727317053@lid",
          mapped_phone: "5511988887777",
          contactName: "Lead Mapeado SP",
          notes: "Coordenadas: -23.5505, -46.6333",
          updatedAt: new Date().toISOString(),
        } as any,
      ],
      metrics: null,
      sessions: [{ id: "main", status: "connected", connected: true } as any],
      runtimeStatus: "online",
      sessionState: "online",
    });

    expect(vm.map.summaryCards[0].value).toBe("1");
    expect(vm.map.dddRows[0].label).toBe("DDD 11");
    expect(vm.map.leadPins[0].phone).toBe("5511988887777");
  });

  it("integrates full PostgreSQL dashboardSummary across Hub 1 and Hub 2 Map", async () => {
    const summaryPayload: DashboardSummaryResponse = {
      sessionId: "material",
      dateRange: "all",
      summary: {
        totalConversations: 420,
        activeQueue: 37,
        contactsCount: 410,
        hotLeadsCount: 28,
        closedLeadsCount: 84,
        temperatures: { hot: 112, warm: 180, cold: 128 },
        hourlyData: [
          { block: "00h-06h", label: "Madrugada (00-06)", volume: 20 },
          { block: "06h-12h", label: "Manhã (06-12)", volume: 140 },
          { block: "12h-18h", label: "Tarde (12-18)", volume: 190 },
          { block: "18h-24h", label: "Noite (18-24)", volume: 70 },
        ],
        topDeals: [
          {
            id: 901,
            name: "Construtora Horizonte",
            phone: "5531999998888",
            funnel_stage: "closed",
            lead_temperature: "hot",
            status: "closed",
            lastMessageAt: "2026-11-30T14:00:00.000Z",
          },
        ],
      },
      map: {
        totalMapped: 350,
        activeStates: 4,
        identifiedDdds: 6,
        topRegionLabel: "Sudeste (78%)",
        regionRows: [{ id: "region-Sudeste", label: "Sudeste", meta: "2 estados ativos", count: 273, share: 78, lat: -21.2, lng: -44.5 }],
        stateRows: [{ id: "state-MG", label: "Minas Gerais", meta: "MG • Sudeste • 2 DDDs", count: 200, share: 57, lat: -19.92, lng: -43.94 }],
        dddRows: [{ id: "ddd-31", label: "DDD 31", meta: "MG • Sudeste", count: 200, share: 57, lat: -19.92, lng: -43.94 }],
        points: [{ id: "state-MG", label: "Minas Gerais", count: 200, lat: -19.92, lng: -43.94 }],
        leadPins: [],
        mappedLeads: [
          {
            id: 901,
            name: "Construtora Horizonte",
            phone: "54567727317053@lid",
            mapped_phone: "5531999998888",
            address: "Belo Horizonte, MG",
            ddd: "31",
            stateCode: "MG",
            stateName: "Minas Gerais",
            region: "Sudeste",
            funnel_stage: "closed",
            lat: -19.92,
            lng: -43.94,
            hasExactCoords: false,
          },
        ],
      },
    };

    const vm = createDashboardLovableViewModel({
      conversations: [],
      metrics: null,
      sessions: [{ id: "material", status: "connected", connected: true } as any],
      runtimeStatus: "online",
      sessionState: "online",
      dashboardSummary: summaryPayload,
    });
    const analyticsVm = createAnalyticsLovableViewModel({
      metrics: null,
      conversationCount: 0,
      conversations: [],
      dashboardSummary: summaryPayload,
    });

    expect(vm.commercialMetrics.conversationsCount).toBe(420);
    expect(vm.commercialMetrics.hotLeadsCount).toBe(28);
    expect(vm.commercialMetrics.closedLeadsCount).toBe(84);
    expect(vm.map.summaryCards[0].value).toBe("350");
    expect(vm.map.summaryCards[1].value).toBe("4");
    expect(vm.map.summaryCards[2].value).toBe("6");
    expect(vm.map.topRegionLabel).toBe("Sudeste (78%)");
    expect(analyticsVm.kpis[1].value).toBe("37");
    expect(analyticsVm.kpis[3].value).toBe("420");
    expect(analyticsVm.tempDistribution.map((t) => t.value)).toEqual([112, 180, 128]);

    const { apiService } = await import("@/core/services/apiService");
    vi.mocked(apiService.getDashboardSummary).mockResolvedValueOnce(summaryPayload).mockResolvedValueOnce(summaryPayload);

    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/dashboard?tab=map"]}>
          <Dashboard />
        </MemoryRouter>,
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    const mapText = container.textContent || "";
    expect(mapText).toContain("350");
    expect(mapText).toContain("Sudeste (78%)");
    expect(mapText).toContain("Leads na Região (1)");

    // Verify Dashboard STATUS_POLL_MS / initial status load passes { skipConversations: true } to forceRefresh
    expect(hoisted.forceRefresh).toHaveBeenCalledWith({ skipConversations: true });
  });

  it("renders exact-coords pins on map even when DDD/region rows are empty", () => {
    const vm = createDashboardLovableViewModel({
      conversations: [
        {
          id: "gps-only-1",
          phone: "54567727317053@lid",
          contactName: "Lead GPS Sem DDD",
          notes: "Coordenadas: -19.92, -43.94\nEndereço de Entrega: Av. Afonso Pena, BH",
          updatedAt: new Date().toISOString(),
        } as any,
      ],
      metrics: null,
      sessions: [{ id: "main", status: "connected", connected: true } as any],
      runtimeStatus: "online",
      sessionState: "online",
    });

    expect(vm.map.leadPins).toHaveLength(1);
    expect(vm.map.summaryCards[0].value).toBe("1");
  });

  it("prefers unified base metrics (inboxActiveTotal, baseTotalContacts, baseTemperatures) and Cidades & CEPs map scope", () => {
    const summaryPayload: DashboardSummaryResponse = {
      sessionId: "main",
      dateRange: "today",
      summary: {
        totalConversations: 19,
        activeQueue: 12,
        inboxActiveTotal: 2410,
        baseArchivedTotal: 150,
        baseTotalContacts: 2560,
        contactsCount: 19,
        hotLeadsCount: 5,
        closedLeadsCount: 4,
        temperatures: { hot: 5, warm: 2, cold: 12 },
        baseTemperatures: { hot: 180, warm: 490, cold: 1890 },
        hourlyData: [],
        topDeals: [],
      },
      map: {
        totalMapped: 2500,
        preciseMappedCount: 312,
        activeStates: 10,
        identifiedDdds: 20,
        identifiedCities: 42,
        topRegionLabel: "Sudeste (72%)",
        regionRows: [],
        stateRows: [],
        dddRows: [],
        cityRows: [
          { id: "city-nova-lima-mg", label: "Nova Lima - MG", meta: "18 via CEP/Rua • Sudeste", count: 24, share: 10, lat: -19.98, lng: -43.84 },
        ],
        points: [],
        leadPins: [],
        mappedLeads: [],
      },
    };

    const vm = createDashboardLovableViewModel({
      conversations: [],
      metrics: null,
      sessions: [{ id: "main", status: "connected", connected: true } as any],
      runtimeStatus: "online",
      sessionState: "online",
      dashboardSummary: summaryPayload,
    });
    const analyticsVm = createAnalyticsLovableViewModel({
      metrics: null,
      conversationCount: 0,
      conversations: [],
      dashboardSummary: summaryPayload,
    });

    expect(analyticsVm.kpis[1].value).toBe("2.410");
    expect(analyticsVm.kpis[3].value).toBe("19");
    expect(analyticsVm.baseTotalLabel).toBe("2.560");
    expect(analyticsVm.tempDistribution.map((t) => t.value)).toEqual([180, 490, 1890]);
    expect(vm.map.scopes.map((s) => s.id)).toContain("cities");
    expect(getDashboardMapRows(vm.map, "cities")).toHaveLength(1);
    expect(getDashboardMapRows(vm.map, "cities")[0].label).toBe("Nova Lima - MG");
  });
});

